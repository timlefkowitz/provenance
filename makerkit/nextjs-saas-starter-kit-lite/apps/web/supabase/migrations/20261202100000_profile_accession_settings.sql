-- An institution's or gallery's numbering choices: scheme, separator, padding,
-- which year leads, default credit line / classification, and the last number
-- used before Provenance. Read with readAccessionSettings (src/lib/accession-settings.ts).
alter table public.user_profiles
  add column if not exists accession_settings jsonb;

comment on column public.user_profiles.accession_settings is
  'Accession numbering settings for an institution/gallery profile (see src/lib/accession-settings.ts).';
