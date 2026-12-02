'use server';

import { asUntyped } from '~/lib/supabase-untyped';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { revalidatePath } from 'next/cache';
import { getUserRole, isTeamProfileRole, USER_ROLES } from '~/lib/user-roles';
import { createNotification } from '~/lib/notifications';
import { canManageGallery } from '~/app/profiles/_actions/gallery-members';
import { logger } from '~/lib/logger';

export type VerifyCertificateResult = { success: true } | { success: false; error: string };

/**
 * Collector or gallery verifies a certificate after artist has claimed it.
 * Returns a result object so the client always receives a serializable response (avoids "Failed to fetch").
 */
export async function verifyCertificate(artworkId: string): Promise<VerifyCertificateResult> {
  try {
    const client = asUntyped(getSupabaseServerClient());
    const { data: { user } } = await client.auth.getUser();

    if (!user) {
      return { success: false, error: 'Unauthorized' };
    }

    // Check if user is a collector or gallery
    const { data: account } = await client
      .from('accounts')
      .select('id, name, public_data')
      .eq('id', user.id)
      .single();

    if (!account) {
      return { success: false, error: 'Account not found' };
    }

    const userRole = getUserRole(account.public_data as Record<string, unknown>);
    if (userRole !== USER_ROLES.COLLECTOR && !isTeamProfileRole(userRole)) {
      return { success: false, error: 'Only collectors, galleries, and institutions can verify certificates' };
    }

    // Get artwork
    const { data: artwork, error: artworkError } = await asUntyped(client)
      .from('artworks' as any)
      .select('id, account_id, title, certificate_number, certificate_status, artist_account_id, gallery_profile_id, certificate_type')
      .eq('id', artworkId)
      .single();

    if (artworkError || !artwork) {
      return { success: false, error: 'Artwork not found' };
    }

    // Check if user owns this artwork or is a gallery team member (for Certificates of Show)
    const isOwner = artwork.account_id === user.id;
    const isGalleryTeamMember = artwork.gallery_profile_id && (artwork.certificate_type === 'show' || artwork.certificate_type === 'record') && await canManageGallery(user.id, artwork.gallery_profile_id);
    if (!isOwner && !isGalleryTeamMember) {
      return { success: false, error: 'You can only verify certificates for your own artworks' };
    }

    // Check if certificate is in pending_verification status
    if (artwork.certificate_status !== 'pending_verification') {
      return { success: false, error: 'Certificate is not ready for verification' };
    }

    // Update artwork with verification; once artist claimed and owner approved, a Certificate of Show
    // becomes a Certificate of Authenticity. A provenance record stays a record: no certificate was issued.
    const { error: updateError } = await asUntyped(client)
      .from('artworks' as any)
      .update({
        verified_by_owner_at: new Date().toISOString(),
        certificate_status: 'verified',
        ...(artwork.certificate_type === 'record' ? {} : { certificate_type: 'authenticity' }),
      })
      .eq('id', artworkId);

    if (updateError) {
      return { success: false, error: `Failed to verify certificate: ${updateError.message}` };
    }

    // Create notification for the artist
    if (artwork.artist_account_id) {
      try {
        const artworkTitle = artwork.title || 'Untitled Artwork';
        const ownerName = account.name || 'The owner';
        await createNotification({
          userId: artwork.artist_account_id,
          type: 'certificate_verified',
          title: `Certificate Verified: ${artworkTitle}`,
          message: `${ownerName} has verified the certificate for "${artworkTitle}".`,
          artworkId: artwork.id,
          relatedUserId: user.id,
          metadata: {
            certificateNumber: artwork.certificate_number,
          },
        });
      } catch (notifError) {
        logger.error('verify_certificate_notification_failed', {
          artworkId,
          artistAccountId: artwork.artist_account_id,
          ownerId: user.id,
          error: notifError,
        });
        // Don't fail the verification if notification fails
      }
    }

    revalidatePath(`/artworks/${artworkId}`);

    return { success: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Failed to verify certificate';
    logger.error('verify_certificate_failed', {
      artworkId,
      error: err,
      message,
    });
    return { success: false, error: message };
  }
}
