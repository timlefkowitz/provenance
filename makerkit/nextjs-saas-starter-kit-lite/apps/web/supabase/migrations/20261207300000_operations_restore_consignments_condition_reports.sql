/*
 * Repair: restore what 20260430000000_operations_consignments_condition_renewal
 * and 20260501000000_operations_counterparty_user_ids should have created.
 *
 * On 2026-12-07 the live database had both versions recorded as applied, but
 * public.consignments and public.condition_reports did not exist, and
 * artwork_loan_agreements lacked renewal_count, original_loan_id,
 * alert_sent_at, borrower_user_id and lender_user_id. The Operations page
 * selects those columns, so the Loans, Consignments and Condition reports tabs
 * were failing.
 *
 * Everything here is idempotent (if not exists / drop policy if exists), so it
 * is a no-op wherever the originals did run. It also adds the gallery-team
 * policies from 20261207200000_operations_tags_team_access, which skipped these
 * two tables because they were missing.
 *
 * Not repeated: the provenance_events event_type check (redefined by later
 * migrations, latest 20261107200000) and the condition-reports bucket (exists).
 * No rows are changed or deleted.
 */

-- ---------------------------------------------------------------------------
-- Artwork loan agreements: renewal, expiry alerts, linked counterparties
-- ---------------------------------------------------------------------------
alter table public.artwork_loan_agreements
  add column if not exists renewal_count integer not null default 0 check (renewal_count >= 0);

alter table public.artwork_loan_agreements
  add column if not exists original_loan_id uuid references public.artwork_loan_agreements(id) on delete set null;

alter table public.artwork_loan_agreements
  add column if not exists alert_sent_at timestamptz;

alter table public.artwork_loan_agreements
  add column if not exists borrower_user_id uuid references auth.users(id) on delete set null;

alter table public.artwork_loan_agreements
  add column if not exists lender_user_id uuid references auth.users(id) on delete set null;

comment on column public.artwork_loan_agreements.original_loan_id is 'Prior agreement when this row is a renewal';
comment on column public.artwork_loan_agreements.alert_sent_at is 'Set when 30-day expiry notification was sent';
comment on column public.artwork_loan_agreements.borrower_user_id is
  'Linked Provenance user when borrower email matches a registered account';
comment on column public.artwork_loan_agreements.lender_user_id is
  'Linked Provenance user when lender email matches a registered account';

create index if not exists artwork_loan_agreements_original_loan_id_idx
  on public.artwork_loan_agreements (original_loan_id)
  where original_loan_id is not null;

create index if not exists artwork_loan_agreements_borrower_user_id_idx
  on public.artwork_loan_agreements (borrower_user_id)
  where borrower_user_id is not null;

create index if not exists artwork_loan_agreements_lender_user_id_idx
  on public.artwork_loan_agreements (lender_user_id)
  where lender_user_id is not null;

drop policy if exists artwork_loan_agreements_borrower_select on public.artwork_loan_agreements;
create policy artwork_loan_agreements_borrower_select on public.artwork_loan_agreements
  for select to authenticated
  using (borrower_user_id = (select auth.uid()));

drop policy if exists artwork_loan_agreements_lender_select on public.artwork_loan_agreements;
create policy artwork_loan_agreements_lender_select on public.artwork_loan_agreements
  for select to authenticated
  using (lender_user_id = (select auth.uid()));

