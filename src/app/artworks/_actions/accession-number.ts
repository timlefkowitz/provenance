'use server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { asUntyped } from '~/lib/supabase-untyped';
import { canAttachGalleryProfile } from '~/app/exhibitions/_actions/gallery-posting-context';
import {
  accessionFormatOf,
  accessionYear,
  DEFAULT_ACCESSION_SETTINGS,
  readAccessionSettings,
  type AccessionSettings,
} from '~/lib/accession-settings';
import {
  accessionArtistKey,
  normalizeAccessionNumber,
  suggestAccessionNumber,
  validateAccessionNumber,
  type AccessionHistoryRow,
  type AccessionValidation,
} from '~/lib/accession-number';

/**
 * Loads an institution's existing accession numbers. Scoped to the gallery or
 * institution profile when one is given (the caller must belong to it), else to
 * the caller's own account.
 */
async function loadAccessionHistory(
  galleryProfileId: string | null,
  excludeArtworkId?: string | null,
): Promise<{ rows: AccessionHistoryRow[]; settings: AccessionSettings; error: string | null }> {
  const settings = DEFAULT_ACCESSION_SETTINGS;
  const { data: auth } = await getSupabaseServerClient().auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return { rows: [], settings, error: 'You must be signed in.' };
  if (galleryProfileId && !(await canAttachGalleryProfile(userId, galleryProfileId))) {
    return { rows: [], settings, error: 'You are not a member of that profile.' };
  }

  let q = asUntyped(getSupabaseServerAdminClient())
    .from('artworks')
    .select('id, accession_number, artist_profile_id, artist_name')
    .not('accession_number', 'is', null)
    .is('voided_at', null);
  q = galleryProfileId
    ? q.eq('gallery_profile_id', galleryProfileId)
    : q.eq('account_id', userId).is('gallery_profile_id', null);
  const [{ data, error }, profileSettings] = await Promise.all([
    q.limit(5000),
    loadSettings(galleryProfileId),
  ]);
  if (error) return { rows: [], settings: profileSettings, error: 'Could not load accession numbers.' };

  const rows = ((data ?? []) as Array<Record<string, string | null>>)
    .filter((r) => r.id !== excludeArtworkId)
    .map((r) => ({
      accessionNumber: r.accession_number ?? null,
      artistKey: accessionArtistKey(r.artist_profile_id, r.artist_name),
    }));
  return { rows, settings: profileSettings, error: null };
}

async function loadSettings(galleryProfileId: string | null): Promise<AccessionSettings> {
  if (!galleryProfileId) return DEFAULT_ACCESSION_SETTINGS;
  const { data } = await asUntyped(getSupabaseServerAdminClient())
    .from('user_profiles')
    .select('*')
    .eq('id', galleryProfileId)
    .maybeSingle();
  return readAccessionSettings((data as { accession_settings?: unknown } | null)?.accession_settings);
}

/**
 * The numbering settings for the profile a work is filed under, for forms that
 * pre-fill defaults and check the format as people type.
 */
export async function getAccessionSettingsAction(
  galleryProfileId: string | null,
): Promise<AccessionSettings> {
  const { data: auth } = await getSupabaseServerClient().auth.getUser();
  const userId = auth.user?.id;
  if (!userId || !galleryProfileId) return DEFAULT_ACCESSION_SETTINGS;
  if (!(await canAttachGalleryProfile(userId, galleryProfileId))) return DEFAULT_ACCESSION_SETTINGS;
  return loadSettings(galleryProfileId);
}

export async function suggestAccessionNumberAction(input: {
  galleryProfileId: string | null;
  artistProfileId?: string | null;
  artistName?: string | null;
  /** Year the work was made; leads the number when the institution numbers by year made. */
  year?: number | null;
  series?: number | null;
  /** Numbers already filled in elsewhere in the same form. */
  reserved?: string[];
  /** The year typed into the number's year field; overrides the institution's year rule. */
  accessionYear?: number | null;
  /** The artist number typed into the form, when the person chose one. */
  artistNumber?: number | null;
}): Promise<{ suggestion: string | null; error: string | null }> {
  const { rows, settings, error } = await loadAccessionHistory(input.galleryProfileId);
  if (error) return { suggestion: null, error };
  if (settings.scheme === 'none') {
    return { suggestion: null, error: 'Your institution uses its own numbers, so there is nothing to suggest.' };
  }
  const year =
    input.accessionYear && input.accessionYear > 999 ? input.accessionYear : accessionYear(settings, input.year);
  const suggestion = suggestAccessionNumber({
    year,
    artistKey: accessionArtistKey(input.artistProfileId, input.artistName),
    history: rows,
    series: input.series ?? null,
    reserved: input.reserved,
    continueAfter: settings.continueAfter || null,
    format: accessionFormatOf(settings),
    artistNumber: input.artistNumber ?? null,
  });
  console.log('[Accession] suggested', { galleryProfileId: input.galleryProfileId, year, suggestion });
  return { suggestion, error: null };
}

export async function checkAccessionNumberAction(input: {
  galleryProfileId: string | null;
  accessionNumber: string;
  excludeArtworkId?: string | null;
}): Promise<{ status: AccessionValidation; error: string | null }> {
  const value = normalizeAccessionNumber(input.accessionNumber);
  if (!value) return { status: 'empty', error: null };
  const { rows, settings, error } = await loadAccessionHistory(input.galleryProfileId, input.excludeArtworkId);
  const format = accessionFormatOf(settings);
  if (error) return { status: validateAccessionNumber(value, [], format), error };
  const existing = rows.map((r) => r.accessionNumber).filter((n): n is string => !!n);
  const status = validateAccessionNumber(value, existing, format);
  // An institution that uses its own numbers is never warned about the format.
  return { status: settings.scheme === 'none' && status === 'nonstandard' ? 'ok' : status, error: null };
}
