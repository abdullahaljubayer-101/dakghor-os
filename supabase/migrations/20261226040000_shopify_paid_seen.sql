alter table public.orders add column shopify_paid_seen boolean not null default false;
comment on column public.orders.shopify_paid_seen is
  'Shopify''s Paid was already taken over once, so an order set back to Unpaid by hand stays Unpaid.';
