-- Marketing: email campaigns through Brevo and SMS campaigns through Green Web.
alter table public.businesses
  add column brevo_connected boolean not null default false,
  add column marketing_email_from text;
alter table public.business_secrets
  add column brevo_api_key text,
  add column brevo_webhook_token text;

-- Everyone who can be reached, per channel: a stop only counts for its own channel. The token is the end of the
-- short stop link in an SMS.
create table public.marketing_contacts (
  token text primary key,
  business_id uuid not null references public.businesses (id) on delete cascade,
  channel text not null check (channel in ('email', 'sms')),
  contact text not null,
  stopped_at timestamptz,
  stop_reason text check (stop_reason in ('customer', 'owner', 'bounced', 'spam')),
  allowed_at timestamptz,                    -- the owner switched it on again, also when Shopify still says no
  created_at timestamptz not null default now(),
  unique (business_id, channel, contact)
);

create table public.campaigns (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  status text not null default 'draft'
    check (status in ('draft', 'scheduled', 'sending', 'paused', 'done', 'cancelled')),
  audience text not null default 'recent' check (audience in ('all', 'recent', 'repeat', 'lapsed', 'never', 'picked')),
  picked text[] not null default '{}',       -- the addresses and numbers of 'picked'
  max_people integer check (max_people > 0),
  use_email boolean not null default true,
  use_sms boolean not null default false,
  sms_without_email boolean not null default true,  -- with both: SMS only to people without an email address
  email_subject text not null default '',
  email_body text not null default '',
  sms_body text not null default '',
  scheduled_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  problem text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger campaigns_updated_at before update on public.campaigns
  for each row execute function public.set_updated_at();
create index campaigns_business_idx on public.campaigns (business_id, created_at desc);

-- Brevo sends 300 free emails a day, so a big campaign goes out in parts.
create table public.campaign_batches (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  brevo_campaign_id bigint,
  sent_at timestamptz,
  created_at timestamptz not null default now()
);
create index campaign_batches_campaign_idx on public.campaign_batches (campaign_id);
create index campaign_batches_brevo_idx on public.campaign_batches (brevo_campaign_id);
create index campaign_batches_business_idx on public.campaign_batches (business_id);

create table public.campaign_recipients (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  campaign_id uuid not null references public.campaigns (id) on delete cascade,
  batch_id uuid references public.campaign_batches (id) on delete set null,
  shopify_customer_id bigint,
  channel text not null check (channel in ('email', 'sms')),
  contact text not null,
  name text not null default '',
  position integer not null,
  status text not null default 'queued'
    check (status in ('queued', 'sending', 'sent', 'delivered', 'failed', 'bounced', 'complained', 'skipped')),
  error text,
  claimed_at timestamptz,
  sent_at timestamptz,
  opened_at timestamptz,
  clicked_at timestamptz,
  stopped_at timestamptz,
  -- Nobody gets the same campaign twice.
  unique (campaign_id, channel, contact)
);
create index campaign_recipients_open_idx on public.campaign_recipients (campaign_id, channel, position) where status = 'queued';
create index campaign_recipients_batch_idx on public.campaign_recipients (batch_id, contact) where batch_id is not null;
create index campaign_recipients_contact_idx on public.campaign_recipients (business_id, channel, contact);

alter table public.marketing_contacts enable row level security;
alter table public.campaigns enable row level security;
alter table public.campaign_batches enable row level security;
alter table public.campaign_recipients enable row level security;
revoke all on public.marketing_contacts, public.campaigns, public.campaign_batches, public.campaign_recipients from anon, authenticated;
grant select, insert, update on public.marketing_contacts, public.campaign_batches, public.campaign_recipients to authenticated, anon;
grant select, insert, update, delete on public.campaigns to authenticated;
grant select, update on public.campaigns to anon;

create policy "Owners manage their marketing contacts" on public.marketing_contacts for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage marketing contacts" on public.marketing_contacts for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Owners manage their campaigns" on public.campaigns for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage campaigns" on public.campaigns for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Owners manage their campaign batches" on public.campaign_batches for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage campaign batches" on public.campaign_batches for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Owners manage their campaign recipients" on public.campaign_recipients for all to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())))
  with check (business_id in (select id from public.businesses where owner_id = (select auth.uid())));
create policy "Jobs manage campaign recipients" on public.campaign_recipients for all to anon
  using ((select private.is_job())) with check ((select private.is_job()));

