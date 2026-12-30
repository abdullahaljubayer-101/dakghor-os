-- Customers from the time before Shopify were added on 30 December 2026. They count from their first order, not from that day.
create or replace view public.customer_list with (security_invoker = true) as
select c.id, c.business_id, c.shopify_customer_id, c.name, c.email, c.phone, c.address, c.city, c.address_phone, c.note,
  c.tags, c.email_marketing, c.sms_marketing, c.shopify_created_at, c.created_at, c.updated_at,
  coalesce(o.orders, 0)::int as orders, coalesce(o.cancelled, 0)::int as cancelled,
  coalesce(o.spent, 0) as spent, o.last_order_at,
  least(c.shopify_created_at, o.first_order_at) as customer_since
from public.customers c
left join (
  select business_id, shopify_customer_id, count(*) as orders,
    count(*) filter (where order_status = 'cancelled') as cancelled,
    sum(total_amount) filter (where order_status <> 'cancelled') as spent,
    max(shopify_created_at) as last_order_at, min(shopify_created_at) as first_order_at
  from public.orders where shopify_customer_id is not null group by 1, 2
) o on o.business_id = c.business_id and o.shopify_customer_id = c.shopify_customer_id;
