'use server';

import { revalidatePath } from 'next/cache';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { asUntyped } from '~/lib/supabase-untyped';
import { logger } from '~/lib/logger';
import { canAttachGalleryProfile } from '~/app/exhibitions/_actions/gallery-posting-context';
import { CERTIFICATE_TYPES } from '~/lib/user-roles';
import { getArtistSignatureForUser, signArtworkCertificate } from '~/lib/signatures';

type Result = { success: boolean; error?: string; needsSignature?: boolean };

type ArtworkRow = {
  id: string;
  account_id: string;
  artist_account_id: string | null;
  gallery_profile_id: string | null;
  certificate_type: string | null;
  signature_path: string | null;
  voided_at: string | null;
};

async function loadForUser(artworkId: string) {
  const { data: auth } = await getSupabaseServerClient().auth.getUser();
  const userId = auth.user?.id ?? null;
  if (!userId) return { userId: null, artwork: null };
  const { data } = await asUntyped(getSupabaseServerAdminClient())
    .from('artworks')
    .select('id, account_id, artist_account_id, gallery_profile_id, certificate_type, signature_path, voided_at')
    .eq('id', artworkId)
    .maybeSingle();
  return { userId, artwork: (data as ArtworkRow | null) ?? null };
}

/** The poster of a gallery/institution record, or a member of its team. */
async function canIssueShow(userId: string, a: ArtworkRow): Promise<boolean> {
  if (!a.gallery_profile_id) return a.account_id === userId;
  return a.account_id === userId || (await canAttachGalleryProfile(userId, a.gallery_profile_id));
}

/** Only the artist themself issues a Certificate of Authenticity. */
function canIssueCoa(userId: string, a: ArtworkRow): boolean {
  if (a.gallery_profile_id) return a.artist_account_id === userId;
  return a.artist_account_id === userId || (a.account_id === userId && !a.artist_account_id);
}

/**
 * Turns a provenance record into a Certificate of Show (gallery/institution) or
 * a Certificate of Authenticity (the artist, which needs a saved signature).
 * The certificate number, QR code and provenance chain stay the same.
 */
export async function issueCertificate(
  artworkId: string,
  type: 'show' | 'authenticity',
): Promise<Result> {
  const { userId, artwork } = await loadForUser(artworkId);
  if (!userId) return { success: false, error: 'You must be signed in.' };
  if (!artwork) return { success: false, error: 'Record not found.' };
  if (artwork.voided_at) return { success: false, error: 'This record has been voided.' };
  if (artwork.certificate_type !== CERTIFICATE_TYPES.RECORD) {
    return { success: false, error: 'A certificate has already been issued for this work.' };
  }

  if (type === 'show' ? !(await canIssueShow(userId, artwork)) : !canIssueCoa(userId, artwork)) {
    return {
      success: false,
      error:
        type === 'show'
          ? 'Only the gallery or institution that made this record can issue a Certificate of Show.'
          : 'Only the artist can issue a Certificate of Authenticity.',
    };
  }

  if (type === 'authenticity') {
    const sig = await getArtistSignatureForUser(userId);
    if (!sig.signaturePath) {
      return { success: false, needsSignature: true, error: 'Add your signature first.' };
    }
  }

  const admin = asUntyped(getSupabaseServerAdminClient());
  const { error } = await admin
    .from('artworks')
    .update({
      certificate_type: type,
      certificate_issued_at: new Date().toISOString(),
      updated_by: userId,
    })
    .eq('id', artworkId)
    .eq('certificate_type', CERTIFICATE_TYPES.RECORD);
  if (error) {
    logger.error('issue_certificate_failed', { artworkId, type, error });
    return { success: false, error: 'Could not issue the certificate. Please try again.' };
  }

  if (type === 'authenticity') {
    const signed = await signArtworkCertificate(artworkId, userId, null);
    if (!signed) logger.warn('issue_certificate_unsigned', { artworkId });
  }

  console.log('[Certificates] issued certificate from provenance record', { artworkId, type, userId });
  revalidatePath(`/artworks/${artworkId}/certificate`);
  revalidatePath('/artworks/my');
  return { success: true };
}

/** Adds the artist's saved signature to an existing, unsigned Certificate of Authenticity. */
export async function signCertificate(artworkId: string): Promise<Result> {
  const { userId, artwork } = await loadForUser(artworkId);
  if (!userId) return { success: false, error: 'You must be signed in.' };
  if (!artwork) return { success: false, error: 'Certificate not found.' };
  if (artwork.certificate_type !== CERTIFICATE_TYPES.AUTHENTICITY) {
    return { success: false, error: 'Only a Certificate of Authenticity is signed.' };
  }
  if (!canIssueCoa(userId, artwork)) {
    return { success: false, error: 'Only the artist can sign this certificate.' };
  }
  if (artwork.signature_path) return { success: false, error: 'This certificate is already signed.' };

  const signed = await signArtworkCertificate(artworkId, userId, null);
  if (!signed) return { success: false, needsSignature: true, error: 'Add your signature first.' };

  revalidatePath(`/artworks/${artworkId}/certificate`);
  return { success: true };
}
