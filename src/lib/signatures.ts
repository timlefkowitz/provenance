import 'server-only';

import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { asUntyped } from '~/lib/supabase-untyped';
import { logger } from '~/lib/logger';

/** Public bucket holding artists' saved signatures and per-COA snapshots. */
export const SIGNATURES_BUCKET = 'signatures';

export const MAX_SIGNATURE_BYTES = 2 * 1024 * 1024;

/** Public URL for a stored signature path, or null. */
export function signaturePublicUrl(path: string | null | undefined): string | null {
  if (!path) return null;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!base) return null;
  return `${base.replace(/\/$/, '')}/storage/v1/object/public/${SIGNATURES_BUCKET}/${path}`;
}

/**
 * Copies a saved profile signature to a path owned by one artwork, so changing
 * the saved signature later never alters a COA that was already issued.
 * Returns the new path, or null when there is nothing to copy or the copy fails.
 */
export async function snapshotSignatureForArtwork(
  artworkId: string,
  profileSignaturePath: string | null | undefined,
): Promise<string | null> {
  if (!profileSignaturePath) return null;
  const ext = profileSignaturePath.endsWith('.jpg') ? 'jpg' : 'png';
  const dest = `artworks/${artworkId}-${Date.now()}.${ext}`;
  const { error } = await getSupabaseServerAdminClient()
    .storage.from(SIGNATURES_BUCKET)
    .copy(profileSignaturePath, dest);
  if (error) {
    logger.error('signature_snapshot_failed', { artworkId, profileSignaturePath, error });
    return null;
  }
  return dest;
}

/** The artist profile's saved signature and display name for a user, if any. */
export async function getArtistSignatureForUser(userId: string): Promise<{
  profileId: string | null;
  signaturePath: string | null;
  name: string | null;
}> {
  const { data } = await asUntyped(getSupabaseServerAdminClient())
    .from('user_profiles')
    .select('id, name, signature_path')
    .eq('user_id', userId)
    .eq('role', 'artist')
    .eq('is_active', true)
    .maybeSingle();
  return {
    profileId: (data?.id as string) ?? null,
    signaturePath: (data?.signature_path as string) ?? null,
    name: (data?.name as string) ?? null,
  };
}

/**
 * Stamps a COA with a signature snapshot, the signer's name and the date.
 * Returns false when the user has no saved signature.
 */
export async function signArtworkCertificate(
  artworkId: string,
  userId: string,
  fallbackName: string | null,
): Promise<boolean> {
  const sig = await getArtistSignatureForUser(userId);
  if (!sig.signaturePath) return false;
  const path = await snapshotSignatureForArtwork(artworkId, sig.signaturePath);
  if (!path) return false;
  const { error } = await asUntyped(getSupabaseServerAdminClient())
    .from('artworks')
    .update({
      signature_path: path,
      signed_by_name: sig.name || fallbackName,
      signed_at: new Date().toISOString(),
    })
    .eq('id', artworkId);
  if (error) {
    logger.error('signature_stamp_failed', { artworkId, error });
    return false;
  }
  return true;
}
