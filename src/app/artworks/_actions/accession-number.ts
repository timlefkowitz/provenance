'use server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { asUntyped } from '~/lib/supabase-untyped';
import { canAttachGalleryProfile } from '~/app/exhibitions/_actions/gallery-posting-context';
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
): Promise<{ rows: AccessionHistoryRow[]; error: string | null }> {
  const { data: auth } = await getSupabaseServerClient().auth.getUser();
  const userId = auth.user?.id;
  if (!userId) return { rows: [], error: 'You must be signed in.' };
  if (galleryProfileId && !(await canAttachGalleryProfile(userId, galleryProfileId))) {
    return { rows: [], error: 'You are not a member of that profile.' };
  }

  let q = asUntyped(getSupabaseServerAdminClient())
    .from('artworks')
    .select('id, accession_number, artist_profile_id, artist_name')
    .not('accession_number', 'is', null)
    .is('voided_at', null);
  q = galleryProfileId
    ? q.eq('gallery_profile_id', galleryProfileId)
    : q.eq('account_id', userId).is('gallery_profile_id', null);
  const { data, error } = await q.limit(5000);
  if (error) return { rows: [], error: 'Could not load accession numbers.' };

  const rows = ((data ?? []) as Array<Record<string, string | null>>)
    .filter((r) => r.id !== excludeArtworkId)
    .map((r) => ({
      accessionNumber: r.accession_number ?? null,
      artistKey: accessionArtistKey(r.artist_profile_id, r.artist_name),
    }));
  return { rows, error: null };
}

export async function suggestAccessionNumberAction(input: {
  galleryProfileId: string | null;
  artistProfileId?: string | null;
  artistName?: string | null;
  year?: number | null;
  series?: number | null;
  /** Numbers already filled in elsewhere in the same form. */
  reserved?: string[];
}): Promise<{ suggestion: string | null; error: string | null }> {
  const { rows, error } = await loadAccessionHistory(input.galleryProfileId);
  if (error) return { suggestion: null, error };
  const year = input.year && input.year > 999 ? input.year : new Date().getFullYear();
  const suggestion = suggestAccessionNumber({
    year,
    artistKey: accessionArtistKey(input.artistProfileId, input.artistName),
    history: rows,
    series: input.series ?? null,
    reserved: input.reserved,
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
  const { rows, error } = await loadAccessionHistory(input.galleryProfileId, input.excludeArtworkId);
  if (error) return { status: validateAccessionNumber(value), error };
  const existing = rows.map((r) => r.accessionNumber).filter((n): n is string => !!n);
  return { status: validateAccessionNumber(value, existing), error: null };
}
