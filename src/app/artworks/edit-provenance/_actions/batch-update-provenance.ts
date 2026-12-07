'use server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { revalidatePath } from 'next/cache';
import { updateProvenance } from '../../[id]/edit/_actions/update-provenance';
import { canEditGalleryArtworks } from '~/app/profiles/_actions/gallery-members';
import { logger } from '~/lib/logger';

import { asUntyped } from '~/lib/supabase-untyped';
export async function batchUpdateProvenance(
  artworkIds: string[],
  provenance: {
    title?: string;
    artist_name?: string;
    description?: string;
    creationDate?: string;
    medium?: string;
    dimensions?: string;
    imageDimensions?: string;
    imageDimensionsLabel?: string;
    classification?: string;
    creditLine?: string;
    accessionNumber?: string;
    acquisitionMethod?: string;
    acquisitionDate?: string;
    acquisitionSource?: string;
    acquisitionSourceIsPublic?: boolean;
    formerOwners?: string;
    auctionHistory?: string;
    exhibitionHistory?: string;
    historicContext?: string;
    celebrityNotes?: string;
    isPublic?: boolean;
    value?: string;
    valueIsPublic?: boolean;
    edition?: string;
    productionLocation?: string;
    ownedBy?: string;
    ownedByIsPublic?: boolean;
    soldBy?: string;
    soldByIsPublic?: boolean;
    exhibitionId?: string | null;
    /** The link the editor showed before the change; replaced by exhibitionId. */
    previousExhibitionId?: string | null;
    isSold?: boolean;
    displayOrder?: number | null;
  }
): Promise<{ success: boolean; error?: string; updatedCount?: number; sentToArtistCount?: number }> {
  try {
    console.log('[BatchUpdateProvenance] started', { count: artworkIds.length });
    const client = asUntyped(getSupabaseServerClient());
    const { data: { user } } = await client.auth.getUser();

    if (!user) {
      return { success: false, error: 'You must be signed in to update provenance' };
    }

    if (artworkIds.length === 0) {
      return { success: false, error: 'No artworks selected' };
    }

    // Verify user owns or can edit all artworks (owner or gallery team member)
    const { data: artworks, error: fetchError } = await client
      .from('artworks')
      .select('id, account_id, gallery_profile_id')
      .in('id', artworkIds);

    if (fetchError || !artworks) {
      return { success: false, error: 'Error fetching artworks' };
    }

    for (const a of artworks) {
      const canEdit = await canEditGalleryArtworks(user.id, {
        account_id: a.account_id,
        gallery_profile_id: a.gallery_profile_id ?? undefined,
      });
      if (!canEdit) {
        return { success: false, error: 'You do not have permission to edit some of these artworks' };
      }
    }

    // Update each artwork
    let successCount = 0;
    // Certificates of Show whose changes were offered to the artist's CoA.
    let sentToArtistCount = 0;
    const errors: string[] = [];

    for (const artworkId of artworkIds) {
      try {
        const result = await updateProvenance(artworkId, provenance, {
          skipOwnershipCheck: true, // We already verified ownership above
          skipNotification: true, // Don't send notifications for batch updates
        });

        if (result.error) {
          errors.push(`Artwork ${artworkId}: ${result.error}`);
        } else {
          successCount++;
          if (result.sentToArtist) sentToArtistCount++;
        }
      } catch (error) {
        errors.push(`Artwork ${artworkId}: ${error instanceof Error ? error.message : 'Unknown error'}`);
      }
    }

    // Revalidate relevant paths
    revalidatePath('/artworks/my');
    revalidatePath('/artworks');
    revalidatePath('/profile');

    if (errors.length > 0 && successCount === 0) {
      return { success: false, error: `Failed to update artworks: ${errors.join(', ')}` };
    }

    if (errors.length > 0) {
      return { 
        success: true, 
        updatedCount: successCount,
        sentToArtistCount,
        error: `Updated ${successCount} artworks, but some failed: ${errors.join(', ')}` 
      };
    }

    console.log('[BatchUpdateProvenance] completed', { updatedCount: successCount });
    return { success: true, updatedCount: successCount, sentToArtistCount };
  } catch (error) {
    console.error('[BatchUpdateProvenance] failed', error);
    logger.error('batch_update_provenance_failed', {
      artworkIds,
      error,
    });
    return { success: false, error: 'An unexpected error occurred' };
  }
}
