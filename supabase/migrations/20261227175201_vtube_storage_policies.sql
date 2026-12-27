-- Idempotent storage policies for the vtube-videos bucket.
-- Safe to run even if policies already exist.

do $$ begin
  create policy "vtube public read" on storage.objects
    for select using (bucket_id = 'vtube-videos');
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "vtube user upload own folder" on storage.objects
    for insert to authenticated
    with check (bucket_id = 'vtube-videos' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;

do $$ begin
  create policy "vtube user delete own folder" on storage.objects
    for delete to authenticated
    using (bucket_id = 'vtube-videos' and (storage.foldername(name))[1] = auth.uid()::text);
exception when duplicate_object then null; end $$;
