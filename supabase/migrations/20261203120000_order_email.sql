-- Customer email from the Shopify order, for Steadfast and (later) email marketing.
alter table public.orders add column email text;
