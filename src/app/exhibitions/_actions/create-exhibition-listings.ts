'use server';

/* eslint-disable @typescript-eslint/no-explicit-any -- artworks/exhibitions RLS queries use loosely typed Supabase rows */

import { asUntyped } from '~/lib/supabase-untyped';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { revalidatePath } from 'next/cache';
import { artworkImageUploader } from '~/lib/artwork-storage';
import { CERTIFICATE_TYPES } from '~/lib/user-roles';
import { ensureArtistProfileForCertificate } from '~/app/artworks/_actions/ensure-artist-profile-for-certificate';
import {
  canAttachGalleryProfile,
  getExhibitionPosterContext,
} from './gallery-posting-context';
import { isEligibleForShowCertificate } from '../_helpers/gallery-posting-helpers';
import { captureCrmContacts } from '~/lib/crm/capture-contact';
import { scheduleExhibitionArtworkFingerprints } from '~/lib/image-fingerprint/schedule';
import { normalizeDimensionsInput } from '~/lib/dimensions';
import { canManageExhibition } from '~/app/profiles/_actions/gallery-members';

/** Client sends `items` JSON; optional `image_<key>` files in the same FormData. */
export type QuickExhibitionListingInput = {
  key: string;
  title: string;
  artistName?: string;
  price?: string;
  dimensions?: string;
};

/**
 * Creates draft artwork rows for the exhibition host and links them to the exhibition.
 * Sets Certificate of Show fields (certificate_type, gallery_profile_id) when the poster is eligible.
 */
export async function createQuickExhibitionListings(
  formData: FormData,
): Promise<
  | { success: true; created: number; photoFailedTitles: string[] }
  | { success: false; error: string }
