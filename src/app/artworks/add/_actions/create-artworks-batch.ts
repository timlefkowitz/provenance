'use server';

import { asUntyped } from '~/lib/supabase-untyped';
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
  isValidRole,
  type UserRole,
  CERTIFICATE_TYPES,
} from '~/lib/user-roles';
import { createNotification } from '~/lib/notifications';
import { artworkImageUploader } from '~/lib/artwork-storage';
import { scheduleArtworkFingerprints } from '~/lib/image-fingerprint/schedule';
import { logger } from '~/lib/logger';
import { trackUserStreakActivity } from '~/lib/streak-service';
import { ensureArtistProfileForCertificate } from '~/app/artworks/_actions/ensure-artist-profile-for-certificate';
import { getInstitutionLockError } from '~/lib/institution-account-guard';
import { isManagedArtistOf, isManagedCollectionOf } from '~/lib/managed-collections';
import { createArtworkStripeListing } from './create-artwork-stripe-listing';
import { containsObjectionableText, OBJECTIONABLE_TEXT_MESSAGE } from '~/lib/moderation/text-filter';
import { parsePersonValue } from '~/lib/people/parse-person-value';
import { ownerIdColumns, resolveOwnerColumns } from '~/lib/people/resolve-owner';
import { normalizeDimensionsInput } from '~/lib/dimensions';
import { isDimensionsSource } from '~/lib/artwork-measure/suggest';
import { normalizeAccessionNumber } from '~/lib/accession-number';
import { readAcquisitionMethod } from '~/lib/acquisition';
import { readCopyrightYear, readRightsStatus } from '~/lib/rights';
import { signArtworkCertificate } from '~/lib/signatures';
import { canManageExhibition } from '~/app/profiles/_actions/gallery-members';

