'use server';

import { asUntyped } from '~/lib/supabase-untyped';
import { ensureArtistProfileForCertificate } from '~/app/artworks/_actions/ensure-artist-profile-for-certificate';
import { SupabaseClient } from '@supabase/supabase-js';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { revalidatePath } from 'next/cache';
import { scheduleArtistFollowerNotifications } from '~/lib/collectors/notify-artist-followers';
import { sendCertificationEmail } from '~/lib/email';
import {
  getUserRole,
  USER_ROLES,
  getNewArtworkCertificateType,
  getInitialCertificateStatus,
  posterRequiresArtistClaim,
} from '~/lib/user-roles';
import { artworkImageUploader } from '~/lib/artwork-storage';
import { getInstitutionLockError } from '~/lib/institution-account-guard';
import { scheduleArtworkFingerprints } from '~/lib/image-fingerprint/schedule';
import { logger } from '~/lib/logger';
import { trackUserStreakActivity } from '~/lib/streak-service';
import { containsObjectionableText, OBJECTIONABLE_TEXT_MESSAGE } from '~/lib/moderation/text-filter';

export async function createArtwork(formData: FormData, userId: string) {
  try {
    const client = asUntyped(getSupabaseServerClient());
    
    // Get form data
    const imageFile = formData.get('image') as File;
    const title = formData.get('title') as string;
    const description = formData.get('description') as string || '';
    const artistName = formData.get('artistName') as string || '';
    const medium = formData.get('medium') as string || '';
    const creationDate = formData.get('creationDate') as string || '';

    if (!imageFile || !title) {
      return { error: 'Title and image are required' };
    }
    if (containsObjectionableText(title, description, artistName, medium)) {
      return { error: OBJECTIONABLE_TEXT_MESSAGE };
    }

    // Ensure account exists and get role for certificate type (Gallery → Show, Collector → Collection, Artist → Authenticity)
    const { data: account, error: accountError } = await client
      .from('accounts')
      .select('id, public_data')
      .eq('id', userId)
      .single();

    if (accountError || !account) {
      // Account doesn't exist, try to create it
      const { data: newAccount, error: createAccountError } = await client
        .from('accounts')
        .insert({
          id: userId,
          name: 'User',
          email: null,
        })
        .select('id')
        .single();

      if (createAccountError || !newAccount) {
        logger.error('create_artwork_account_create_failed', {
          userId,
          error: createAccountError,
        });
        return { error: 'Account not found. Please complete your profile setup first.' };
      }
    }

    let imageUrl: string;
    try {
      const adminClient = getSupabaseServerAdminClient();
      imageUrl = await artworkImageUploader.upload(client, adminClient, imageFile, userId);
    } catch (uploadError: any) {
      logger.error('create_artwork_image_upload_failed', {
        userId,
        fileName: imageFile?.name,
        error: uploadError,
      });
      return { error: uploadError?.message || 'Failed to upload image. Please check that the storage bucket exists.' };
    }

    // Generate certificate number
    const certificateNumber = await generateCertificateNumber(client);

    // Certificate type by poster: gallery/institution → show, collector → ownership, artist → authenticity
    const userRole = getUserRole(account?.public_data as Record<string, unknown>);
    const lockError = await getInstitutionLockError(userId, userRole);
    if (lockError) {
      return { error: lockError };
    }
    const certificateType = getNewArtworkCertificateType(userRole, formData.get('withCertificate') === 'true');
    const looksUpArtistAccount =
      userRole === USER_ROLES.COLLECTOR || posterRequiresArtistClaim(userRole);
    const certificateStatus = getInitialCertificateStatus(userRole);
    if (userRole === USER_ROLES.COLLECTOR) {
      console.log('[Certificates] createArtwork issuing verified COO for collector', {
        userId,
        title,
      });
    }
    let artistAccountId: string | null = null;
    let artistProfileId: string | null = null;
    if (looksUpArtistAccount && artistName && userRole) {
      const ensured = await ensureArtistProfileForCertificate({
        artistName,
        posterAccountId: userId,
        medium,
        posterRole: userRole,
      });
      artistAccountId = ensured.artistAccountId;
      artistProfileId = ensured.artistProfileId;
    }

    // Create artwork record
    const insertPayload: Record<string, unknown> = {
      account_id: userId,
      title,
      description,
      artist_name: artistName,
      medium,
      creation_date: creationDate || null,
      image_url: imageUrl,
      certificate_number: certificateNumber,
      status: 'verified',
      certificate_type: certificateType,
      certificate_status: certificateStatus,
      created_by: userId,
      updated_by: userId,
    };
    if (artistAccountId) insertPayload.artist_account_id = artistAccountId;
    if (artistProfileId) insertPayload.artist_profile_id = artistProfileId;

    const { data: artwork, error } = await asUntyped(client)
      .from('artworks')
      .insert(insertPayload)
      .select('id')
      .single();

    if (error) {
      logger.error('create_artwork_insert_failed', {
        userId,
        title,
        error,
      });
      return { error: error.message || 'Failed to create artwork' };
    }

    revalidatePath('/artworks');
    revalidatePath(`/artworks/${artwork.id}`);
    scheduleArtistFollowerNotifications({ artworkIds: [artwork.id], posterUserId: userId, posterRole: userRole });
    scheduleArtworkFingerprints([artwork.id]);
    try {
      console.log('[Streak] Tracking artwork upload activity for streak');
      await trackUserStreakActivity(client, {
        userId,
        activityType: 'artwork_uploaded',
      });
    } catch (streakError) {
      console.error('[Streak] Failed to track upload streak activity', streakError);
      logger.error('create_artwork_streak_track_failed', {
        userId,
        artworkId: artwork.id,
        error: streakError,
      });
    }

    // Send certification email (non-blocking)
    try {
      // Get user email and name for the email
      const { data: account } = await client
        .from('accounts')
        .select('email, name')
        .eq('id', userId)
        .single();

      if (account?.email) {
        const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
        const artworkUrl = `${siteUrl}/artworks/${artwork.id}`;
        const userName = account.name || account.email.split('@')[0] || 'there';

        // Send email asynchronously (don't wait for it)
        sendCertificationEmail(
          account.email,
          userName,
          title,
          certificateNumber,
          artworkUrl,
        ).catch((emailError) => {
          logger.error('create_artwork_cert_email_failed', {
            userId,
            artworkId: artwork.id,
            email: account.email,
            error: emailError,
          });
          // Don't fail the artwork creation if email fails
        });
      }
    } catch (emailError) {
      logger.error('create_artwork_cert_email_block_failed', {
        userId,
        artworkId: artwork.id,
        error: emailError,
      });
      // Don't fail the artwork creation if email fails
    }

    return { artworkId: artwork.id };
  } catch (error) {
    logger.error('create_artwork_fatal', {
      userId,
      error,
    });
    return { error: 'An unexpected error occurred' };
  }
}

async function generateCertificateNumber(
  client: SupabaseClient,
): Promise<string> {
  // Try to use the database function, fallback to client-side generation
  try {
    const { data, error } = await client.rpc('generate_certificate_number');
    if (!error && data) {
      return data;
    }
  } catch (error) {
    logger.error('generate_certificate_number_failed', {
      error,
    });
  }

  // Fallback: generate client-side
  let certificateNumber: string;
  let exists = true;
  let attempts = 0;

  while (exists && attempts < 10) {
    certificateNumber = `PROV-${Math.random().toString(36).substring(2, 10).toUpperCase()}`;
    const { data } = await client
      .from('artworks')
      .select('id')
      .eq('certificate_number', certificateNumber)
      .single();
    
    exists = !!data;
    attempts++;
  }

  if (exists) {
    throw new Error('Failed to generate unique certificate number');
  }

  return certificateNumber!;
}
