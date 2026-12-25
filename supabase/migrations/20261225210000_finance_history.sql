-- Phase 3: the finance history from before DakghorOS (October 2024 to 24 December 2026).

-- 1. Lines from the old finance sheets live beside the cash book. They have no account: the opening balances
--    already hold their result, so they never change what is in a fund.
alter table public.finance_entries
  add column source text not null default 'book' check (source in ('book', 'sheet')),
  add column counts_in date,   -- the month a line counts in, when that isn't the month it was paid
  add column month date generated always as (
    make_date(extract(year from coalesce(counts_in, entry_date))::int, extract(month from coalesce(counts_in, entry_date))::int, 1)
  ) stored;
alter table public.finance_entries drop constraint finance_entries_check, drop constraint finance_entries_check1;
alter table public.finance_entries
  add constraint finance_entries_sign_check check (amount > 0 or kind in ('expense', 'stock', 'reserve')),
  add constraint finance_entries_account_check check ((account_id is null) = (kind = 'reserve' or source = 'sheet'));
create index finance_entries_month_idx on public.finance_entries (business_id, month);

create or replace view public.finance_entry_months with (security_invoker = true) as
select business_id, month, kind, category, person,
  count(*) as entries, sum(amount) as amount, coalesce(sum(product_cost), 0) as product_cost
from public.finance_entries group by 1, 2, 3, 4, 5;

-- 2. What each online order from before Shopify brought in, after courier charges. An order can have several lines.
create table public.finance_old_sales (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  paid_on date not null,
  order_number text not null,
  amount numeric(12,2) not null
);
create index finance_old_sales_month_idx on public.finance_old_sales (business_id, month);
create index finance_old_sales_order_idx on public.finance_old_sales (business_id, order_number);

create view public.finance_old_months with (security_invoker = true) as
select business_id, month, count(*) as orders, sum(amount) as amount
from public.finance_old_sales group by 1, 2;

alter table public.finance_old_sales enable row level security;
revoke all on public.finance_old_sales, public.finance_old_months from anon, authenticated;
grant select on public.finance_old_sales, public.finance_old_months to authenticated;
grant select on public.finance_old_sales to anon;
create policy "Owners read their old sales" on public.finance_old_sales for select to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs read old sales" on public.finance_old_sales for select to anon using ((select private.is_job()));

-- 3. Before this month products count as a cost when they were bought, as in the sheets. From it, when they are sold.
alter table public.finance_settings add column cost_when_sold_from date not null default '2026-10-01';
