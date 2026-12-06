-- Business logo and owner profile picture, stored in a public "branding" bucket under the business id.
alter table public.businesses
  add column logo_url text,
  add column owner_avatar_url text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('branding', 'branding', true, 2097152, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do nothing;

-- Owners can write only inside their own business folder: branding/<business id>/...
create policy "Owners upload their branding" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] in (select id::text from public.businesses where owner_id = (select auth.uid()))
  );
create policy "Owners update their branding" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] in (select id::text from public.businesses where owner_id = (select auth.uid()))
  );
create policy "Owners delete their branding" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] in (select id::text from public.businesses where owner_id = (select auth.uid()))
  );
