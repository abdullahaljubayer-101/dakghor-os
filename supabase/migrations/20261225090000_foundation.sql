-- Phase 1: one login only, orders from every source, and a safe way in for background jobs.

-- 1. DakghorOS belongs to one shop. Once its account exists, every new sign-up is refused.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.businesses) then
    raise exception 'Sign-ups are closed.';
  end if;
  insert into public.businesses (owner_id, name, owner_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'company_name'), ''), 'My business'),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'owner_name'), ''), split_part(new.email, '@', 1))
  );
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- 2. Where an order came from. Old website and sheet orders have no Shopify ID, and their numbers can repeat
--    a Shopify order's number, so a number is only unique inside its own source.
alter table public.orders
  add column source text not null default 'shopify'
    check (source in ('shopify', 'chat', 'phone', 'website', 'sheet'));
alter table public.orders alter column shopify_order_id drop not null;
alter table public.orders add constraint orders_shopify_source_has_id
  check (source <> 'shopify' or shopify_order_id is not null);
create unique index orders_source_number_key on public.orders (business_id, source, order_number)
  where shopify_order_id is null;

-- 3. Background jobs and webhooks have no signed-in user. They send a secret key in a request header, and
--    only its SHA-256 hash is stored here, in a schema the API doesn't expose.
create schema if not exists private;
revoke all on schema private from public;
create table private.job_key (hash text primary key);
alter table private.job_key enable row level security;

create function private.is_job()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from private.job_key k
    where k.hash = encode(
      sha256(convert_to(coalesce(nullif(current_setting('request.headers', true), '')::json ->> 'x-dakghor-job', ''), 'utf8')),
      'hex'
    )
  );
$$;
revoke execute on function private.is_job() from public;
grant usage on schema private to anon;
grant execute on function private.is_job() to anon;

-- 4. What each job did, shown in Settings.
create table public.job_runs (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  job text not null check (job in ('backup', 'shopify')),
  ok boolean not null,
  message text not null,
  file text,                 -- backup file name, when there is one
  file_bytes bigint,
  finished_at timestamptz not null default now()
);
create index job_runs_business_finished_idx on public.job_runs (business_id, finished_at desc);
alter table public.job_runs enable row level security;
revoke all on public.job_runs from anon, authenticated;
grant select on public.job_runs to authenticated;
grant select, insert on public.job_runs to anon;
create policy "Owners read their job runs" on public.job_runs for select to authenticated
  using (business_id in (select id from public.businesses where owner_id = (select auth.uid())));

-- 5. Signed-out requests get only what jobs need, and row level security lets them in only with the key.
revoke all on public.businesses, public.orders, public.business_secrets,
  public.steadfast_payouts, public.steadfast_payout_items from anon;
grant select on public.businesses, public.business_secrets,
  public.steadfast_payouts, public.steadfast_payout_items to anon;
grant update (shopify_last_order_created_at) on public.businesses to anon;
grant select, insert, update on public.orders to anon;

create policy "Jobs read businesses" on public.businesses for select to anon using ((select private.is_job()));
create policy "Jobs update businesses" on public.businesses for update to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Jobs read secrets" on public.business_secrets for select to anon using ((select private.is_job()));
create policy "Jobs read orders" on public.orders for select to anon using ((select private.is_job()));
create policy "Jobs insert orders" on public.orders for insert to anon with check ((select private.is_job()));
create policy "Jobs update orders" on public.orders for update to anon
  using ((select private.is_job())) with check ((select private.is_job()));
create policy "Jobs read payouts" on public.steadfast_payouts for select to anon using ((select private.is_job()));
create policy "Jobs read payout items" on public.steadfast_payout_items for select to anon using ((select private.is_job()));
create policy "Jobs read runs" on public.job_runs for select to anon using ((select private.is_job()));
create policy "Jobs insert runs" on public.job_runs for insert to anon with check ((select private.is_job()));

-- 6. Every table with its key and row count. The backup compares this with what it read, so a table that is
--    added later but not readable by jobs makes the backup fail loudly instead of being left out.
create function public.backup_tables()
returns table (table_name text, key_column text, row_count bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not private.is_job() then
    raise exception 'Not allowed.' using errcode = '42501';
  end if;
  for table_name, key_column in
    select c.relname::text, (
      select a.attname::text from pg_catalog.pg_index i
      join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = i.indkey[0]
      where i.indrelid = c.oid and i.indisprimary
    )
    from pg_catalog.pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
    order by c.relname
  loop
    execute format('select count(*) from public.%I', table_name) into row_count;
    return next;
  end loop;
end;
$$;
revoke execute on function public.backup_tables() from public, authenticated;
grant execute on function public.backup_tables() to anon;