-- Loan status may be "expired" (cron: past end_date, was active).
do $$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    join pg_class t on c.conrelid = t.oid
    join pg_namespace n on t.relnamespace = n.oid
    where n.nspname = 'public'
      and t.relname = 'artwork_loan_agreements'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%status%'
  loop
    execute format('alter table public.artwork_loan_agreements drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.artwork_loan_agreements
  add constraint artwork_loan_agreements_status_check
  check (status in ('draft', 'sent', 'signed', 'active', 'closed', 'expired'));

-- ---------------------------------------------------------------------------
-- Consignments
-- ---------------------------------------------------------------------------
create table if not exists public.consignments (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  artwork_id uuid not null references public.artworks(id) on delete cascade,
  consignee_name text not null default '',
  consignee_email text,
  consignee_user_id uuid references auth.users(id) on delete set null,
  start_date date,
  end_date date,
  commission_rate_bps integer,
  reserve_price_cents bigint check (reserve_price_cents is null or reserve_price_cents >= 0),
  status text not null default 'draft'
    check (status in ('draft', 'active', 'expired', 'returned', 'sold')),
  terms_text text,
  notes text,
  document_storage_path text,
  sold_at timestamptz,
  sale_price_cents bigint check (sale_price_cents is null or sale_price_cents >= 0),
  alert_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.consignments
  add column if not exists consignee_user_id uuid references auth.users(id) on delete set null;

comment on table public.consignments is 'Consignment agreements for Operations toolbox';
comment on column public.consignments.commission_rate_bps is 'Commission in basis points (e.g. 5000 = 50%)';
comment on column public.consignments.alert_sent_at is 'Set when 30-day expiry notification was sent';
comment on column public.consignments.consignee_user_id is
  'Linked Provenance user when consignee email matches a registered account';

create index if not exists consignments_account_created_idx
  on public.consignments (account_id, created_at desc);
create index if not exists consignments_account_artwork_idx
  on public.consignments (account_id, artwork_id);
create index if not exists consignments_consignee_user_id_idx
  on public.consignments (consignee_user_id)
  where consignee_user_id is not null;

alter table public.consignments enable row level security;

drop policy if exists consignments_select_own on public.consignments;
create policy consignments_select_own on public.consignments
  for select to authenticated
  using (account_id = (select auth.uid()));

drop policy if exists consignments_insert_own on public.consignments;
create policy consignments_insert_own on public.consignments
  for insert to authenticated
  with check (account_id = (select auth.uid()));

drop policy if exists consignments_update_own on public.consignments;
create policy consignments_update_own on public.consignments
  for update to authenticated
  using (account_id = (select auth.uid()))
  with check (account_id = (select auth.uid()));

drop policy if exists consignments_delete_own on public.consignments;
create policy consignments_delete_own on public.consignments
  for delete to authenticated
  using (account_id = (select auth.uid()));

drop policy if exists consignments_consignee_select on public.consignments;
create policy consignments_consignee_select on public.consignments
  for select to authenticated
  using (consignee_user_id = (select auth.uid()));

grant select, insert, update, delete on public.consignments to authenticated;

drop trigger if exists update_consignments_updated_at on public.consignments;
create trigger update_consignments_updated_at
  before update on public.consignments
  for each row
  execute function public.update_updated_at_column();

-- ---------------------------------------------------------------------------
-- Condition reports
-- ---------------------------------------------------------------------------
create table if not exists public.condition_reports (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references public.accounts(id) on delete cascade,
  artwork_id uuid not null references public.artworks(id) on delete cascade,
  loan_agreement_id uuid references public.artwork_loan_agreements(id) on delete set null,
  consignment_id uuid references public.consignments(id) on delete set null,
  report_type text not null default 'initial'
    check (report_type in ('initial', 'return', 'periodic')),
  condition_grade text
    check (condition_grade is null or condition_grade in ('excellent', 'good', 'fair', 'poor')),
  description text,
  inspector_name text,
  inspection_date date,
  attachments_storage_paths text[] not null default '{}',
  created_at timestamptz not null default now()
);

comment on table public.condition_reports is 'Condition and conservation reports for Operations toolbox';

create index if not exists condition_reports_account_created_idx
  on public.condition_reports (account_id, created_at desc);
create index if not exists condition_reports_artwork_idx
  on public.condition_reports (artwork_id, created_at desc);

alter table public.condition_reports enable row level security;

drop policy if exists condition_reports_select_own on public.condition_reports;
create policy condition_reports_select_own on public.condition_reports
  for select to authenticated
  using (account_id = (select auth.uid()));

drop policy if exists condition_reports_insert_own on public.condition_reports;
create policy condition_reports_insert_own on public.condition_reports
  for insert to authenticated
  with check (account_id = (select auth.uid()));

drop policy if exists condition_reports_update_own on public.condition_reports;
create policy condition_reports_update_own on public.condition_reports
  for update to authenticated
  using (account_id = (select auth.uid()))
  with check (account_id = (select auth.uid()));

drop policy if exists condition_reports_delete_own on public.condition_reports;
create policy condition_reports_delete_own on public.condition_reports
  for delete to authenticated
  using (account_id = (select auth.uid()));

grant select, insert, update, delete on public.condition_reports to authenticated;

-- ---------------------------------------------------------------------------
-- Gallery / institution team access (as in 20261207200000)
-- ---------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array['consignments', 'condition_reports']
  loop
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
