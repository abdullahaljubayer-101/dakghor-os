-- Phase 2: the cash book, who holds the money, and exact money per order.

-- 1. Who holds the business's money. Operating + Reserve is the same money seen by purpose:
--    all accounts together = total, reserve = what is set aside, operating = the rest.
create table public.finance_accounts (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  opening_balance numeric(12,2) not null default 0,
  position integer not null default 0,
  unique (business_id, name)
);

create table public.finance_settings (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  starts_on date not null,                          -- first day of the cash book; earlier money is in the opening balances
  opening_reserve numeric(12,2) not null default 0,
  partners text[] not null default '{}',            -- who salary, dividends and bonuses are paid to
  payout_account_id uuid references public.finance_accounts (id),  -- where Steadfast pays
  bkash_account_id uuid references public.finance_accounts (id)    -- where customers' bKash payments arrive
);

-- 2. The cash book. Amounts are positive; the kind says which way the money went.
--    An expense can be negative (money back), and so can a reserve move (taken out of the reserve).
create table public.finance_entries (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  entry_date date not null,
  kind text not null check (kind in (
    'expense', 'stock', 'salary', 'dividend', 'bonus',
    'sale_offline', 'sale_event', 'other_income', 'investment',
    'transfer', 'reserve', 'payout', 'order_payment', 'order_refund')),
  amount numeric(12,2) not null check (amount <> 0),
  account_id uuid references public.finance_accounts (id),
  to_account_id uuid references public.finance_accounts (id),
  category text,
  person text,
  product_cost numeric(12,2) check (product_cost >= 0),  -- what the products in an offline or event sale cost you
  order_id uuid references public.orders (id) on delete set null,
  payout_id uuid references public.steadfast_payouts (id) on delete cascade,
  note text check (length(note) <= 500),
  auto boolean not null default false,              -- written by DakghorOS, not by hand
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (amount > 0 or kind in ('expense', 'reserve')),
  check ((kind = 'reserve') = (account_id is null)),
  check ((kind = 'transfer') = (to_account_id is not null) and to_account_id is distinct from account_id),
  check ((kind = 'expense') = (category is not null)),
  check ((kind in ('salary', 'dividend', 'bonus', 'investment')) = (person is not null)),
  check (product_cost is null or kind in ('sale_offline', 'sale_event'))
);
create index finance_entries_business_date_idx on public.finance_entries (business_id, entry_date desc, created_at desc);
create index finance_entries_account_idx on public.finance_entries (account_id);
create index finance_entries_to_account_idx on public.finance_entries (to_account_id);
create unique index finance_entries_payout_key on public.finance_entries (payout_id);
create unique index finance_entries_order_auto_key on public.finance_entries (order_id, kind) where auto;
create trigger finance_entries_updated_at before update on public.finance_entries
  for each row execute function public.set_updated_at();

-- 3. Money per order.
alter table public.orders
  add column product_cost numeric(12,2),            -- what its products cost you; null until every item has a cost
  add column delivered_at timestamptz;
create index orders_missing_cost_idx on public.orders (business_id) where product_cost is null;
alter table public.steadfast_payout_items
  add column delivery_charge numeric(12,2) not null default 0,
  add column cod_charge numeric(12,2) not null default 0;

create function private.set_delivered_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.order_status <> 'complete' then
    new.delivered_at := null;
  elsif new.delivered_at is null then
    new.delivered_at := now();
  end if;
  return new;
end;
$$;
create trigger orders_delivered_at before insert or update of order_status on public.orders
  for each row execute function private.set_delivered_at();

update public.orders o set delivered_at = coalesce(
  (select min(p.steadfast_created_at) from public.steadfast_payout_items i
   join public.steadfast_payouts p on p.id = i.payout_id
   where i.order_id = o.id and i.delivery_status = 'delivered'),
  o.shopify_created_at)
where o.order_status = 'complete';

-- Steadfast's usual charge for a parcel. Its API only gives each payout's total, so this decides the split.
create function private.usual_delivery_charge(title text, city text, address text)
returns numeric language sql immutable set search_path = '' as $$
  select case
    when title ilike '%sub area%' then 105
    when title ilike 'outside%' then 115
    when title ilike 'inside%' then 55
    when city is null and address is null then 55
    when concat_ws(' ', city, address) ~* '(savar|ashulia|gazipur|narayanganj|keraniganj|tongi)' then 105
    when concat_ws(' ', city, address) ~* '(dhaka|uttara|mirpur|gulshan|banani|dhanmondi|mohammadpur|badda|\m1[23]\d\d\M)' then 55
    else 115
  end::numeric
$$;

