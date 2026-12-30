-- The courier fee, what came in and the profit are also kept on the order in Shopify, where only staff see them.
alter table public.orders add column shopify_money jsonb;
comment on column public.orders.shopify_money is 'The amounts last written to the order in Shopify.';

-- Orders whose amounts in Shopify are missing or out of date. "wanted" is null when Shopify should have none.
create view public.order_money_to_send with (security_invoker = true) as
select * from (
  select o.id as order_id, o.business_id, o.shopify_order_id, o.shopify_money as sent,
    case when m.order_id is not null then jsonb_strip_nulls(jsonb_build_object(
      'courier_fee', m.delivery_fee + m.cod_fee,
      'cod_fee', m.cod_fee,
      'received', m.received,
      -- Without the products' cost it isn't known yet.
      'profit', case when m.cost is not null then m.profit end
    )) end as wanted
  from public.orders o
  left join public.order_money m on m.order_id = o.id
  where o.source in ('shopify', 'chat', 'phone')
    and o.shopify_order_id is not null
    and o.deleted_in_shopify_at is null
) x
where wanted is distinct from sent;

-- The jobs read these too. Row level security on the orders and payouts still decides what they get.
revoke all on public.order_money_to_send from anon, authenticated;
grant select on public.order_money_to_send, public.order_money to authenticated, anon;