-- Seven characters that can't be mistaken for each other: about 27 billion possible links. Bytes 6 and 8 of a random
-- UUID aren't fully random, so they're left out.
create function public.short_token() returns text
language sql volatile set search_path = '' as $$
  select string_agg(substr('abcdefghjkmnpqrstuvwxyz234567899', get_byte(u.b, i) % 32 + 1, 1), '')
  from (select uuid_send(gen_random_uuid()) as b) u, unnest(array[0, 1, 2, 3, 4, 5, 9]) i
$$;
alter table public.marketing_contacts alter column token set default public.short_token();

-- Who a campaign reaches: one row per email address and per phone number, without the ones that said stop.
-- The people who bought last come first.
create function public.marketing_people(business uuid, who text, picked text[] default '{}')
returns table (channel text, contact text, name text, shopify_customer_id bigint, has_email boolean, last_order_at timestamptz)
language sql stable security invoker set search_path = '' as $$
  with bought as (
    select o.shopify_customer_id as id, count(*) filter (where o.order_status = 'complete') as received,
      max(o.shopify_created_at) filter (where o.order_status = 'complete') as last_received,
      max(o.shopify_created_at) as last_order
    from public.orders o where o.business_id = business and o.shopify_customer_id is not null group by 1
  ), people as (
    select c.shopify_customer_id as id, c.name as name, b.last_order,
      case when lower(trim(c.email)) ~ '^[a-z0-9._%+''-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$' then lower(trim(c.email)) end as email,
      case when c.phone ~ '^01[3-9][0-9]{8}$' then c.phone when c.address_phone ~ '^01[3-9][0-9]{8}$' then c.address_phone end as phone,
      c.email_marketing, c.sms_marketing
    from public.customers c left join bought b on b.id = c.shopify_customer_id
    where c.business_id = business and case who
      when 'all' then true
      when 'picked' then true
      when 'recent' then b.last_received >= now() - interval '180 days'
      when 'repeat' then b.received >= 2
      when 'lapsed' then b.last_received < now() - interval '180 days'
      when 'never' then coalesce(b.received, 0) = 0
      else false end
  ), reach as (
    select 'email' as channel, email as contact, p.name, p.id, p.last_order, email_marketing = 'UNSUBSCRIBED' as no, true as has_email from people p where email is not null
    union all
    select 'sms', phone, p.name, p.id, p.last_order, sms_marketing = 'UNSUBSCRIBED', email is not null
      and email_marketing <> 'UNSUBSCRIBED'
      and not exists (select 1 from public.marketing_contacts e where e.business_id = business and e.channel = 'email'
        and e.contact = p.email and e.stopped_at is not null)
    from people p where phone is not null
    union all
    -- Typed in by hand, so they don't have to be customers.
    select case when t like '%@%' then 'email' else 'sms' end, t, '', null, null, false, false
    from unnest(picked) t where who = 'picked'
  ), one as (
    select distinct on (r.channel, r.contact) r.channel, r.contact, r.name, r.id, r.has_email, r.last_order,
      bool_or(r.no) over (partition by r.channel, r.contact) as no
    from reach r where who <> 'picked' or r.contact = any (picked)
    order by r.channel, r.contact, r.last_order desc nulls last, r.id desc nulls last
  )
  select o.channel, o.contact, o.name, o.id, o.has_email, o.last_order
  from one o left join public.marketing_contacts m
    on m.business_id = business and m.channel = o.channel and m.contact = o.contact
  where m.stopped_at is null and (not o.no or m.allowed_at is not null)
$$;

-- How many people each group has.
create function public.marketing_reach(business uuid)
returns table (audience text, emails integer, phones integer, phones_without_email integer)
language sql stable security invoker set search_path = '' as $$
  select a.audience, count(*) filter (where p.channel = 'email')::int, count(*) filter (where p.channel = 'sms')::int,
    count(*) filter (where p.channel = 'sms' and not p.has_email)::int
  from unnest(array['all', 'recent', 'repeat', 'lapsed', 'never']) as a (audience)
  cross join lateral public.marketing_people(business, a.audience) p
  group by 1
$$;

