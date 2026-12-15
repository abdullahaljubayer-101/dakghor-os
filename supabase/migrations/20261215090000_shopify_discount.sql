-- Total discount Shopify gave on the order (codes, automatic discounts, free delivery).
-- Used to decide whether the courier COD gets rounded up to a multiple of 5.
alter table public.orders add column shopify_discount numeric(12,2) not null default 0 check (shopify_discount >= 0);
