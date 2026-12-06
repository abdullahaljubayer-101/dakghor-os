-- Storage needs a select policy to find a file before it can delete or replace it.
create policy "Owners read their branding" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'branding'
    and (storage.foldername(name))[1] in (select id::text from public.businesses where owner_id = (select auth.uid()))
  );