-- Splits a payout's delivery and COD charges over its parcels, so the parcels always add up to what
-- Steadfast really charged. Delivery: the usual charge by area, with the difference (heavier parcels) shared
-- equally. COD charge: in proportion to the cash collected.
create function public.split_payout_charges(payout uuid)
returns void language sql set search_path = '' as $$
  with parcels as (
    select i.id, p.delivery_charges, p.cod_charge,
      case when i.delivery_status in ('delivered', 'partial_delivered') then i.cod_amount else 0 end as cash,
      private.usual_delivery_charge(o.shipping_title, o.city, o.address) as usual,
      row_number() over (order by i.id) as n, count(*) over () as total
    from public.steadfast_payout_items i
    join public.steadfast_payouts p on p.id = i.payout_id
    left join public.orders o on o.id = i.order_id
    where i.payout_id = payout
  ), rounded as (
    select *,
      round(usual + (delivery_charges - sum(usual) over ()) / total, 2) as d,
      round(cod_charge * coalesce(cash / nullif(sum(cash) over (), 0), 1.0 / total), 2) as c
    from parcels
  ), fixed as (
    select id,
      d + case when n = 1 then delivery_charges - sum(d) over () else 0 end as d,
      c + case when n = 1 then cod_charge - sum(c) over () else 0 end as c
    from rounded
  )
  update public.steadfast_payout_items i set delivery_charge = fixed.d, cod_charge = fixed.c
  from fixed where fixed.id = i.id
$$;
grant usage on schema private to authenticated;
grant execute on function private.usual_delivery_charge(text, text, text) to authenticated, anon;
revoke execute on function public.split_payout_charges(uuid) from public;
grant execute on function public.split_payout_charges(uuid) to authenticated, anon;

select public.split_payout_charges(id) from public.steadfast_payouts;

-- One row per order that earned or cost money: delivered, partly delivered or returned.
-- `collected`: cash Steadfast collected, or the order total when it was paid by bKash or isn't paid out yet.
create view public.order_money with (security_invoker = true) as
select m.*, m.collected - m.delivery_fee - m.cod_fee as received,
  m.collected - m.delivery_fee - m.cod_fee - coalesce(m.cost, 0) as profit
from (
  select o.id as order_id, o.business_id, o.order_number, o.order_status = 'complete' as delivered,
    i.order_id is not null as in_payout,
    ((case when o.order_status = 'complete' then o.delivered_at else i.first_payout end) at time zone 'Asia/Dhaka')::date as money_date,
    case when o.order_status = 'complete' then coalesce(nullif(i.cash, 0), o.total_amount) else coalesce(i.cash, 0) end as collected,
    coalesce(i.delivery_charge, private.usual_delivery_charge(o.shipping_title, o.city, o.address)) as delivery_fee,
    coalesce(i.cod_charge, case when o.payment_status = 'paid_bkash' then 0 else round(o.total_amount * 0.01, 2) end) as cod_fee,
    case when o.order_status = 'complete' then o.product_cost else 0 end as cost
  from public.orders o
  left join (
    select i.order_id, sum(i.delivery_charge) as delivery_charge, sum(i.cod_charge) as cod_charge,
      min(p.steadfast_created_at) as first_payout,
      sum(case when i.delivery_status in ('delivered', 'partial_delivered') then i.cod_amount else 0 end) as cash
    from public.steadfast_payout_items i join public.steadfast_payouts p on p.id = i.payout_id
    where i.order_id is not null
    group by i.order_id
  ) i on i.order_id = o.id
  where o.source in ('shopify', 'chat', 'phone')
    and (o.order_status = 'complete' or (o.order_status = 'cancelled' and i.order_id is not null))
) m;

create view public.finance_order_months with (security_invoker = true) as
select business_id, date_trunc('month', money_date)::date as month,
  count(*) filter (where delivered) as delivered, count(*) filter (where not delivered) as returned,
  sum(collected) as collected, sum(delivery_fee) as delivery_fee, sum(cod_fee) as cod_fee,
  coalesce(sum(cost), 0) as cost, count(*) filter (where delivered and cost is null) as missing_cost
from public.order_money group by 1, 2;

create view public.finance_entry_months with (security_invoker = true) as
select business_id, date_trunc('month', entry_date)::date as month, kind, category, person,
  count(*) as entries, sum(amount) as amount, coalesce(sum(product_cost), 0) as product_cost
from public.finance_entries group by 1, 2, 3, 4, 5;

create view public.finance_balances with (security_invoker = true) as
select a.id, a.business_id, a.name, a.position, a.opening_balance + coalesce(sum(
    case
      when e.kind = 'transfer' and e.to_account_id = a.id then e.amount
      when e.kind in ('sale_offline', 'sale_event', 'other_income', 'investment', 'payout', 'order_payment') then e.amount
      else -e.amount
    end), 0) as balance
