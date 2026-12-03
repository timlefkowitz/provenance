'use server';

import { asUntyped } from '~/lib/supabase-untyped';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { revalidatePath } from 'next/cache';
import { TEAM_PROFILE_ROLES } from '~/lib/user-roles';
import { captureExhibitionContacts } from '~/lib/crm/capture-exhibition-contacts';
import { containsObjectionableText, OBJECTIONABLE_TEXT_MESSAGE } from '~/lib/moderation/text-filter';
import {
  createExhibitionArtistInvites,
  inviteCreditedArtists,
  type ExhibitionArtistInviteInput,
} from './manage-exhibition-invites';
import { exhibitionHasEnded, parseMaxArtworksPerArtist } from '../_helpers/exhibition-invite-limits';
import { normalizePhoneInput } from '~/lib/phone';
import {
  exhibitionOwnerAccountId,
  findVenueGalleryForUser,
} from '~/lib/exhibitions/exhibition-venue';
import {
  parseFieldSources,
  parseShowType,
  sourcesAfterOrganiserEdit,
} from '../_helpers/show-collaboration';

export async function updateExhibition(exhibitionId: string, formData: FormData) {
  const client = asUntyped(getSupabaseServerClient());
  const { data: { user } } = await client.auth.getUser();

  if (!user) {
    throw new Error('Unauthorized');
  }

  // Verify user is a gallery and owns this exhibition or is a gallery member
  const { data: exhibition } = await asUntyped(client)
    .from('exhibitions')
    .select('gallery_id, owner_role')
    .eq('id', exhibitionId)
    .single();

  if (!exhibition) {
    throw new Error('Exhibition not found');
  }

  const isOwner = exhibition.gallery_id === user.id;
  let isGalleryMember = false;

  // Check if user is a member of any gallery/institution profile owned by the exhibition's account
  if (!isOwner) {
    const { data: galleryProfiles } = await client
      .from('user_profiles')
      .select('id')
      .eq('user_id', exhibition.gallery_id)
      .in('role', [...TEAM_PROFILE_ROLES]);

    if (galleryProfiles && galleryProfiles.length > 0) {
      const profileIds = galleryProfiles.map(p => p.id);
      const { data: member } = await client
        .from('gallery_members')
        .select('id')
        .in('gallery_profile_id', profileIds)
        .eq('user_id', user.id)
        .single();

      isGalleryMember = !!member;
    }
  }

  if (!isOwner && !isGalleryMember) {
    throw new Error('Exhibition not found or access denied');
  }

  const title = formData.get('title') as string;
  const description = formData.get('description') as string;
  const startDate = formData.get('startDate') as string;
  const endDate = formData.get('endDate') as string | null;
  const location = formData.get('location') as string | null;
  const curator = formData.get('curator') as string | null;
  const theme = formData.get('theme') as string | null;
  const contactPhone = normalizePhoneInput(formData.get('contactPhone') as string | null);
  const artistIdsJson = formData.get('artistIds') as string | null;
  const artistInvitesJson = formData.get('artistInvites') as string | null;
  const maxArtworksPerArtist = parseMaxArtworksPerArtist(formData.get('maxArtworksPerArtist'));
  // Only present when the form offered a venue picker; absent leaves it unchanged.
  const galleryProfileField = formData.get('galleryProfileId') as string | null;
  const galleryProfileId =
    galleryProfileField === null ? undefined : galleryProfileField.trim() || null;
  // Only present when the form offered the show-type picker.
  const showTypeField = formData.get('showType') as string | null;
  const showType = showTypeField === null ? undefined : parseShowType(showTypeField);

  const venue = galleryProfileId
    ? await findVenueGalleryForUser(client, user.id, galleryProfileId)
    : null;
  if (galleryProfileId && !venue) {
    throw new Error('You can only hold a show at a gallery you run or are on the team of');
  }
  // Moving a gallery show to another venue moves it to that gallery's team.
  const newGalleryId = venue
    ? exhibitionOwnerAccountId(exhibition.gallery_id as string, exhibition.owner_role as string, venue)
    : null;

  if (!title || !startDate) {
    throw new Error('Title and start date are required');
  }
  if (containsObjectionableText(title, description, location, curator, theme)) {
    throw new Error(OBJECTIONABLE_TEXT_MESSAGE);
  }

  // Get existing metadata
  const { data: existingExhibition } = await asUntyped(client)
    .from('exhibitions')
    .select('metadata, title, description, start_date, end_date, location, field_sources')
    .eq('id', exhibitionId)
    .single();

  const existingMetadata = (existingExhibition?.metadata as Record<string, unknown>) || {};

  // Build updated metadata object
  const metadata: Record<string, unknown> = { ...existingMetadata };
  if (curator?.trim()) {
    metadata.curator = curator.trim();
  } else {
    delete metadata.curator;
  }
  if (theme?.trim()) {
    metadata.theme = theme.trim();
  } else {
    delete metadata.theme;
  }
  if (contactPhone) {
    metadata.contact_phone = contactPhone;
  } else {
    delete metadata.contact_phone;
  }
  if (maxArtworksPerArtist) {
    metadata.max_artworks_per_artist = maxArtworksPerArtist;
  } else {
    delete metadata.max_artworks_per_artist;
  }

  // Update exhibition
  const { error } = await asUntyped(client)
    .from('exhibitions')
    .update({
      title: title.trim(),
      description: description?.trim() || null,
      start_date: startDate,
      end_date: endDate || null,
      location: location?.trim() || null,
      metadata: Object.keys(metadata).length > 0 ? metadata : null,
      ...(galleryProfileId !== undefined ? { gallery_profile_id: galleryProfileId } : {}),
      ...(newGalleryId && newGalleryId !== exhibition.gallery_id ? { gallery_id: newGalleryId } : {}),
      ...(showType !== undefined ? { show_type: showType } : {}),
      // Fields the organiser changes become theirs (locked for invited artists).
      field_sources: sourcesAfterOrganiserEdit(
        parseFieldSources(existingExhibition?.field_sources),
        {
          title: existingExhibition?.title ?? null,
          description: existingExhibition?.description ?? null,
          start_date: existingExhibition?.start_date ?? null,
          end_date: existingExhibition?.end_date ?? null,
          location: existingExhibition?.location ?? null,
        },
        { title, description, start_date: startDate, end_date: endDate, location },
      ),
      updated_by: user.id,
      updated_at: new Date().toISOString(),
    })
    .eq('id', exhibitionId);

  if (error) {
    console.error('Error updating exhibition:', error);
    throw new Error('Failed to update exhibition');
  }

  // Update artists if provided
  let newlyCreditedArtistIds: string[] = [];
  if (artistIdsJson !== null) {
    try {
      const artistIds = JSON.parse(artistIdsJson) as string[];

      const { data: previousArtists } = await asUntyped(client)
        .from('exhibition_artists')
        .select('artist_account_id')
        .eq('exhibition_id', exhibitionId);
      const previousIds = new Set(
        (previousArtists ?? []).map((r: { artist_account_id: string }) => r.artist_account_id),
      );
      newlyCreditedArtistIds = artistIds.filter((id) => !previousIds.has(id));

      // Remove all existing artists
      await asUntyped(client)
        .from('exhibition_artists')
        .delete()
        .eq('exhibition_id', exhibitionId);

      // Add new artists
      if (artistIds.length > 0) {
        const artistInserts = artistIds.map((artistId) => ({
          exhibition_id: exhibitionId,
          artist_account_id: artistId,
        }));

        const { error: artistsError } = await asUntyped(client)
          .from('exhibition_artists')
          .insert(artistInserts);

        if (artistsError) {
          console.error('Error updating artists:', artistsError);
          // Don't throw - exhibition was updated
        }
      }
    } catch (e) {
      console.error('Error parsing artist IDs:', e);
    }
  }

  revalidatePath('/exhibitions');
  revalidatePath(`/artists/${user.id}`);

  const artistNames: string[] = [];
  if (artistIdsJson !== null) {
    try {
      const artistIds = JSON.parse(artistIdsJson) as string[];
      if (artistIds.length > 0) {
        const { data: artistAccounts } = await client
          .from('accounts')
          .select('name')
          .in('id', artistIds);
        for (const acct of artistAccounts ?? []) {
          if (acct.name) artistNames.push(acct.name);
        }
      }
    } catch {
      // ignore parse errors — exhibition was updated
    }
  }

  await captureExhibitionContacts(user.id, {
    curatorName: curator,
    artistNames,
    exhibitionTitle: title,
  });

  if (artistInvitesJson) {
    try {
      const invites = JSON.parse(artistInvitesJson) as ExhibitionArtistInviteInput[];
      if (invites.length > 0) {
        await createExhibitionArtistInvites(exhibitionId, invites);
      }
    } catch (e) {
      console.error('[Exhibitions] updateExhibition artist invites failed', e);
    }
  }

  // Newly credited platform artists get the upload invite too; artists
  // credited before this fix can be invited from the edit page panel.
  if (newlyCreditedArtistIds.length > 0 && !exhibitionHasEnded(endDate)) {
    try {
      await inviteCreditedArtists(exhibitionId, newlyCreditedArtistIds);
    } catch (e) {
      console.error('[Exhibitions] updateExhibition credited artist invites failed', e);
    }
  }

  return { success: true };
}