-- Fills in who gets the campaign and starts it. False when it was already started.
create function public.start_campaign(campaign uuid) returns boolean
language plpgsql security invoker set search_path = '' as $$
declare c public.campaigns;
begin
  update public.campaigns set status = 'sending', started_at = now(), problem = null
    where id = campaign and status in ('draft', 'scheduled') returning * into c;
  if not found then return false; end if;

  insert into public.campaign_recipients (business_id, campaign_id, shopify_customer_id, channel, contact, name, position)
  select c.business_id, c.id, r.shopify_customer_id, r.channel, r.contact, r.name, r.n
  from (
    select p.*, row_number() over (partition by p.channel order by p.last_order_at desc nulls last, p.contact) as n
    from public.marketing_people(c.business_id, c.audience, c.picked) p
    where (p.channel = 'email' and c.use_email)
      or (p.channel = 'sms' and c.use_sms and not (c.use_email and c.sms_without_email and c.audience <> 'picked' and p.has_email))
  ) r where c.max_people is null or r.n <= c.max_people;

  -- Every SMS gets a stop link of its own.
  insert into public.marketing_contacts (business_id, channel, contact)
  select r.business_id, r.channel, r.contact from public.campaign_recipients r where r.campaign_id = c.id and r.channel = 'sms'
  on conflict (business_id, channel, contact) do nothing;
  return true;
end;
$$;

-- Takes the next people to send to. Two runs never take the same person, and whoever said stop in the meantime is skipped.
create function public.take_recipients(campaign uuid, on_channel text, how_many integer, in_batch uuid default null)
returns table (id uuid, contact text, name text, token text)
language plpgsql security invoker set search_path = '' as $$
begin
  update public.campaign_recipients r set status = 'skipped', error = 'Said stop before it was sent.'
  from public.marketing_contacts m
  where r.campaign_id = campaign and r.channel = on_channel and r.status = 'queued'
    and m.business_id = r.business_id and m.channel = r.channel and m.contact = r.contact and m.stopped_at is not null;
  return query
  with taken as (
    update public.campaign_recipients r set status = 'sending', claimed_at = now(), batch_id = in_batch
    where r.id in (
      select q.id from public.campaign_recipients q
      join public.campaigns c on c.id = q.campaign_id and c.status = 'sending'
      where q.campaign_id = campaign and q.channel = on_channel and q.status = 'queued'
      order by q.position limit how_many for update of q skip locked
    )
    returning r.id, r.contact, r.name, r.business_id, r.channel
  )
  select t.id, t.contact, t.name, m.token
  from taken t left join public.marketing_contacts m
    on m.business_id = t.business_id and m.channel = t.channel and m.contact = t.contact;
end;
$$;

revoke execute on function public.marketing_people(uuid, text, text[]), public.marketing_reach(uuid), public.start_campaign(uuid),
  public.take_recipients(uuid, text, integer, uuid), public.short_token() from public;
grant execute on function public.marketing_people(uuid, text, text[]), public.marketing_reach(uuid), public.start_campaign(uuid),
  public.take_recipients(uuid, text, integer, uuid), public.short_token() to authenticated, anon;

-- How each campaign did. Orders count when someone who got it ordered within 7 days.
create view public.campaign_results with (security_invoker = true) as
select r.campaign_id, r.business_id, r.channel, count(*)::int as people,
  count(*) filter (where r.status in ('queued', 'sending'))::int as waiting,
  count(*) filter (where r.sent_at is not null)::int as sent,
  count(*) filter (where r.status = 'delivered')::int as delivered,
  count(*) filter (where r.opened_at is not null)::int as opened,
  count(*) filter (where r.clicked_at is not null)::int as clicked,
  count(*) filter (where r.status in ('failed', 'bounced'))::int as failed,
  count(*) filter (where r.status = 'complained')::int as complained,
  count(*) filter (where r.stopped_at is not null)::int as stopped,
  coalesce(sum(o.orders), 0)::int as orders, coalesce(sum(o.amount), 0) as amount
from public.campaign_recipients r
left join lateral (
  select count(*) as orders, sum(o.total_amount) as amount from public.orders o
  where o.business_id = r.business_id and o.shopify_customer_id = r.shopify_customer_id and o.order_status <> 'cancelled'
    and o.shopify_created_at between r.sent_at and r.sent_at + interval '7 days'
) o on r.sent_at is not null
group by 1, 2, 3;
revoke all on public.campaign_results from anon, authenticated;
grant select on public.campaign_results to authenticated;
