alter table public.businesses add column sync_started_at timestamptz;
comment on column public.businesses.sync_started_at is 'Set while Sync Order Status runs, so two of them never work on the same orders.';
grant update (steadfast_rejections, sync_started_at) on public.businesses to anon;

alter table public.orders add column refund_due numeric(12,2) not null default 0 check (refund_due >= 0);
comment on column public.orders.refund_due is 'bKash money of a cancelled order that still has to be sent back by hand. 0 once it was sent.';
create index orders_refund_due_idx on public.orders (business_id) where refund_due > 0;
