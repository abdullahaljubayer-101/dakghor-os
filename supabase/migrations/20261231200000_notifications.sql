-- Messages to customers: which ones are switched on, their texts, and everything that was sent.

-- Resend sends the order emails. Its key and the secret that signs its delivery reports are stored encrypted.
alter table public.businesses
  add column resend_connected boolean not null default false,
  add column order_email_from text;
alter table public.business_secrets
  add column resend_api_key text,
  add column resend_webhook_secret text;

-- One row per event and channel, made the first time it's changed. No subject or body means the built-in text.
create table public.notification_settings (
  business_id uuid not null references public.businesses (id) on delete cascade,
  event text not null,
  channel text not null check (channel in ('email', 'sms')),
  enabled boolean not null default false,
  subject text,
  body text,
  updated_at timestamptz not null default now(),
  primary key (business_id, event, channel)
);
create trigger notification_settings_updated_at before update on public.notification_settings
  for each row execute function public.set_updated_at();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  order_id uuid references public.orders (id) on delete set null,
  event text not null,
  channel text not null check (channel in ('email', 'sms')),
  recipient text not null,
  subject text,
  body text not null,
  status text not null default 'sending'
    check (status in ('sending', 'sent', 'delayed', 'delivered', 'failed', 'bounced', 'complained')),
  error text,
  provider_id text,                          -- the message's ID at Resend
  is_test boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger messages_updated_at before update on public.messages
  for each row execute function public.set_updated_at();
create index messages_order_idx on public.messages (order_id) where order_id is not null;
create index messages_business_created_idx on public.messages (business_id, created_at desc);

alter table public.notification_settings enable row level security;
alter table public.messages enable row level security;
revoke all on public.notification_settings, public.messages from anon, authenticated;
grant select, insert, update, delete on public.notification_settings to authenticated;
grant select on public.notification_settings to anon;
grant select, insert, update on public.messages to authenticated, anon;

create policy "Owners manage their notifications" on public.notification_settings for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs read notifications" on public.notification_settings for select to anon
  using ((select private.is_job()));
create policy "Owners manage their messages" on public.messages for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage messages" on public.messages for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));
