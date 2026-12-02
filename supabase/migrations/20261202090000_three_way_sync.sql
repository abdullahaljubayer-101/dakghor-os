-- When the invoice sticker was last printed (Print becomes Reprint).
alter table public.orders add column printed_at timestamptz;
-- Times Steadfast answered 401 for an order it doesn't know. 10 of those in 5 minutes lock the keys,
-- so Sync keeps a rolling count across runs.
alter table public.businesses add column steadfast_rejections timestamptz[] not null default '{}';
create index orders_business_status_checked_idx on public.orders (business_id, order_status, steadfast_checked_at nulls first);