export async function createArtworksBatch(formData: FormData, userId: string) {
  try {
    const client = asUntyped(getSupabaseServerClient());
    
    // Get form data
    const debugUserAgent = formData.get('debugUserAgent') as string | null;
    const debugPlatform = formData.get('debugPlatform') as string | null;
    const debugViewport = formData.get('debugViewport') as string | null;

    const images = formData.getAll('images') as File[];
    const titles = formData.getAll('titles') as string[];
    const locations = formData.getAll('locations') as string[]; // JSON strings
    const description = formData.get('description') as string || '';
    // The artist picked in the form (account / placeholder profile / new name).
    const artistPerson = parsePersonValue(formData.get('artist'));
    const artistName = artistPerson?.name || (formData.get('artistName') as string) || '';
    const ownerPerson = parsePersonValue(formData.get('owner'));
    const medium = formData.get('medium') as string || '';
    const creationDate = formData.get('creationDate') as string || '';
    const isPublic = formData.get('isPublic') === 'true'; // Default to true if not provided
    const exhibitionId = formData.get('exhibitionId') as string || null;
    let galleryProfileId = formData.get('galleryProfileId') as string || null;
    // Posting Certificates of Authenticity on an artist's behalf, from any role.
    const managedArtistIdField = formData.get('managedArtistId') as string || null;
    const tagIdsRaw = formData.get('tagIds') as string || '';
    const tagIds = tagIdsRaw ? (JSON.parse(tagIdsRaw) as string[]) : [];
    const posterRoleRaw = (formData.get('posterRole') as string | null) ?? null;

    const dimensions = normalizeDimensionsInput(formData.get('dimensions') as string | null);
    const dimensionsSourceRaw = formData.get('dimensionsSource');
    const dimensionsSource = dimensions && isDimensionsSource(dimensionsSourceRaw) ? dimensionsSourceRaw : null;
    const formerOwners = formData.get('formerOwners') as string || '';
    const auctionHistory = formData.get('auctionHistory') as string || '';
    const exhibitionHistory = formData.get('exhibitionHistory') as string || '';
    const historicContext = formData.get('historicContext') as string || '';
    const celebrityNotes = formData.get('celebrityNotes') as string || '';
    const value = formData.get('value') as string || '';
    const valueIsPublic = formData.get('valueIsPublic') === 'true';
    const edition = formData.get('edition') as string || '';
    const productionLocation = formData.get('productionLocation') as string || '';
    const ownedBy = formData.get('ownedBy') as string || '';
    const ownedByIsPublic = formData.get('ownedByIsPublic') === 'true';
    const soldBy = formData.get('soldBy') as string || '';
    const soldByIsPublic = formData.get('soldByIsPublic') === 'true';
    // Provenance record by default; the poster opts in to a Certificate of Show/Authenticity.
    const withCertificate = formData.get('withCertificate') === 'true';
    // Museum catalogue fields
    const classification = ((formData.get('classification') as string) || '').trim() || null;
    const creditLine = ((formData.get('creditLine') as string) || '').trim() || null;
    const imageDimensions = normalizeDimensionsInput(formData.get('imageDimensions') as string | null);
    const imageDimensionsLabel = ((formData.get('imageDimensionsLabel') as string) || '').trim() || null;
    const accessionNumbers = formData.getAll('accessionNumbers') as string[]; // one per image, may be empty
    const acquisitionMethod = readAcquisitionMethod(formData.get('acquisitionMethod'));
    const acquisitionDateRaw = ((formData.get('acquisitionDate') as string) || '').trim();
    const acquisitionDate = /^\d{4}-\d{2}-\d{2}$/.test(acquisitionDateRaw) ? acquisitionDateRaw : null;
    const acquisitionSource = ((formData.get('acquisitionSource') as string) || '').trim().slice(0, 500) || null;
    const acquisitionSourceIsPublic = formData.get('acquisitionSourceIsPublic') === 'true';
    const copyrightHolder = ((formData.get('copyrightHolder') as string) || '').trim().slice(0, 300) || null;
    const copyrightYear = readCopyrightYear(formData.get('copyrightYear'));
    const rightsStatus = readRightsStatus(formData.get('rightsStatus'));
    // Opted out unless the form explicitly allows AI training.
    const aiTrainingOptOut = formData.get('aiTrainingOptOut') !== 'false';
    const sourceCoaCertificateNumber = (formData.get('sourceCoaCertificateNumber') as string)?.trim() || '';

    // Sales & Inquiries fields
    const inquireEnabled = formData.get('inquireEnabled') !== 'false'; // default true
    const forSale = formData.get('forSale') === 'true';
    const salePriceRaw = formData.get('salePrice') as string || '';
    const salePrice = salePriceRaw ? parseFloat(salePriceRaw) : null;

    logger.info('artwork_post_request_received', {
      userId,
      imageCount: images?.length ?? 0,
      titleCount: titles?.length ?? 0,
      hasDescription: Boolean(description),
      hasArtistName: Boolean(artistName),
      hasMedium: Boolean(medium),
      hasCreationDate: Boolean(creationDate),
      hasExhibitionId: Boolean(exhibitionId),
      hasGalleryProfileId: Boolean(galleryProfileId),
      hasOwnedBy: Boolean(ownedBy.trim()),
      hasSoldBy: Boolean(soldBy.trim()),
      hasAuctionHistory: Boolean(auctionHistory.trim()),
      hasExhibitionHistory: Boolean(exhibitionHistory.trim()),
      hasSourceCoa: Boolean(sourceCoaCertificateNumber),
      posterRole: posterRoleRaw || 'none',
      debugUserAgent,
      debugPlatform,
      debugViewport,
    });

    if (!images || images.length === 0) {
      return { error: 'At least one image is required' };
    }

    if (images.length !== titles.length) {
      return { error: 'Each image must have a title' };
    }
    if (containsObjectionableText(...titles, description, artistName, medium)) {
      return { error: OBJECTIONABLE_TEXT_MESSAGE };
    }

    // Ensure account exists
    const { data: account, error: accountError } = await client
      .from('accounts')
      .select('id')
      .eq('id', userId)
      .single();

    if (accountError || !account) {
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
        logger.error('create_artworks_batch_account_create_failed', {
          userId,
          error: createAccountError,
        });
        return { error: 'Account not found. Please complete your profile setup first.' };
      }
    }

    // Process all artworks
    const artworkIds: string[] = [];
    const errors: string[] = [];
    
    // Fetch user account info once for email sending and role checking
    let accountEmail: string | null = null;
    let accountName: string | null = null;
    let accountRole: UserRole | null = null;
    let posterRole: UserRole | null = null;
    try {
      const { data: account } = await client
        .from('accounts')
        .select('email, name, public_data')
        .eq('id', userId)
        .single();
      accountEmail = account?.email || null;
      accountName = account?.name || null;
      accountRole = getUserRole(account?.public_data as Record<string, unknown>);
      if (posterRoleRaw && isValidRole(posterRoleRaw)) {
        posterRole = posterRoleRaw as UserRole;
      }
    } catch (error) {
      logger.error('create_artworks_batch_account_fetch_failed', {
        userId,
        error,
      });
    }

    let effectiveRole: UserRole | null = posterRole ?? accountRole;

    const lockError = await getInstitutionLockError(userId, effectiveRole);
    if (lockError) {
      return { error: lockError };
    }

    // Collector posting into a collection they manage for someone else. Refuse rather than
    // fall back, so a client's works never land in the poster's own collection by mistake.
    let managedCollectionId: string | null = null;
    if (galleryProfileId && effectiveRole === USER_ROLES.COLLECTOR) {
      const { data: managedProfile } = await asUntyped(client)
        .from('user_profiles')
        .select('id, user_id, role, is_claimed, is_active')
        .eq('id', galleryProfileId)
        .maybeSingle();
      if (!isManagedCollectionOf(managedProfile, userId)) {
        return { error: 'You can only add works to collections you manage.' };
      }
      managedCollectionId = galleryProfileId;
      console.log('[Collections] createArtworksBatch posting into managed collection', { managedCollectionId });
    }

    // Posting Certificates of Authenticity for an artist the poster manages (an artist manager,
    // a collector or fan helping an artist onto Provenance). The certificates wait for the artist
    // to accept the profile handoff or claim the profile. Works from any role: the works are
    // issued as Certificates of Authenticity, so the rest of this action treats it as an artist post.
    // `galleryProfileId` in Artist mode is the older way the form sent this.
    const managedArtistId =
      managedArtistIdField || (galleryProfileId && effectiveRole === USER_ROLES.ARTIST ? galleryProfileId : null);
    let managedArtist: { id: string; name: string } | null = null;
    if (managedArtistId) {
      const { data: artistProfile } = await asUntyped(getSupabaseServerAdminClient())
        .from('user_profiles')
        .select('id, user_id, role, is_claimed, is_active, created_by_gallery_id, managed_for_name, name')
        .eq('id', managedArtistId)
        .maybeSingle();
      if (!artistProfile || !isManagedArtistOf(artistProfile, userId)) {
        return { error: 'You can only post works for artists you added.' };
      }
      managedArtist = {
        id: artistProfile.id as string,
        name: ((artistProfile.managed_for_name as string) || (artistProfile.name as string)).trim(),
      };
      effectiveRole = USER_ROLES.ARTIST;
      managedCollectionId = null;
      console.log('[Certificates] createArtworksBatch posting for managed artist', {
        managedArtistId: managedArtist.id,
        posterRole: posterRole ?? accountRole,
      });
    }

    let sourceCoaRow: Record<string, unknown> | null = null;
    if (sourceCoaCertificateNumber) {
      if (!posterRequiresArtistClaim(effectiveRole)) {
        return { error: 'Linking to an existing Certificate of Authenticity is only available when posting as a gallery or institution.' };
      }
      const { data: src, error: srcErr } = await asUntyped(client)
        .from('artworks')
        .select('*')
        .eq('certificate_number', sourceCoaCertificateNumber)
        .eq('certificate_type', CERTIFICATE_TYPES.AUTHENTICITY)
        .eq('status', 'verified')
        .maybeSingle();

      if (srcErr || !src) {
        logger.error('create_artworks_batch_source_coa_lookup_failed', {
          sourceCoaCertificateNumber,
          error: srcErr,
        });
        return {
          error:
            'Could not find a verified Certificate of Authenticity with that certificate number.',
        };
      }
      sourceCoaRow = src as Record<string, unknown>;
      console.log('[Certificates] createArtworksBatch linked to source COA', { sourceId: src.id });
    }

    // Posting into a show hosted under one of your gallery profiles: credit the show's
    // profile, not whichever profile happens to be active in the form.
    if (exhibitionId && posterRequiresArtistClaim(effectiveRole)) {
      const { data: showRow } = await asUntyped(client)
        .from('exhibitions')
        .select('gallery_id, gallery_profile_id')
        .eq('id', exhibitionId)
        .maybeSingle();
      if (
        showRow?.gallery_profile_id &&
        (await canManageExhibition(userId, showRow.gallery_id as string))
      ) {
        galleryProfileId = showRow.gallery_profile_id as string;
      }
    }

    logger.info('artwork_post_start', {
      role: effectiveRole || accountRole || 'unknown',
      accountRole: accountRole || 'none',
      posterRole: posterRole || 'none',
      userId,
      artworkCount: images.length,
      hasExhibition: !!exhibitionId,
      hasGalleryProfile: !!galleryProfileId,
    });

    const adminClient = getSupabaseServerAdminClient();
    const ownerColumns = ownerPerson
      ? await resolveOwnerColumns(adminClient, ownerPerson)
      : null;
    for (let i = 0; i < images.length; i++) {
      const imageFile = images[i];
      const title = titles[i];
      const locationStr = locations[i] || '';

      if (!title || !title.trim()) {
        errors.push(`Image ${i + 1} is missing a title`);
        continue;
      }

      try {
        const imageUrl = await artworkImageUploader.upload(client, adminClient, imageFile, userId);

        // Generate certificate number
        const certificateNumber = await generateCertificateNumber(client);

        // Parse location data if available
        let locationData = null;
        if (locationStr) {
          try {
            locationData = JSON.parse(locationStr);
          } catch (parseError) {
            logger.warn('create_artworks_batch_location_parse_failed', {
              index: i,
              locationStr,
              error: parseError,
            });
          }
        }

        // Artists, galleries and institutions create a provenance record, plus a Certificate of
        // Authenticity / Show when they ask for one. Collectors always get a Certificate of Ownership.
        const certificateType = getNewArtworkCertificateType(effectiveRole, withCertificate);
        const certificateStatus = managedArtist
          ? 'pending_artist_claim'
          : getInitialCertificateStatus(effectiveRole);
        let artistAccountId: string | null = null;
        let artistProfileId: string | null = null;

        if (effectiveRole === USER_ROLES.COLLECTOR) {
          // Collectors receive a verified COO immediately; artist claim is optional later
          console.log('[Certificates] createArtworksBatch issuing verified COO for collector', {
            userId,
            title: title.trim(),
          });
          if (artistName?.trim()) {
            const ensured = await ensureArtistProfileForCertificate({
              artistName: artistName.trim(),
              artist: artistPerson,
              posterAccountId: userId,
              medium,
              posterRole: effectiveRole,
            });
            artistAccountId = ensured.artistAccountId;
            artistProfileId = ensured.artistProfileId;
            if (!ensured.artistAccountId && !ensured.artistProfileId) {
              logger.info('create_artworks_batch_artist_profile_unresolved', {
                userId,
                artistName: artistName.trim(),
              });
            }
          }
        } else if (posterRequiresArtistClaim(effectiveRole)) {
          if (artistName?.trim()) {
            const ensured = await ensureArtistProfileForCertificate({
              artistName: artistName.trim(),
              artist: artistPerson,
              posterAccountId: userId,
              medium,
              posterRole: effectiveRole,
            });
            artistAccountId = ensured.artistAccountId;
            artistProfileId = ensured.artistProfileId;
            if (!ensured.artistAccountId && !ensured.artistProfileId) {
              logger.info('create_artworks_batch_artist_profile_unresolved', {
                userId,
                artistName: artistName.trim(),
              });
            }
          }
        } else if (managedArtist) {
          // Issued by the artist's manager: credit the managed profile, not the poster.
          artistProfileId = managedArtist.id;
        } else if (effectiveRole === USER_ROLES.ARTIST) {
          artistAccountId = userId;
          try {
            const { data: ownArtistProfile } = await asUntyped(client)
              .from('user_profiles')
              .select('id')
              .eq('user_id', userId)
              .eq('role', USER_ROLES.ARTIST)
              .eq('is_active', true)
              .maybeSingle();
            artistProfileId = ownArtistProfile?.id ?? null;
          } catch (e) {
            logger.warn('create_artworks_batch_artist_profile_lookup_failed', { userId, error: e });
          }
        }

        // Create artwork record
        const insertData: any = {
          account_id: userId,
          title: title.trim(),
          description,
          artist_name: managedArtist ? managedArtist.name : artistName,
          medium,
          creation_date: creationDate || null,
          image_url: imageUrl,
          certificate_number: certificateNumber,
          status: 'verified', // Keep status for backward compatibility
          certificate_type: certificateType,
          certificate_status: certificateStatus, // New workflow status
          artist_account_id: artistAccountId,
          artist_profile_id: artistProfileId,
          created_by: userId,
          updated_by: userId,
          metadata: locationData ? { certificate_location: locationData } : {},
          // Provenance fields (filled during initial create)
          dimensions: dimensions || null,
          // Only written when set, so inserts still work before the column's migration lands.
          ...(dimensionsSource ? { dimensions_source: dimensionsSource } : {}),
          former_owners: formerOwners || null,
          auction_history: auctionHistory || null,
          exhibition_history: exhibitionHistory || null,
          historic_context: historicContext || null,
          celebrity_notes: celebrityNotes || null,
          value: value || null,
          value_is_public: valueIsPublic,
          edition: edition || null,
          production_location: productionLocation || null,
          owned_by: ownerColumns?.owned_by ?? (ownedBy || null),
          ...(ownerColumns ? ownerIdColumns(ownerColumns) : {}),
          owned_by_is_public: ownedByIsPublic,
          sold_by: soldBy || null,
          sold_by_is_public: soldByIsPublic,
          classification,
          credit_line: creditLine,
          image_dimensions: imageDimensions || null,
          image_dimensions_label: imageDimensions ? imageDimensionsLabel || 'image' : null,
          // Every poster may number their works; galleries and institutions must (checked in the form).
          accession_number: normalizeAccessionNumber(accessionNumbers[i]),
          certificate_issued_at: certificateType === CERTIFICATE_TYPES.RECORD ? null : new Date().toISOString(),
          // Acquisition details are recorded by the institution/gallery holding the work.
          ...(posterRequiresArtistClaim(effectiveRole)
            ? {
                acquisition_method: acquisitionMethod,
                acquisition_date: acquisitionDate,
                acquisition_source: acquisitionSource,
                acquisition_source_is_public: acquisitionSourceIsPublic,
              }
            : {}),
          // Rights: only non-default values are written; the column defaults protect the artist.
          ...(copyrightHolder ? { copyright_holder: copyrightHolder } : {}),
          ...(copyrightYear ? { copyright_year: copyrightYear } : {}),
          ...(rightsStatus && rightsStatus !== 'in_copyright' ? { rights_status: rightsStatus } : {}),
          ...(aiTrainingOptOut ? {} : { ai_training_opt_out: false }),
        };

        // Try to include is_public, but handle case where migration hasn't been run yet
        // Works posted for an artist stay private until the artist accepts them, so nobody can
        // publish work under an artist's name without their say. Accepting makes them public.
        insertData.is_public = managedArtist ? false : isPublic;

        // Sales & Inquiries
        insertData.inquire_enabled = inquireEnabled;
        insertData.for_sale = forSale;
        if (forSale && salePrice && salePrice > 0) {
          insertData.sale_price = salePrice;
          insertData.sale_currency = 'usd';
        }

        // Add gallery_profile_id if provided (for galleries with multiple profiles)
        if (galleryProfileId && posterRequiresArtistClaim(effectiveRole)) {
          // Verify the gallery/institution profile belongs to this user OR user is a gallery member
          try {
            const { data: profile } = await asUntyped(client)
              .from('user_profiles')
              // '*' so this keeps working if the privacy column isn't migrated yet.
              .select('*')
              .eq('id', galleryProfileId)
              .eq('role', effectiveRole)
              .single();
            
            if (profile) {
              // Check if user owns the profile or is a member
              const isOwner = profile.user_id === userId;
              let isMember = false;
              
              if (!isOwner) {
                const { data: member } = await asUntyped(client)
                  .from('gallery_members')
                  .select('id')
                  .eq('gallery_profile_id', galleryProfileId)
                  .eq('user_id', userId)
                  .single();
                
                isMember = !!member;
              }
              
              if (isOwner || isMember) {
                insertData.gallery_profile_id = galleryProfileId;
                // The institution/gallery chose to keep its works private.
                if (profile.artworks_private_by_default === true) {
                  insertData.is_public = false;
                }
              }
            }
          } catch (error) {
            console.warn('Invalid gallery profile ID provided, continuing without it:', error);
          }
        } else if (managedCollectionId) {
          insertData.gallery_profile_id = managedCollectionId;
        }

        if (sourceCoaRow) {
          const s = sourceCoaRow as Record<string, unknown>;
          insertData.source_artwork_id = s.id;
          insertData.title = title.trim() || s.title || insertData.title;
          insertData.description = description || s.description || '';
          insertData.artist_name = artistName || s.artist_name;
          insertData.medium = medium || s.medium;
          insertData.creation_date = creationDate || s.creation_date;
          insertData.dimensions = dimensions || s.dimensions;
          insertData.former_owners = formerOwners || s.former_owners;
          insertData.auction_history = auctionHistory || s.auction_history;
          insertData.exhibition_history = exhibitionHistory || s.exhibition_history;
          insertData.historic_context = historicContext || s.historic_context;
          insertData.celebrity_notes = celebrityNotes || s.celebrity_notes;
          insertData.value = value || s.value;
          insertData.value_is_public = valueIsPublic ?? s.value_is_public;
          insertData.edition = edition || s.edition;
          insertData.production_location = productionLocation || s.production_location;
          insertData.owned_by = ownedBy || s.owned_by;
          insertData.owned_by_is_public = ownedByIsPublic ?? s.owned_by_is_public;
          insertData.sold_by = soldBy || s.sold_by;
          insertData.sold_by_is_public = soldByIsPublic ?? s.sold_by_is_public;
          if (s.artist_account_id) insertData.artist_account_id = s.artist_account_id;
          if (s.artist_profile_id) insertData.artist_profile_id = s.artist_profile_id;
          const metaA =
            insertData.metadata && typeof insertData.metadata === 'object' ? insertData.metadata : {};
          const metaB = s.metadata && typeof s.metadata === 'object' ? s.metadata : {};
          insertData.metadata = { ...metaB, ...metaA };
        }

        const { data: artwork, error } = await asUntyped(client)
          .from('artworks')
          .insert(insertData)
          .select('id')
          .single();

        if (error) {
          logger.error('create_artworks_batch_artwork_insert_failed', {
            index: i,
            userId,
            title,
            error,
          });
          
          // Check if error is about missing provenance columns
          const message = error.message ?? '';
          if (error.code === '23505' && /accession/i.test(message)) {
            errors.push(
              `"${title.trim()}": accession number ${insertData.accession_number} is already used by another work.`,
            );
          } else if (
            /schema cache/i.test(message) ||
            /is_public/i.test(message) ||
            /dimensions/i.test(message) ||
            /former_owners/i.test(message) ||
            /auction_history/i.test(message) ||
            /exhibition_history/i.test(message) ||
            /historic_context/i.test(message) ||
            /celebrity_notes/i.test(message) ||
            /value(_is_public)?/i.test(message) ||
            /edition/i.test(message) ||
            /production_location/i.test(message) ||
            /owned_by/i.test(message) ||
            /sold_by/i.test(message)
          ) {
            errors.push(
              `Database migration required: Please run the migration to add the artwork/provenance columns. ` +
              `Run: cd makerkit/nextjs-saas-starter-kit-lite/apps/web && supabase db push`
            );
          } else {
            errors.push(`Failed to create artwork ${i + 1}: ${error.message}`);
          }
        } else if (artwork) {
          artworkIds.push(artwork.id);

          // A COA the artist issues themselves carries their saved signature.
          if (certificateType === CERTIFICATE_TYPES.AUTHENTICITY && !managedArtist && effectiveRole === USER_ROLES.ARTIST) {
            const signed = await signArtworkCertificate(artwork.id, userId, accountName);
            console.log('[Signatures] COA signature on create', { artworkId: artwork.id, signed });
          }

          // If the artwork is listed for sale, create a Stripe Product + Price (best-effort)
          if (forSale && salePrice && salePrice > 0) {
            try {
              await createArtworkStripeListing({
                artworkId: artwork.id,
                title: title.trim(),
                imageUrl: imageUrl ?? null,
                priceUsd: salePrice,
                ownerUserId: userId,
              });
            } catch (stripeErr) {
              console.error('[ArtworkSale] Stripe listing creation failed (non-fatal)', stripeErr);
            }
          }

          try {
            console.log('[Streak] Tracking artwork upload activity for streak');
            await trackUserStreakActivity(client, {
              userId,
              activityType: 'artwork_uploaded',
            });
          } catch (streakError) {
            console.error('[Streak] Failed to track upload streak activity', streakError);
            logger.error('create_artworks_batch_streak_track_failed', {
              userId,
              artworkId: artwork.id,
              error: streakError,
            });
          }
          
          // Fallback only: resolveArtist (via ensureArtistProfileForCertificate) already links or
          // creates the placeholder profile; this runs if that failed to produce one.
          if ((posterRequiresArtistClaim(effectiveRole) || effectiveRole === USER_ROLES.COLLECTOR) && artistName && !artistAccountId && !artistProfileId) {
            try {
              // Check if unclaimed profile already exists for this artist name
              const { data: existingProfile } = await asUntyped(client)
                .from('user_profiles')
                .select('id')
                .eq('name', artistName.trim())
                .eq('role', 'artist')
                .eq('is_claimed', false)
                .is('user_id', null)
                .single();
              
              // Only create if it doesn't exist
              if (!existingProfile) {
                const { error: profileError } = await asUntyped(client)
                  .from('user_profiles')
                  .insert({
                    user_id: null, // Unclaimed profile
                    role: 'artist',
                    name: artistName.trim(),
                    medium: medium?.trim() || null,
                    is_claimed: false,
                    created_by_gallery_id: posterRequiresArtistClaim(effectiveRole) ? userId : null,
                    is_active: true,
                  });
                if (profileError && profileError.code !== '23505') {
                  logger.error('create_artworks_batch_unclaimed_profile_insert_failed', {
                    userId,
                    artistName,
                    error: profileError,
                  });
                }
              }
            } catch (profileError) {
              // Don't fail artwork creation if profile creation fails
              logger.error('create_artworks_batch_unclaimed_profile_fatal', {
                userId,
                artistName,
                error: profileError,
              });
            }
          }
          
          // Notify artist when a collector lists them (optional claim) or gallery posts (required claim)
          const shouldNotifyArtist =
            !!artistAccountId &&
            (effectiveRole === USER_ROLES.COLLECTOR || certificateStatus === 'pending_artist_claim');
          if (shouldNotifyArtist && artistAccountId) {
            try {
              const notificationMessage =
                effectiveRole === USER_ROLES.COLLECTOR
                  ? `${accountName || 'A collector'} has added "${title.trim()}" to their collection and listed you as the artist. You can optionally claim this certificate.`
                  : `${accountName || (effectiveRole === USER_ROLES.INSTITUTION ? 'An institution' : 'A gallery')} has posted an artwork "${title.trim()}" and is requesting you to claim the certificate.`;
              await createNotification({
                userId: artistAccountId,
                type: 'certificate_claim_request',
                title: `Certificate Claim Request: ${title.trim()}`,
                message: notificationMessage,
                artworkId: artwork.id,
                relatedUserId: userId,
                metadata: {
                  certificateNumber,
                  artistName,
                },
              });
            } catch (notifError) {
              console.error(`Failed to create notification for artist:`, notifError);
              // Don't fail artwork creation if notification fails
            }
          }
          
          // Link artwork to exhibition if provided
          if (exhibitionId && artwork.id) {
            try {
              // Owner or a gallery team member of the show's host
              const { data: exhibition } = await asUntyped(client)
                .from('exhibitions')
                .select('gallery_id')
                .eq('id', exhibitionId)
                .single();

              if (exhibition && (await canManageExhibition(userId, exhibition.gallery_id))) {
                // Add artwork to exhibition
                const { error: exhibitionInsertError } = await asUntyped(client)
                  .from('exhibition_artworks')
                  .insert({
                    exhibition_id: exhibitionId,
                    artwork_id: artwork.id,
                  });
                if (exhibitionInsertError && exhibitionInsertError.code !== '23505') {
                  logger.error('create_artworks_batch_exhibition_link_insert_failed', {
                    exhibitionId,
                    artworkId: artwork.id,
                    error: exhibitionInsertError,
                  });
                }
              }
            } catch (exhibitionError) {
              logger.error('create_artworks_batch_exhibition_link_failed', {
                exhibitionId,
                artworkId: artwork.id,
                error: exhibitionError,
              });
              // Don't fail artwork creation if exhibition linking fails
            }
          }

          // Apply tags selected for this batch to the new artwork
          if (tagIds.length > 0 && artwork.id) {
            const { error: tagInsertError } = await asUntyped(client)
              .from('artwork_tags')
              .insert(tagIds.map((tagId) => ({ artwork_id: artwork.id, tag_id: tagId })));
            if (tagInsertError) {
              logger.error('create_artworks_batch_tag_link_insert_failed', {
                artworkId: artwork.id,
                error: tagInsertError,
              });
              // Don't fail artwork creation if tagging fails
            }
          }

          // Send certification email for this artwork (non-blocking)
          if (accountEmail) {
            try {
              const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'http://localhost:3000';
              const artworkUrl = `${siteUrl}/artworks/${artwork.id}`;
              const userName = accountName || accountEmail.split('@')[0] || 'there';

              // Send email asynchronously (don't wait for it)
              sendCertificationEmail(
                accountEmail,
                userName,
                title.trim(),
                certificateNumber,
                artworkUrl,
              ).catch((emailError) => {
                logger.error('create_artworks_batch_cert_email_failed', {
                  index: i,
                  userId,
                  email: accountEmail,
                  artworkId: artwork.id,
                  error: emailError,
                });
                // Don't fail the artwork creation if email fails
              });
            } catch (emailError) {
              logger.error('create_artworks_batch_cert_email_block_failed', {
                index: i,
                userId,
                artworkId: artwork.id,
                error: emailError,
              });
              // Don't fail the artwork creation if email fails
            }
          }
        }
      } catch (error) {
        logger.error('create_artworks_batch_artwork_fatal', {
          index: i,
          userId,
          fileName: imageFile?.name,
          error,
        });
        errors.push(`Error processing artwork ${i + 1}: ${(error as Error)?.message || 'Unknown error'}`);
      }
    }

    if (artworkIds.length === 0) {
      logger.error('artwork_post_failed', {
        role: effectiveRole || accountRole || 'unknown',
        userId,
        attemptedCount: images.length,
        errors,
      });
      return { 
        error: errors.length > 0 
          ? `Failed to create artworks: ${errors.join('; ')}`
          : 'Failed to create any artworks'
      };
    }

    if (errors.length > 0) {
      logger.warn('artwork_post_partial', {
        role: effectiveRole || accountRole || 'unknown',
        userId,
        successCount: artworkIds.length,
        failedCount: errors.length,
        errors,
      });
    }

    logger.info('artwork_post_success', {
      role: effectiveRole || accountRole || 'unknown',
      userId,
      artworkIds,
      count: artworkIds.length,
      certificateType: getNewArtworkCertificateType(effectiveRole, withCertificate),
    });

    revalidatePath('/artworks');
    scheduleArtworkFingerprints(artworkIds);
    scheduleArtistFollowerNotifications({ artworkIds, posterUserId: userId, posterRole: effectiveRole });

    return { 
      artworkIds,
      errors: errors.length > 0 ? errors : undefined
    };
  } catch (error) {
    logger.error('artwork_post_fatal', {
      userId,
      message: (error as Error)?.message ?? String(error),
      stack: (error as Error)?.stack,
    });
    return { error: 'An unexpected error occurred' };
  }
}

async function generateCertificateNumber(
  client: any,
): Promise<string> {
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