> {
  const exhibitionId = (formData.get('exhibitionId') as string)?.trim();
  const itemsRaw = formData.get('items') as string | null;

  console.log('[Exhibitions] createQuickExhibitionListings started', {
    exhibitionId,
    hasItems: Boolean(itemsRaw),
  });

  if (!exhibitionId) {
    return { success: false, error: 'Missing exhibition.' };
  }

  let items: QuickExhibitionListingInput[] = [];
  try {
    items = itemsRaw ? (JSON.parse(itemsRaw) as QuickExhibitionListingInput[]) : [];
    if (!Array.isArray(items)) {
      return { success: false, error: 'Invalid listing payload.' };
    }
  } catch {
    return { success: false, error: 'Invalid listing data.' };
  }

  const client = asUntyped(getSupabaseServerClient());
  const { data: { user } } = await client.auth.getUser();

  if (!user) {
    console.error('[Exhibitions] createQuickExhibitionListings: not authenticated');
    return { success: false, error: 'You must be signed in.' };
  }

  const { data: exhibition, error: exErr } = await asUntyped(client)
    .from('exhibitions')
    .select('gallery_id, gallery_profile_id')
    .eq('id', exhibitionId)
    .maybeSingle();

  if (exErr || !exhibition || !(await canManageExhibition(user.id, exhibition.gallery_id))) {
    console.error('[Exhibitions] createQuickExhibitionListings: exhibition access denied', exErr);
    return { success: false, error: 'Exhibition not found or access denied.' };
  }

  // Works added to a show belong to the gallery that hosts it, whichever team
  // member types them in (created_by still records who did).
  const ownerAccountId = exhibition.gallery_id as string;
  const postingForGallery = ownerAccountId !== user.id;

  const cleaned = items
    .map((i) => ({
      key: (i.key ?? '').trim(),
      title: (i.title ?? '').trim(),
      artistName: (i.artistName ?? '').trim(),
      price: (i.price ?? '').trim() || null,
      dimensions: normalizeDimensionsInput(i.dimensions).slice(0, 100) || null,
    }))
    .filter((i) => i.title.length > 0);

  if (cleaned.length === 0) {
    return { success: false, error: 'Add at least one artwork with a title.' };
  }

  const { data: accountRow } = postingForGallery
    ? { data: { id: ownerAccountId } }
    : await client.from('accounts').select('id').eq('id', user.id).maybeSingle();
  if (!accountRow) {
    const { error: acErr } = await client.from('accounts').insert({
      id: user.id,
      name: 'User',
      email: null,
    });
    if (acErr) {
      console.error('[Exhibitions] createQuickExhibitionListings: could not ensure account', acErr);
      return { success: false, error: 'Account setup required. Complete your profile first.' };
    }
  }

  const posterContext = await getExhibitionPosterContext(ownerAccountId);
  // Credit the profile that hosts the show; fall back to the poster's active profile.
  const preferredProfileId =
    (exhibition.gallery_profile_id as string | null) || posterContext.galleryProfileId;
  let galleryProfileId: string | null = null;
  if (preferredProfileId && (await canAttachGalleryProfile(user.id, preferredProfileId))) {
    galleryProfileId = preferredProfileId;
  }

  const certificateType = isEligibleForShowCertificate(posterContext)
    ? CERTIFICATE_TYPES.SHOW
    : posterContext.certificateType;

  const adminClient = getSupabaseServerAdminClient();
  let created = 0;
  // Works saved without their photo because the upload failed; the text is
  // kept and the photo can be added later from the work's tile.
  const photoFailedTitles: string[] = [];

  for (const row of cleaned) {
    const metadata: Record<string, unknown> = {};

    let imageUrl: string | null = null;
    const fileKey = row.key ? `image_${row.key}` : null;
    const imageFile = fileKey ? (formData.get(fileKey) as File | null) : null;
    if (imageFile && typeof imageFile === 'object' && imageFile.size > 0) {
      try {
        imageUrl = await artworkImageUploader.upload(client, adminClient, imageFile, user.id);
      } catch (uploadErr) {
        console.error('[Exhibitions] createQuickExhibitionListings: image upload failed, saving without photo', uploadErr);
        photoFailedTitles.push(row.title);
      }
    }

    let artistAccountId: string | null = null;
    let artistProfileId: string | null = null;
    if (row.artistName && posterContext.userRole) {
      const ensured = await ensureArtistProfileForCertificate({
        artistName: row.artistName,
        posterAccountId: ownerAccountId,
        medium: '',
        posterRole: posterContext.userRole,
      });
      artistAccountId = ensured.artistAccountId;
      artistProfileId = ensured.artistProfileId;
    }

    const insertPayload: Record<string, unknown> = {
      account_id: ownerAccountId,
      title: row.title,
      dimensions: row.dimensions,
      description: null,
      status: 'draft',
      image_url: imageUrl,
      artist_name: row.artistName || null,
      artist_account_id: artistAccountId,
      artist_profile_id: artistProfileId,
      certificate_type: certificateType,
      metadata: Object.keys(metadata).length ? metadata : {},
      // The checklist price is the work's value everywhere in the app; it was
      // listed publicly in the show, so it stays public.
      ...(row.price ? { value: row.price, value_is_public: true } : {}),
      created_by: user.id,
      updated_by: user.id,
    };

    if (galleryProfileId) {
      insertPayload.gallery_profile_id = galleryProfileId;
    }

    // Team members insert on the gallery's behalf (authorised above), which
    // the artworks insert policy doesn't model when no gallery profile is set.
    const { data: inserted, error: insErr } = await asUntyped(postingForGallery ? adminClient : client)
      .from('artworks')
      .insert(insertPayload)
      .select('id')
      .single();

    if (insErr || !inserted?.id) {
      console.error('[Exhibitions] createQuickExhibitionListings: artwork insert failed', insErr);
      continue;
    }

    const { error: linkErr } = await client.from('exhibition_artworks').insert({
      exhibition_id: exhibitionId,
      artwork_id: inserted.id,
    });

    if (linkErr) {
      if (linkErr.code !== '23505') {
        console.error('[Exhibitions] createQuickExhibitionListings: link failed', linkErr);
      }
      continue;
    }

    created += 1;
  }

  if (created === 0) {
    return { success: false, error: 'Could not save listings. Try again.' };
  }

  console.log('[Exhibitions] createQuickExhibitionListings success', {
    created,
    photoFailed: photoFailedTitles.length,
  });
  revalidatePath('/exhibitions');
  revalidatePath(`/exhibitions/${exhibitionId}`);
  scheduleExhibitionArtworkFingerprints(exhibitionId);

  await captureCrmContacts(
    user.id,
    cleaned
      .filter((row) => row.artistName)
      .map((row) => ({
        name: row.artistName,
        source: 'exhibition',
        notes: `Exhibition listing — ${row.title}`,
      })),
  );

  return { success: true, created, photoFailedTitles };
}
