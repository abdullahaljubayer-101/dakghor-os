create type public.payment_status as enum ('unpaid', 'paid_bkash', 'paid_cod');
create type public.order_status as enum ('pending', 'hold', 'processing', 'complete', 'cancelled');

create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- One business per account
create table public.businesses (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  owner_name text not null check (char_length(owner_name) between 1 and 120),
  website text check (char_length(website) <= 200),
  invoice_footer text check (char_length(invoice_footer) <= 200),
  shopify_store_domain text,
  shopify_client_id text,
  shopify_connected boolean not null default false,
  steadfast_connected boolean not null default false,
  shopify_last_order_created_at timestamptz,
  steadfast_initial_sync_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- API secrets, encrypted by the app (AES-256-GCM) before they are stored
create table public.business_secrets (
  business_id uuid primary key references public.businesses (id) on delete cascade,
  shopify_client_secret text,
  steadfast_api_key text,
  steadfast_secret_key text,
  updated_at timestamptz not null default now()
);

create table public.orders (
  id uuid primary key default gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  shopify_order_id bigint not null,
  order_number text not null,
  shopify_created_at timestamptz not null,
  customer_name text not null default '',
  phone text not null default '',
  address text not null default '',
  city text not null default '',
  shipping_title text,
  customer_note text,
  total_amount numeric(12, 2) not null default 0,
  items jsonb not null default '[]'::jsonb,
  payment_status public.payment_status not null default 'unpaid',
  order_status public.order_status not null default 'pending',
  steadfast_consignment_id bigint,
  steadfast_tracking_code text,
  steadfast_status text,
  steadfast_checked_at timestamptz,
  sent_to_steadfast_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (business_id, shopify_order_id)
);

create index orders_business_created_idx on public.orders (business_id, shopify_created_at desc);
create index orders_business_status_idx on public.orders (business_id, order_status);

create trigger businesses_updated_at before update on public.businesses
  for each row execute function public.set_updated_at();
create trigger business_secrets_updated_at before update on public.business_secrets
  for each row execute function public.set_updated_at();
create trigger orders_updated_at before update on public.orders
  for each row execute function public.set_updated_at();

alter table public.businesses enable row level security;
alter table public.business_secrets enable row level security;
alter table public.orders enable row level security;

create policy "Owners read their business" on public.businesses
  for select to authenticated using (owner_id = (select auth.uid()));
create policy "Owners update their business" on public.businesses
  for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

create policy "Owners read their orders" on public.orders
  for select to authenticated using (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );
create policy "Owners update their orders" on public.orders
  for update to authenticated using (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  ) with check (
    business_id in (select id from public.businesses where owner_id = (select auth.uid()))
  );

revoke update on public.businesses from authenticated;
grant update (name, owner_name, website, invoice_footer) on public.businesses to authenticated;
revoke update on public.orders from authenticated;
grant update (payment_status, order_status) on public.orders to authenticated;
revoke all on public.business_secrets from anon, authenticated;

-- Create the business when an account registers
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.businesses (owner_id, name, owner_name)
  values (
    new.id,
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'company_name'), ''), 'My business'),
    coalesce(nullif(trim(new.raw_user_meta_data ->> 'owner_name'), ''), split_part(new.email, '@', 1))
  );
  return new;
end;
$$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

revoke execute on function public.handle_new_user() from public, anon, authenticated;
