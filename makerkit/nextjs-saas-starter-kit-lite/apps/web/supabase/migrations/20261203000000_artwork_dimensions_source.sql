-- How an artwork's dimensions were obtained. Dimensions print on certificates,
-- so a value suggested from a photo is recorded as such until someone types or
-- confirms a measurement. Null = entered before this column existed (manual).

alter table public.artworks
  add column if not exists dimensions_source text;

alter table public.artworks
  drop constraint if exists artworks_dimensions_source_check;

alter table public.artworks
  add constraint artworks_dimensions_source_check
  check (dimensions_source is null or dimensions_source in ('manual', 'lidar', 'reference', 'ai_estimate'));

comment on column public.artworks.dimensions_source is
  'How dimensions were obtained: manual (typed), lidar (iOS ARKit/LiDAR measurement), reference (scaled from a known object in the photo), ai_estimate (model guess from scene cues). Null = legacy/manual.';