from public.finance_accounts a
left join public.finance_entries e on e.account_id = a.id or e.to_account_id = a.id
group by a.id;

-- 4. Money that records itself.
-- A payout Steadfast has paid goes into the cash book once.
create function private.record_payout()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.finance_settings;
begin
  if new.status_label <> 'paid' or new.paid_at is null or new.received <= 0 then return new; end if;
  select * into s from public.finance_settings where business_id = new.business_id;
  if s.payout_account_id is null or (new.paid_at at time zone 'Asia/Dhaka')::date < s.starts_on then return new; end if;
  insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, payout_id, note, auto)
  values (new.business_id, (new.paid_at at time zone 'Asia/Dhaka')::date, 'payout', new.received,
    s.payout_account_id, new.id, new.payment_id, true)
  on conflict (payout_id) do nothing;
  return new;
end;
$$;
create trigger steadfast_payouts_record after insert or update on public.steadfast_payouts
  for each row execute function private.record_payout();

-- An order that becomes Paid (bKash) puts its total in the cash book; Refunded takes it out again;
-- changing it back to Unpaid or Paid (COD) removes it.
create function private.record_bkash()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.finance_settings;
  today date := (now() at time zone 'Asia/Dhaka')::date;
  was public.payment_status;
begin
  if new.source not in ('shopify', 'chat', 'phone') then return new; end if;
  if tg_op = 'UPDATE' then was := old.payment_status; end if;
  if was is not distinct from new.payment_status then return new; end if;
  select * into s from public.finance_settings where business_id = new.business_id;
  if s.bkash_account_id is null or today < s.starts_on then return new; end if;

  if new.payment_status = 'paid_bkash' and new.total_amount > 0 then
    if tg_op = 'INSERT' then today := (new.shopify_created_at at time zone 'Asia/Dhaka')::date; end if;
    if today < s.starts_on then return new; end if;
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_payment', new.total_amount, s.bkash_account_id, new.id, new.order_number, true)
    on conflict (order_id, kind) where auto do nothing;
  elsif was = 'paid_bkash' and new.payment_status = 'refunded' and new.total_amount > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', new.total_amount, s.bkash_account_id, new.id, new.order_number, true)
    on conflict (order_id, kind) where auto do nothing;
  elsif was = 'paid_bkash' and new.payment_status in ('unpaid', 'paid_cod', 'voided') then
    delete from public.finance_entries where order_id = new.id and kind = 'order_payment' and auto;
  end if;
  return new;
end;
$$;
create trigger orders_record_bkash after insert or update of payment_status on public.orders
  for each row execute function private.record_bkash();
revoke execute on function private.set_delivered_at(), private.record_payout(), private.record_bkash() from public;

-- 5. Access: the owner through the app, jobs with their key.
alter table public.finance_accounts enable row level security;
alter table public.finance_settings enable row level security;
alter table public.finance_entries enable row level security;
revoke all on public.finance_accounts, public.finance_settings, public.finance_entries,
  public.order_money, public.finance_order_months, public.finance_entry_months, public.finance_balances
  from anon, authenticated;
grant select, insert, update on public.finance_accounts, public.finance_settings to authenticated;
grant select, insert, update, delete on public.finance_entries to authenticated;
grant select on public.order_money, public.finance_order_months, public.finance_entry_months,
  public.finance_balances to authenticated;
grant select on public.finance_accounts, public.finance_settings, public.finance_entries to anon;
grant insert, update on public.steadfast_payouts, public.steadfast_payout_items to anon;

create policy "Owners manage their accounts" on public.finance_accounts for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners manage their finance settings" on public.finance_settings for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners manage their entries" on public.finance_entries for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));

create policy "Jobs read accounts" on public.finance_accounts for select to anon using ((select private.is_job()));
create policy "Jobs read finance settings" on public.finance_settings for select to anon using ((select private.is_job()));
create policy "Jobs read entries" on public.finance_entries for select to anon using ((select private.is_job()));
create policy "Jobs insert payouts" on public.steadfast_payouts for insert to anon with check ((select private.is_job()));
create policy "Jobs update payouts" on public.steadfast_payouts for update to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Jobs insert payout items" on public.steadfast_payout_items for insert to anon with check ((select private.is_job()));
create policy "Jobs update payout items" on public.steadfast_payout_items for update to anon
  using ((select private.is_job())) with check ((select private.is_job()));

alter table public.job_runs drop constraint job_runs_job_check;
alter table public.job_runs add constraint job_runs_job_check check (job in ('backup', 'shopify', 'payouts'));
