-- Provenance records with optional certificates, COA signatures, and museum
-- catalogue fields.
--
-- certificate_type is varchar(50), so the new 'record' value (a provenance
-- record without a certificate) needs no schema change. Existing rows keep
-- their certificate types.

-- ---------------------------------------------------------------------------
-- Signatures
-- ---------------------------------------------------------------------------
alter table public.user_profiles
  add column if not exists signature_path text;

comment on column public.user_profiles.signature_path is
  'Saved signature image in the signatures bucket; copied onto each COA when issued.';

alter table public.artworks
  add column if not exists signature_path text,
  add column if not exists signed_by_name text,
  add column if not exists signed_at timestamptz,
  add column if not exists certificate_issued_at timestamptz;

comment on column public.artworks.signature_path is
  'Snapshot of the artist signature for this COA (signatures bucket). Later changes to the saved signature do not alter it.';
comment on column public.artworks.certificate_issued_at is
  'When a provenance record was upgraded to a certificate (show/authenticity).';

-- Public bucket: certificates are public pages. Writes go through server
-- actions with the service role, so no insert/update policies are needed.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('signatures', 'signatures', true, 2097152, array['image/png', 'image/jpeg'])
on conflict (id) do nothing;

-- ---------------------------------------------------------------------------
-- Museum catalogue fields
-- ---------------------------------------------------------------------------
alter table public.artworks
  add column if not exists classification text,
  add column if not exists credit_line text,
  add column if not exists accession_number text,
  add column if not exists image_dimensions text,
  add column if not exists image_dimensions_label text;

comment on column public.artworks.classification is 'e.g. painting, sculpture, work on paper';
comment on column public.artworks.credit_line is 'e.g. Gift of the artist';
comment on column public.artworks.accession_number is
  'Institutional number; suggested format YEAR.ARTIST.PIECE[.SERIES] (e.g. 2017.01.12), other formats allowed.';
comment on column public.artworks.image_dimensions is 'Image/sheet/plate dimensions, same format as dimensions';
comment on column public.artworks.image_dimensions_label is 'image | sheet | plate | frame';

-- Accession numbers are unique per posting institution/gallery profile, or per
-- account when no profile is set. Voided records free their number.
create unique index if not exists artworks_accession_per_profile_uidx
  on public.artworks (gallery_profile_id, lower(accession_number))
  where accession_number is not null and gallery_profile_id is not null and voided_at is null;

create unique index if not exists artworks_accession_per_account_uidx
  on public.artworks (account_id, lower(accession_number))
  where accession_number is not null and gallery_profile_id is null and voided_at is null;
