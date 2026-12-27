-- Create the public vtube-videos Storage bucket (idempotent) for 10-30s MVP uploads.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'vtube-videos',
  'vtube-videos',
  true,
  52428800,
  array['video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update set
  public = true,
  file_size_limit = 52428800,
  allowed_mime_types = array['video/mp4', 'video/webm', 'video/quicktime'];

-- Ensure idempotent policies on storage.objects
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
