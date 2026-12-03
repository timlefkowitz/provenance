'use server';

import { asUntyped } from '~/lib/supabase-untyped';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { revalidatePath } from 'next/cache';
import { getUserRole, USER_ROLES, type UserRole } from '~/lib/user-roles';
import {
  canOwnExhibitionAs,
  type ExhibitionOwnerRole,
} from '../_helpers/exhibition-owner-roles';
import { isInstitutionAccount } from '~/lib/institution-account';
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
import { parseShowType, sourcesForOrganiserValues } from '../_helpers/show-collaboration';

export async function createExhibition(formData: FormData) {
  console.log('[Exhibitions] createExhibition started');
  const client = asUntyped(getSupabaseServerClient());
  const { data: { user } } = await client.auth.getUser();

  if (!user) {
    throw new Error('Unauthorized');
  }

  // Authorization: only gallery or institution accounts can create exhibitions.
  const { data: account } = await client
    .from('accounts')
    .select('id, public_data')
    .eq('id', user.id)
    .single();

  if (!account) {
    throw new Error('Account not found');
  }

  const userRole = getUserRole(account.public_data as Record<string, unknown>);
  const allowedRoles = new Set<UserRole>([
    USER_ROLES.GALLERY,
    USER_ROLES.INSTITUTION,
    USER_ROLES.ARTIST,
    USER_ROLES.COLLECTOR,
  ]);
  if (!userRole || !allowedRoles.has(userRole)) {
    throw new Error('You must have an active role to create an exhibition');
  }

  const showType = parseShowType(formData.get('showType'));
  const titleInput = ((formData.get('title') as string | null) ?? '').trim();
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
  const ownerRoleInput = (formData.get('ownerRole') as string | null) || userRole;
  const galleryProfileId = ((formData.get('galleryProfileId') as string | null) ?? '').trim() || null;

  // An account can own exhibitions as an artist or as a gallery/institution
  // independently of its current mode (e.g. an artist who also runs a gallery
  // curating a show outside it). Collector-owned shows require collector mode.
  const institutionLocked = isInstitutionAccount(account.public_data as Record<string, unknown>);
  if (!canOwnExhibitionAs(ownerRoleInput, userRole, institutionLocked)) {
    console.error('[Exhibitions] createExhibition owner role rejected', {
      userRole,
      ownerRoleInput,
    });
    throw new Error('Cannot create an exhibition under that mode');
  }
  const ownerRole = ownerRoleInput as ExhibitionOwnerRole;

  let parsedInvites: ExhibitionArtistInviteInput[] = [];
  if (artistInvitesJson) {
    try {
      parsedInvites = JSON.parse(artistInvitesJson) as ExhibitionArtistInviteInput[];
    } catch (e) {
      console.error('[Exhibitions] createExhibition artist invites parse failed', e);
    }
  }

  if (!startDate || (!titleInput && showType !== 'solo')) {
    throw new Error(showType === 'solo' ? 'An opening date is required' : 'Title and start date are required');
  }
  if (containsObjectionableText(titleInput, description, location, curator, theme)) {
    throw new Error(OBJECTIONABLE_TEXT_MESSAGE);
  }

  const venue = galleryProfileId
    ? await findVenueGalleryForUser(client, user.id, galleryProfileId)
    : null;
  if (galleryProfileId && !venue) {
    console.error('[Exhibitions] createExhibition venue gallery rejected', { galleryProfileId });
    throw new Error('You can only hold a show at a gallery you run or are on the team of');
  }
  // A team member's show at the gallery belongs to the gallery's account, so
  // the owner and every other team member see and run it too.
  const galleryId = exhibitionOwnerAccountId(user.id, ownerRole, venue);

  // Parse artist IDs
  let artistIds: string[] = [];
  if (artistIdsJson) {
    try {
      artistIds = JSON.parse(artistIdsJson);
    } catch (e) {
      console.error('Error parsing artist IDs:', e);
    }
  }

  // A solo show can start with just a date and an artist; until the artist
  // names it, it's called after them.
  let title = titleInput;
  if (!title) {
    let soloArtistName = parsedInvites[0]?.name?.trim() || null;
    if (!soloArtistName && artistIds[0]) {
      const { data: soloArtist } = await client
        .from('accounts')
        .select('name')
        .eq('id', artistIds[0])
        .maybeSingle();
      soloArtistName = (soloArtist?.name as string | null)?.trim() || null;
    }
    title = soloArtistName ? `${soloArtistName}: solo show` : 'Untitled solo show';
  }

  // Build metadata object
  const metadata: Record<string, unknown> = {};
  if (curator?.trim()) {
    metadata.curator = curator.trim();
  }
  if (theme?.trim()) {
    metadata.theme = theme.trim();
  }
  if (contactPhone) {
    metadata.contact_phone = contactPhone;
  }
  if (maxArtworksPerArtist) {
    metadata.max_artworks_per_artist = maxArtworksPerArtist;
  }

  const { data: exhibition, error } = await asUntyped(client)
    .from('exhibitions')
    .insert({
      gallery_id: galleryId,
      owner_role: ownerRole,
      ...(galleryProfileId ? { gallery_profile_id: galleryProfileId } : {}),
      title: title.trim(),
      description: description?.trim() || null,
      start_date: startDate,
      end_date: endDate || null,
      location: location?.trim() || null,
      metadata: Object.keys(metadata).length > 0 ? metadata : null,
      show_type: showType,
      // Fields the organiser filled are locked for invited artists; a
      // placeholder solo title is left for the artist.
      field_sources: sourcesForOrganiserValues({
        title: titleInput,
        description,
        start_date: startDate,
        end_date: endDate,
        location,
      }),
      created_by: user.id,
      updated_by: user.id,
    })
    .select('id')
    .single();

  if (error) {
    console.error('[Exhibitions] createExhibition insert failed', error);
    throw new Error('Failed to create exhibition');
  }
  console.log('[Exhibitions] createExhibition succeeded', {
    exhibitionId: exhibition.id,
    ownerRole,
    galleryId,
  });

  // Add artists to exhibition
  if (artistIds.length > 0) {
    const artistInserts = artistIds.map((artistId) => ({
      exhibition_id: exhibition.id,
      artist_account_id: artistId,
    }));

    const { error: artistsError } = await asUntyped(client)
      .from('exhibition_artists')
      .insert(artistInserts);

    if (artistsError) {
      console.error('Error adding artists to exhibition:', artistsError);
      // Don't throw - exhibition was created, artists can be added later
    }
  }

  revalidatePath('/exhibitions');
  revalidatePath(`/artists/${user.id}`);
  if (galleryId !== user.id) revalidatePath(`/artists/${galleryId}`);

  const artistNames: string[] = [];
  if (artistIds.length > 0) {
    const { data: artistAccounts } = await client
      .from('accounts')
      .select('name')
      .in('id', artistIds);
    for (const acct of artistAccounts ?? []) {
      if (acct.name) artistNames.push(acct.name);
    }
  }

  await captureExhibitionContacts(user.id, {
    curatorName: curator,
    artistNames,
    exhibitionTitle: title,
  });

  if (parsedInvites.length > 0) {
    try {
      await createExhibitionArtistInvites(exhibition.id, parsedInvites);
    } catch (e) {
      console.error('[Exhibitions] createExhibition artist invites failed', e);
    }
  }

  // Credited platform artists get the same upload invite as emailed ones
  // (skipped for past shows being catalogued after the fact).
  if (artistIds.length > 0 && !exhibitionHasEnded(endDate)) {
    try {
      await inviteCreditedArtists(exhibition.id, artistIds);
    } catch (e) {
      console.error('[Exhibitions] createExhibition credited artist invites failed', e);
    }
  }

  return { success: true, exhibitionId: exhibition.id };
}

