/*
 * -------------------------------------------------------
 * Exhibition artwork order
 *
 * The show's managers arrange its works; the exhibition page and every print
 * (catalog, checklist, labels, zine) follow that order. Works without a
 * position (added since the last arrangement) come after, oldest first.
 * -------------------------------------------------------
 */

alter table public.exhibition_artworks
  add column if not exists position integer;

comment on column public.exhibition_artworks.position is
  'Order of the work in the show, set by its managers (null = after arranged works, by created_at)';

create index if not exists exhibition_artworks_exhibition_position_idx
  on public.exhibition_artworks (exhibition_id, position);
