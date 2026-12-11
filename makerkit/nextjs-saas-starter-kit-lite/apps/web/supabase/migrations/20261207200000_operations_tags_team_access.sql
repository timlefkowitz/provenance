/*
 * Gallery / institution team access for Operations records and artwork tags.
 *
 * Operations rows and tags are filed under the gallery owner account
 * (account_id). Team members (public.gallery_members on any gallery /
 * institution profile owned by that account) can now read and write them,
 * through public.is_gallery_member_for_exhibition(account_id), which is true
 * for the account itself and for its team.
 *
 * Additive only: new permissive policies sit beside the existing *_own
 * policies; nothing is dropped and no rows change.
 */

-- ------------------------------------------------------------
-- Operations tables with an account_id column
-- ------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'artwork_loan_agreements',
    'invoices',
    'consignments',
    'condition_reports',
    'artwork_shipments',
    'insurance_valuations',
    'acquisitions',
    'exhibition_object_plans',
    'artwork_locations',
    'vendors'
  ]
  loop
    -- Live DB (2026-12-07) is missing consignments and condition_reports even
    -- though 20260430000000 is recorded as applied; skip absent tables.
    if to_regclass('public.' || t) is null then
      raise notice 'operations team access: table public.% missing, skipped', t;
      continue;
    end if;

    execute format('drop policy if exists %I on public.%I', t || '_team_select', t);
    execute format('drop policy if exists %I on public.%I', t || '_team_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_team_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_team_delete', t);

    execute format(
      'create policy %I on public.%I for select to authenticated
         using (public.is_gallery_member_for_exhibition(account_id))',
      t || '_team_select', t);
    execute format(
      'create policy %I on public.%I for insert to authenticated
         with check (public.is_gallery_member_for_exhibition(account_id))',
      t || '_team_insert', t);
    execute format(
      'create policy %I on public.%I for update to authenticated
         using (public.is_gallery_member_for_exhibition(account_id))
         with check (public.is_gallery_member_for_exhibition(account_id))',
      t || '_team_update', t);
    execute format(
      'create policy %I on public.%I for delete to authenticated
         using (public.is_gallery_member_for_exhibition(account_id))',
      t || '_team_delete', t);
  end loop;
end $$;

-- ------------------------------------------------------------
-- Invoice line items follow their invoice
-- ------------------------------------------------------------
drop policy if exists invoice_line_items_team_all on public.invoice_line_items;
create policy invoice_line_items_team_all on public.invoice_line_items
  for all to authenticated
  using (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id
        and public.is_gallery_member_for_exhibition(i.account_id)
    )
  )
  with check (
    exists (
      select 1 from public.invoices i
      where i.id = invoice_id
        and public.is_gallery_member_for_exhibition(i.account_id)
    )
  );

-- ------------------------------------------------------------
-- Tags: a gallery's tag list is shared by its team
-- ------------------------------------------------------------
drop policy if exists tags_team_select on public.tags;
create policy tags_team_select on public.tags
  for select to authenticated
  using (public.is_gallery_member_for_exhibition(account_id));

drop policy if exists tags_team_insert on public.tags;
create policy tags_team_insert on public.tags
  for insert to authenticated
  with check (public.is_gallery_member_for_exhibition(account_id));

drop policy if exists tags_team_update on public.tags;
create policy tags_team_update on public.tags
  for update to authenticated
  using (public.is_gallery_member_for_exhibition(account_id))
  with check (public.is_gallery_member_for_exhibition(account_id));

drop policy if exists tags_team_delete on public.tags;
create policy tags_team_delete on public.tags
  for delete to authenticated
  using (public.is_gallery_member_for_exhibition(account_id));

-- Team members can tag the gallery's works, with the gallery's own tags.
drop policy if exists artwork_tags_team_select on public.artwork_tags;
create policy artwork_tags_team_select on public.artwork_tags
  for select to authenticated
  using (
    exists (
      select 1 from public.artworks a
      where a.id = artwork_tags.artwork_id
        and public.is_gallery_member_for_exhibition(a.account_id)
    )
  );

drop policy if exists artwork_tags_team_insert on public.artwork_tags;
create policy artwork_tags_team_insert on public.artwork_tags
  for insert to authenticated
  with check (
    exists (
      select 1
      from public.artworks a
      join public.tags t on t.id = artwork_tags.tag_id
      where a.id = artwork_tags.artwork_id
        and t.account_id = a.account_id
        and public.is_gallery_member_for_exhibition(a.account_id)
    )
  );

drop policy if exists artwork_tags_team_delete on public.artwork_tags;
create policy artwork_tags_team_delete on public.artwork_tags
  for delete to authenticated
  using (
    exists (
      select 1 from public.artworks a
      where a.id = artwork_tags.artwork_id
        and public.is_gallery_member_for_exhibition(a.account_id)
    )
  );
