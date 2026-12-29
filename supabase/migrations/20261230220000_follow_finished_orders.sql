-- Orders keep following Shopify after they are finished: refunds after delivery, and orders deleted there.
alter table public.orders
  add column refunded numeric not null default 0 check (refunded >= 0),
  add column deleted_in_shopify_at timestamptz;
comment on column public.orders.refunded is 'Money sent back after the order was delivered. It comes off what the order earned.';
comment on column public.orders.deleted_in_shopify_at is
  'Shopify does not have the order any more, but it has money or a parcel here, so the user decides what happens to it.';

create policy "Jobs delete orders" on public.orders for delete to anon using ((select private.is_job()));
create policy "Owners delete their orders" on public.orders for delete to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
grant delete on public.orders to anon;

create or replace function private.record_bkash()
returns trigger
language plpgsql
security definer
set search_path to ''
as $function$
declare
  s public.finance_settings;
  today date := (now() at time zone 'Asia/Dhaka')::date;
  delta numeric := new.bkash_paid;
  -- A delivered order counts what was sent back in "refunded" instead.
  refunded boolean := new.payment_status in ('refunded', 'delivery_paid') and new.order_status = 'cancelled' and new.refunded = 0;
  kept_back numeric := 0;  -- the delivery charge was kept at first, and is sent back after all
  after_delivery numeric := 0;
  e record;
begin
  if new.source not in ('shopify', 'chat', 'phone') then return new; end if;
  if tg_op = 'UPDATE' then
    delta := new.bkash_paid - old.bkash_paid;
    refunded := refunded and old.payment_status not in ('refunded', 'delivery_paid');
    after_delivery := greatest(new.refunded - old.refunded, 0);
  end if;
  if tg_op = 'UPDATE' and old.payment_status = 'delivery_paid' and new.payment_status = 'refunded' then
    kept_back := greatest(old.bkash_kept - new.bkash_kept, 0);
  end if;
  if delta = 0 and not refunded and kept_back = 0 and after_delivery = 0 then return new; end if;
  select * into s from public.finance_settings where business_id = new.business_id;
  if s.bkash_account_id is null then return new; end if;
  if tg_op = 'INSERT' then today := (new.shopify_created_at at time zone 'Asia/Dhaka')::date; end if;
  if today < s.starts_on then return new; end if;

  if delta > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_payment', delta, s.bkash_account_id, new.id, new.order_number, true);
  elsif delta < 0 and new.payment_status = 'paid_bkash' then
    -- The order became cheaper than what was paid, so the difference is sent back.
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', -delta, s.bkash_account_id, new.id, new.order_number, true);
  elsif delta < 0 then
    -- It was written down by mistake: take it out again, newest first.
    delta := -delta;
    for e in select id, amount from public.finance_entries
      where order_id = new.id and kind = 'order_payment' and auto order by created_at desc, id for update
    loop
      exit when delta <= 0;
      if e.amount <= delta then delete from public.finance_entries where id = e.id;
      else update public.finance_entries set amount = e.amount - delta where id = e.id; end if;
      delta := delta - e.amount;
    end loop;
  end if;

  if refunded and tg_op = 'UPDATE' and new.bkash_paid > new.bkash_kept then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', new.bkash_paid - new.bkash_kept, s.bkash_account_id, new.id, new.order_number, true);
  end if;
  if kept_back + after_delivery > 0 then
    insert into public.finance_entries (business_id, entry_date, kind, amount, account_id, order_id, note, auto)
    values (new.business_id, today, 'order_refund', kept_back + after_delivery, s.bkash_account_id, new.id, new.order_number, true);
  end if;
  return new;
end;
$function$;

drop trigger orders_record_bkash on public.orders;
create trigger orders_record_bkash after insert or update of payment_status, bkash_paid, refunded on public.orders
  for each row execute function private.record_bkash();

create or replace view public.order_money with (security_invoker = true) as
select order_id, business_id, order_number, delivered, pr, in_payout, money_date, collected, delivery_fee, cod_fee, cost,
  collected - delivery_fee - cod_fee as received,
  collected - delivery_fee - cod_fee - coalesce(cost, 0) as profit
from (
  select o.id as order_id, o.business_id, o.order_number,
    o.order_status = 'complete' as delivered,
    o.order_status = 'complete' and o.total_amount = 0 as pr,
    i.order_id is not null as in_payout,
    (case when o.order_status = 'complete' then o.delivered_at else i.first_payout end at time zone 'Asia/Dhaka')::date as money_date,
    case
      when o.order_status = 'complete' then
        coalesce(nullif(i.cash, 0) + case when o.payment_status = 'paid_bkash' then 0 else o.bkash_paid end, o.total_amount)
      -- It was delivered and refunded first, and cancelled after that.
      else coalesce(i.cash, 0) + case when o.refunded > 0 then o.bkash_paid else o.bkash_kept end
    end - o.refunded as collected,
    coalesce(i.delivery_charge, private.usual_delivery_charge(o.shipping_title, o.city, o.address)) as delivery_fee,
    coalesce(i.cod_charge,
      case when o.payment_status = 'paid_bkash' then 0 else round(greatest(o.total_amount - o.bkash_paid, 0) * 0.01, 2) end) as cod_fee,
    case when o.order_status = 'complete' then o.product_cost else o.kept_cost end as cost
  from public.orders o
  left join (
    select pi.order_id, sum(pi.delivery_charge) as delivery_charge, sum(pi.cod_charge) as cod_charge,
      min(p.steadfast_created_at) as first_payout,
      sum(case when pi.delivery_status in ('delivered', 'partial_delivered') then pi.cod_amount else 0 end) as cash
    from public.steadfast_payout_items pi
    join public.steadfast_payouts p on p.id = pi.payout_id
    where pi.order_id is not null
    group by pi.order_id
  ) i on i.order_id = o.id
  where o.source in ('shopify', 'chat', 'phone')
    and (o.order_status = 'complete' or (o.order_status = 'cancelled' and i.order_id is not null))
) m;
