-- Rights & reproduction, phase 1: every work carries who holds its copyright,
-- what others may do with images of it, and whether it may be used to train AI.
-- Defaults protect the artist: null holder = the artist, null status = all
-- rights reserved, AI training opted out.

alter table public.artworks
  add column if not exists copyright_holder text,
  add column if not exists copyright_year smallint,
  add column if not exists rights_status text,
  add column if not exists ai_training_opt_out boolean not null default true;

alter table public.artworks
  drop constraint if exists artworks_rights_status_check;

alter table public.artworks
  add constraint artworks_rights_status_check
  check (rights_status is null or rights_status in (
    'in_copyright', 'cc_by', 'cc_by_nc', 'cc_by_nc_nd', 'public_domain', 'not_evaluated'
  ));

alter table public.artworks
  drop constraint if exists artworks_copyright_year_check;

alter table public.artworks
  add constraint artworks_copyright_year_check
  check (copyright_year is null or copyright_year between 1000 and 2999);

comment on column public.artworks.copyright_holder is
  'Who holds copyright in the work. Null = the artist (artist_name). Selling the object does not transfer it.';
comment on column public.artworks.copyright_year is
  'Year in the copyright notice. Null = the creation year.';
comment on column public.artworks.rights_status is
  'in_copyright (all rights reserved) | cc_by | cc_by_nc | cc_by_nc_nd | public_domain | not_evaluated. Null = in_copyright.';
comment on column public.artworks.ai_training_opt_out is
  'Ask crawlers not to use images of the work for AI training (noai/noimageai).';

-- Visitors can ask the holder for permission to reproduce a work.
alter table public.artwork_inquiries
  drop constraint if exists artwork_inquiries_inquiry_type_check;

alter table public.artwork_inquiries
  add constraint artwork_inquiries_inquiry_type_check
  check (inquiry_type in ('inquire', 'purchase', 'reproduction'));
