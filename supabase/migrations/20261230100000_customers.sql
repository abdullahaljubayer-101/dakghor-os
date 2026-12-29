-- Customers, the same list as in Shopify. Shopify tells customers apart by their email address or phone number;
-- names and addresses don't matter. Orders point to the same customer as in Shopify.
create table public.customers (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  shopify_customer_id bigint not null,
  name text not null default '',
  email text,
  phone text,                                 -- the account's own number, not the one of an address
  address text not null default '',
  city text not null default '',
  address_phone text,
  note text,
  tags text[] not null default '{}',
  email_marketing text not null default 'NOT_SUBSCRIBED',
  sms_marketing text not null default 'NOT_SUBSCRIBED',
  shopify_created_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, shopify_customer_id)
);
create trigger customers_updated_at before update on public.customers
  for each row execute function public.set_updated_at();

alter table public.orders add column shopify_customer_id bigint;
create index orders_shopify_customer_idx on public.orders (business_id, shopify_customer_id) where shopify_customer_id is not null;

alter table public.customers enable row level security;
revoke all on public.customers from anon, authenticated;
grant select, insert, update, delete on public.customers to authenticated, anon;
create policy "Owners manage their customers" on public.customers for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage customers" on public.customers for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));

-- Cancelled orders are counted, but their money is not, the same as in Shopify.
create view public.customer_list with (security_invoker = true) as
select c.*, coalesce(o.orders, 0)::int as orders, coalesce(o.cancelled, 0)::int as cancelled,
  coalesce(o.spent, 0) as spent, o.last_order_at
from public.customers c
left join (
  select business_id, shopify_customer_id, count(*) as orders,
    count(*) filter (where order_status = 'cancelled') as cancelled,
    sum(total_amount) filter (where order_status <> 'cancelled') as spent,
    max(shopify_created_at) as last_order_at
  from public.orders where shopify_customer_id is not null group by 1, 2
) o on o.business_id = c.business_id and o.shopify_customer_id = c.shopify_customer_id;

create view public.customer_totals with (security_invoker = true) as
select business_id, count(*)::int as customers, count(*) filter (where orders > 1)::int as returning_customers,
  count(*) filter (where orders = 0)::int as no_orders,
  count(*) filter (where email_marketing = 'SUBSCRIBED')::int as subscribers
from public.customer_list group by 1;
revoke all on public.customer_list, public.customer_totals from anon, authenticated;
grant select on public.customer_list, public.customer_totals to authenticated;

-- Points orders to their customers. `links` is [{"order": 1, "customer": 2 or null}, ...]; returns how many changed.
create function public.link_order_customers(business uuid, links jsonb) returns integer
language sql security invoker set search_path = '' as $$
  with changed as (
    update public.orders o set shopify_customer_id = l.customer
    from jsonb_to_recordset(links) as l("order" bigint, customer bigint)
    where o.business_id = business and o.shopify_order_id = l."order" and o.shopify_customer_id is distinct from l.customer
    returning 1
  )
  select count(*)::int from changed;
$$;
revoke execute on function public.link_order_customers(uuid, jsonb) from public;
grant execute on function public.link_order_customers(uuid, jsonb) to authenticated, anon;
