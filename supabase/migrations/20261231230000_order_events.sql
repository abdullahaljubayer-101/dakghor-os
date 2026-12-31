-- What happened to an order that its customer should hear about. A row is only made while a message about it is
-- switched on, whoever changed the order: you, the sync or Shopify. DakghorOS then sends it and fills in handled_at.
create table public.order_events (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  order_id uuid not null references public.orders (id) on delete cascade,
  event text not null,
  amount numeric(12,2),                      -- the money it is about: what came in, or what is sent back
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index order_events_order_idx on public.order_events (order_id);
create index order_events_open_idx on public.order_events (business_id, created_at) where handled_at is null;

alter table public.order_events enable row level security;
revoke all on public.order_events from anon, authenticated;
grant select, update on public.order_events to authenticated, anon;
create policy "Owners handle their order events" on public.order_events for select to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Owners update their order events" on public.order_events for update to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs read order events" on public.order_events for select to anon using ((select private.is_job()));
create policy "Jobs update order events" on public.order_events for update to anon
  using ((select private.is_job())) with check ((select private.is_job()));

-- One email and one SMS at most for everything that happens, no matter how often it's tried.
alter table public.messages add column order_event_id uuid references public.order_events (id) on delete set null;
create unique index messages_order_event_once on public.messages (order_event_id, channel) where order_event_id is not null;

-- The products as a customer sees them, so a link or a picture that changes doesn't count as a new order.
create function private.order_contents(items jsonb) returns jsonb
language sql immutable set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_array(i ->> 'name', i ->> 'quantity') order by i ->> 'name', i ->> 'quantity'), '[]')
  from jsonb_array_elements(case when jsonb_typeof(items) = 'array' then items else '[]' end) i
$$;

create function private.note_order_events() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  is_open boolean := new.order_status in ('pending', 'hold', 'processing');
  happened text[] := '{}';
  amounts numeric[] := '{}';
begin
  if new.source not in ('shopify', 'chat', 'phone') then return null; end if;

  -- The same rules as cancelEvent() in the app.
  if new.order_status is distinct from old.order_status then
    if new.order_status = 'hold' then
      happened := happened || 'order_hold'::text; amounts := amounts || null::numeric;
    elsif new.order_status = 'complete' then
      happened := happened || 'order_complete'::text; amounts := amounts || null::numeric;
    elsif new.order_status = 'cancelled' and old.order_status <> 'complete' then
      happened := happened || (case
        when new.steadfast_status = 'partial_delivered' then 'parcel_partial'
        when (new.sent_to_steadfast_at is not null or new.steadfast_consignment_id is not null)
          and coalesce(new.steadfast_status, '') not in ('in_review', 'unknown') then 'parcel_returned'
        else 'order_cancelled' end);
      amounts := amounts || new.refund_due;
    end if;
  end if;
  if new.order_status = 'processing' and old.sent_to_steadfast_at is null and new.sent_to_steadfast_at is not null then
    happened := happened || 'order_sent'::text; amounts := amounts || null::numeric;
  end if;
  -- Shopify's totals can be a paisa off, which nobody has to hear about. Neither is an order that is still being made:
  -- its discount is only added right after it came in.
  if is_open and new.created_at < now() - interval '2 minutes' and (
    abs(new.total_amount - old.total_amount) > 0.1
    or new.delivery_charge <> old.delivery_charge
    or (new.items is distinct from old.items and private.order_contents(new.items) <> private.order_contents(old.items))
  ) then
    happened := happened || 'order_changed'::text; amounts := amounts || greatest(new.refund_due - old.refund_due, 0);
  end if;
  if is_open and new.bkash_paid > old.bkash_paid then
    happened := happened || 'payment_received'::text; amounts := amounts || (new.bkash_paid - old.bkash_paid);
  end if;
  if old.refund_due > 0 and new.refund_due = 0 then
    happened := happened || 'refund_sent'::text; amounts := amounts || old.refund_due;
  end if;

  if cardinality(happened) = 0 then return null; end if;
  insert into public.order_events (business_id, order_id, event, amount)
  select new.business_id, new.id, h.event, h.amount
  from unnest(happened, amounts) as h (event, amount)
  where exists (
    select 1 from public.notification_settings s
    where s.business_id = new.business_id and s.event = h.event and s.enabled
  );
  return null;
end;
$$;
revoke execute on function private.note_order_events(), private.order_contents(jsonb) from public;

create trigger orders_note_events
  after update of order_status, sent_to_steadfast_at, total_amount, delivery_charge, items, bkash_paid, payment_status, refund_due
  on public.orders for each row execute function private.note_order_events();
