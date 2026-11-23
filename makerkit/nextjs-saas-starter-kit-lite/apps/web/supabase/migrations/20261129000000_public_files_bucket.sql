-- Public bucket for admin-shared downloads (print-shop PDFs, press kits).
-- Uploads go through service-role signed URLs from /admin/files, so no
-- insert/update policies are needed; public buckets serve reads without RLS.
-- 50 MB matches the project-wide storage upload cap.
insert into storage.buckets (id, name, public, file_size_limit)
values ('public-files', 'public-files', true, 52428800)
on conflict (id) do nothing;
