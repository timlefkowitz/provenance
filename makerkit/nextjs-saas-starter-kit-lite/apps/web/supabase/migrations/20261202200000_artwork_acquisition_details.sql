-- Acquisition details on the work itself: how and when it joined the
-- collection, and from whom. These are the catalogue facts; prices, legal
-- status and fund sources stay private in Operations (public.acquisitions).
alter table public.artworks
  add column if not exists acquisition_method text,
  add column if not exists acquisition_date date,
  add column if not exists acquisition_source text,
  add column if not exists acquisition_source_is_public boolean not null default false;

comment on column public.artworks.acquisition_method is
  'purchase | gift | bequest | exchange | transfer | commission | other';
comment on column public.artworks.acquisition_date is 'When the work joined the collection';
comment on column public.artworks.acquisition_source is 'Donor, seller or estate the work came from';
comment on column public.artworks.acquisition_source_is_public is
  'Show the source on the public record (donors are often anonymous)';

-- Backfill from Operations: the latest acquisition per work fills fields
-- that are still empty. Accession numbers are copied only where the work has
-- none and no other work under the same profile/account already uses it.
with latest as (
  select distinct on (a.artwork_id)
    a.artwork_id, a.acquisition_type, a.acquisition_date, nullif(trim(a.seller_name), '') as seller_name,
    nullif(trim(a.accession_number), '') as accession_number
  from public.acquisitions a
  order by a.artwork_id, a.created_at desc
)
update public.artworks w
set
  acquisition_method = coalesce(w.acquisition_method, l.acquisition_type),
  acquisition_date = coalesce(w.acquisition_date, l.acquisition_date),
  acquisition_source = coalesce(w.acquisition_source, l.seller_name)
from latest l
where l.artwork_id = w.id
  and (w.acquisition_method is null or w.acquisition_date is null or w.acquisition_source is null);

with latest as (
  select distinct on (a.artwork_id) a.artwork_id, nullif(trim(a.accession_number), '') as accession_number
  from public.acquisitions a
  order by a.artwork_id, a.created_at desc
),
candidates as (
  select
    w.id,
    l.accession_number,
    coalesce(w.gallery_profile_id::text, 'acct:' || w.account_id::text) as scope,
    w.gallery_profile_id,
    w.account_id
  from latest l
  join public.artworks w on w.id = l.artwork_id
  where l.accession_number is not null
    and w.accession_number is null
    and w.voided_at is null
),
ranked as (
  -- One work per number within a scope, so the unique index can't fail.
  select c.*, row_number() over (partition by c.scope, lower(c.accession_number) order by c.id) as rn
  from candidates c
)
update public.artworks w
set accession_number = r.accession_number
from ranked r
where r.id = w.id
  and r.rn = 1
  and not exists (
    select 1 from public.artworks o
    where o.id <> w.id
      and o.voided_at is null
      and lower(o.accession_number) = lower(r.accession_number)
      and (
        (r.gallery_profile_id is not null and o.gallery_profile_id = r.gallery_profile_id)
        or (r.gallery_profile_id is null and o.gallery_profile_id is null and o.account_id = r.account_id)
      )
  );
