'use server';

import { formatCreditLine } from '~/lib/credit-line';
import { asUntyped } from '~/lib/supabase-untyped';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { canEditGalleryArtworks, canManageExhibition } from '~/app/profiles/_actions/gallery-members';
import { isShownInExhibition } from '../_helpers/exhibition-submission-status';
import { resolveShowArtists, type ShowArtist } from '../_helpers/show-artists';
import { preferArtistCoa } from '../_helpers/prefer-artist-coa';
import { CERTIFICATE_TYPES } from '~/lib/user-roles';

export type Exhibition = {
  id: string;
  gallery_id: string;
  title: string;
  description: string | null;
  start_date: string;
  end_date: string | null;
  location: string | null;
  image_url: string | null;
  owner_role: 'artist' | 'collector' | 'gallery' | 'institution' | null;
  /** Gallery/institution profile the show is at (null = owner's default gallery). */
  gallery_profile_id?: string | null;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export type ExhibitionVenue = {
  id: string;
  name: string;
  role: string;
  userId: string;
  address: string | null;
};

export type ExhibitionWithDetails = Exhibition & {
  /** The gallery the show is at, when one was picked. */
  venue: ExhibitionVenue | null;
  /** Venue name for the edit form (kept even if the editor isn't on its team). */
  venue_name: string | null;
  artists: Array<{
    id: string;
    name: string;
    picture_url: string | null;
  }>;
  artworks: Array<{
    id: string;
    title: string;
    artist_name: string | null;
    description: string | null;
    image_url: string | null;
    dimensions: string | null;
    medium: string | null;
    creation_date: string | null;
    edition: string | null;
    certificate_number: string | null;
    /** Credit line — only populated when the owner marked it public. */
    credit_line: string | null;
    image_dimensions?: string | null;
    image_dimensions_label?: string | null;
    listPriceDisplay: string | null;
    /** Sold (on this certificate or its linked COA / COS); drawn as a red dot. */
    isSold?: boolean;
    status: string;
    /**
     * The Certificate of Show issued for this work in this show, when the work
     * is listed as the artist's COA. Only set for the show's managers, who open
     * and edit the COS rather than the artist's COA.
     */
    cosId?: string;
    /**
     * For the show's managers, when they may edit this work from the show: the
     * values of the record they edit (the COS when there is one), so the edit
     * form starts from what will be saved rather than what the COA shows.
     */
    editable?: {
      id: string;
      title: string;
      artist_name: string | null;
      creation_date: string | null;
      medium: string | null;
      dimensions: string | null;
      description: string | null;
      value: string | null;
      image_url: string | null;
    };
  }>;
  /**
   * Everyone in the show — credited artists plus the artist of every visible
   * work — with a profile link. `artists` stays the editable credit list.
   */
  showArtists: ShowArtist[];
};

export async function getExhibitionsForGallery(
  galleryId: string,
  options?: { ownerRoles?: Exhibition['owner_role'][]; publishedOnly?: boolean },
): Promise<Exhibition[]> {
  const client = asUntyped(getSupabaseServerClient());

  let query = asUntyped(client)
    .from('exhibitions')
    .select('*')
    .eq('gallery_id', galleryId)
    .order('start_date', { ascending: false });

  if (options?.ownerRoles?.length) {
    query = query.in('owner_role', options.ownerRoles);
  }

  if (options?.publishedOnly) {
    query = query.not('published_at', 'is', null);
  }

  const { data, error } = await query;

  if (error) {
    console.error('[Exhibitions] getExhibitionsForGallery failed', error);
    return [];
  }

  return data || [];
}

/**
 * Shows listed on one gallery / institution profile page: every show held at
 * it (exhibitions.gallery_profile_id), plus — on the account's default
 * profile only — the account's own gallery shows that never picked a venue.
 */
export async function getExhibitionsForGalleryProfile(
  galleryProfileId: string,
  options: {
    accountId: string;
    isDefaultProfile: boolean;
    ownerRoles: Exhibition['owner_role'][];
    publishedOnly?: boolean;
  },
): Promise<Exhibition[]> {
  const client = asUntyped(getSupabaseServerClient());

  let atVenue = client
    .from('exhibitions')
    .select('*')
    .eq('gallery_profile_id', galleryProfileId);
  if (options.publishedOnly) atVenue = atVenue.not('published_at', 'is', null);
  const { data: venueShows, error: venueErr } = await atVenue;
  if (venueErr) {
    console.error('[Exhibitions] getExhibitionsForGalleryProfile venue query failed', venueErr);
  }

  let legacy: Exhibition[] = [];
  if (options.isDefaultProfile) {
    let q = client
      .from('exhibitions')
      .select('*')
      .eq('gallery_id', options.accountId)
      .is('gallery_profile_id', null)
      .in('owner_role', options.ownerRoles);
    if (options.publishedOnly) q = q.not('published_at', 'is', null);
    const { data, error } = await q;
    if (error) {
      console.error('[Exhibitions] getExhibitionsForGalleryProfile legacy query failed', error);
    }
    legacy = (data ?? []) as Exhibition[];
  }

  const byId = new Map<string, Exhibition>();
  for (const ex of [...((venueShows ?? []) as Exhibition[]), ...legacy]) byId.set(ex.id, ex);
  return [...byId.values()].sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''));
}

/**
 * Exhibitions where this artist is credited (exhibition_artists) or has verified
 * COA artworks in the show (exhibition_artworks).
 *
 * Pass `excludeGalleryId` (the artist's own account ID) to suppress exhibitions
 * that the artist created in their own gallery capacity — those belong on the
 * gallery view, not the artist view.
 */
export async function getExhibitionsForArtistAccount(
  artistAccountId: string,
  options?: { artistProfileId?: string | null; excludeGalleryId?: string | null; publishedOnly?: boolean },
): Promise<Exhibition[]> {
  console.log('[Exhibitions] getExhibitionsForArtistAccount started', {
    artistAccountId,
    artistProfileId: options?.artistProfileId ?? null,
    excludeGalleryId: options?.excludeGalleryId ?? null,
  });

  const client = asUntyped(getSupabaseServerClient());
  const profileId = options?.artistProfileId ?? null;
  const excludeGalleryId = options?.excludeGalleryId ?? null;

  const byId = new Map<string, Exhibition>();

  // 1. Exhibitions where the artist is explicitly credited
  const { data: creditedRows, error: creditedErr } = await asUntyped(client)
    .from('exhibition_artists')
    .select(
      `
      exhibition_id,
      exhibitions!exhibition_artists_exhibition_id_fkey (
        id,
        gallery_id,
        title,
        description,
        start_date,
        end_date,
        location,
        image_url,
        owner_role,
        published_at,
        created_at,
        updated_at
      )
    `,
    )
    .eq('artist_account_id', artistAccountId);

  if (creditedErr) {
    console.error('[Exhibitions] getExhibitionsForArtistAccount exhibition_artists failed', creditedErr);
  }

  for (const row of creditedRows || []) {
    const ex = row.exhibitions as unknown as Exhibition | undefined;
    if (ex?.id) byId.set(ex.id, ex);
  }

  // 2. Exhibitions that contain COA artworks credited to this artist.
  // Only match by artist_account_id / artist_profile_id — not the legacy
  // account_id fallback — so gallery-uploaded artworks don't bleed through.
  // Also restrict to COA so COS artworks from the gallery don't pull in
  // gallery-owned exhibitions.
  const orParts: string[] = [`artist_account_id.eq.${artistAccountId}`];
  if (profileId) {
    orParts.push(`artist_profile_id.eq.${profileId}`);
  }

  const { data: artworkRows, error: artworkErr } = await asUntyped(client)
    .from('artworks')
    .select('id')
    .eq('status', 'verified')
    .eq('certificate_type', 'authenticity')
    .or(orParts.join(','));

  if (artworkErr) {
    console.error('[Exhibitions] getExhibitionsForArtistAccount artworks query failed', artworkErr);
  }

  const artworkIds = (artworkRows || []).map((a: { id: string }) => a.id).filter(Boolean);

  if (artworkIds.length > 0) {
    const { data: linkRows, error: linkErr } = await asUntyped(client)
      .from('exhibition_artworks')
      .select(
        `
        exhibition_id,
        exhibitions!exhibition_artworks_exhibition_id_fkey (
          id,
          gallery_id,
          title,
          description,
          start_date,
          end_date,
          location,
          image_url,
          owner_role,
          published_at,
          created_at,
          updated_at
        )
      `,
      )
      .eq('status', 'selected')
      .in('artwork_id', artworkIds);

    if (linkErr) {
      console.error('[Exhibitions] getExhibitionsForArtistAccount exhibition_artworks failed', linkErr);
    }

    for (const row of linkRows || []) {
      const ex = row.exhibitions as unknown as Exhibition | undefined;
      if (ex?.id) byId.set(ex.id, ex);
    }
  }

  // 3. Exhibitions this account created in artist mode.
  const { data: ownRows, error: ownErr } = await asUntyped(client)
    .from('exhibitions')
    .select('*')
    .eq('gallery_id', artistAccountId)
    .eq('owner_role', 'artist');

  if (ownErr) {
    console.error('[Exhibitions] getExhibitionsForArtistAccount own exhibitions failed', ownErr);
  }

  for (const ex of (ownRows || []) as Exhibition[]) {
    byId.set(ex.id, ex);
  }

  // Remove exhibitions this account created in gallery/institution mode
  // (those should only appear on the gallery profile view)
  let list = Array.from(byId.values());
  if (excludeGalleryId) {
    list = list.filter(
      (ex) => ex.gallery_id !== excludeGalleryId || ex.owner_role === 'artist',
    );
  }
  if (options?.publishedOnly) {
    list = list.filter((ex) => ex.published_at !== null);
  }
  list.sort((a, b) => new Date(b.start_date).getTime() - new Date(a.start_date).getTime());

  console.log('[Exhibitions] getExhibitionsForArtistAccount', {
    artistAccountId,
    excludeGalleryId,
    count: list.length,
  });

  return list;
}

export async function getExhibitionWithDetails(
  exhibitionId: string,
  options?: { viewerUserId?: string | null },
): Promise<ExhibitionWithDetails | null> {
  console.log('[Exhibitions] getExhibitionWithDetails started', { exhibitionId });
  const client = asUntyped(getSupabaseServerClient());

  // Get exhibition
  const { data: exhibition, error: exhibitionError } = await asUntyped(client)
    .from('exhibitions')
    .select('*')
    .eq('id', exhibitionId)
    .single();

  if (exhibitionError || !exhibition) {
    console.error('[Exhibitions] getExhibitionWithDetails: exhibition not found', exhibitionError);
    return null;
  }

  const viewerId = options?.viewerUserId ?? null;
  const canManage =
    !!viewerId && (await canManageExhibition(viewerId, exhibition.gallery_id));

  if (!exhibition.published_at && !canManage) {
    console.log('[Exhibitions] getExhibitionWithDetails: unpublished and viewer cannot manage', {
      exhibitionId,
    });
    return null;
  }

  const canSeeDraftListings = canManage;

  // Get artists
  const { data: artists } = await asUntyped(client)
    .from('exhibition_artists')
    .select(`
      artist_account_id,
      accounts!exhibition_artists_artist_account_id_fkey (
        id,
        name,
        picture_url
      )
    `)
    .eq('exhibition_id', exhibitionId);
  // The managers' arrangement first, then works added since, oldest first.
  let { data: artworkLinks, error: linksError } = await asUntyped(client)
    .from('exhibition_artworks')
    .select('artwork_id, exhibition_id, status, cos_artwork_id, position')
    .eq('exhibition_id', exhibitionId)
    .order('position', { ascending: true, nullsFirst: false })
    .order('created_at', { ascending: true });

  if (linksError) {
    // Before the position column exists (migration not yet applied).
    console.error('[Exhibitions] getExhibitionWithDetails: ordered links fetch failed, retrying', linksError);
    const fallback = await asUntyped(client)
      .from('exhibition_artworks')
      .select('artwork_id, exhibition_id, status, cos_artwork_id')
      .eq('exhibition_id', exhibitionId)
      .order('created_at', { ascending: true });
    artworkLinks = (fallback.data ?? null) as typeof artworkLinks;
    linksError = fallback.error;
  }

  if (linksError) {
    console.error('[Exhibitions] getExhibitionWithDetails: artwork links fetch failed', linksError);
  }

  // Submissions awaiting review (or declined) live in the organiser's review panel.
  const linkedArtworkIds = (artworkLinks || [])
    .filter((l: { status?: string }) => isShownInExhibition(l.status))
    .map((l: { artwork_id: string }) => l.artwork_id)
    .filter(Boolean);
  const linkOrder = new Map<string, number>(linkedArtworkIds.map((id: string, i: number) => [id, i]));

  let rawArtworkRows: Array<Record<string, unknown>> = [];
  if (linkedArtworkIds.length > 0) {
    const { data: rows, error: artworksError } = await asUntyped(client)
      .from('artworks')
      .select(`
        id,
        title,
        artist_name,
        artist_account_id,
        artist_profile_id,
        description,
        image_url,
        status,
        is_public,
        dimensions,
        medium,
        creation_date,
        edition,
        certificate_number,
        owned_by,
        owned_by_is_public,
        credit_line,
        accession_number,
        image_dimensions,
        image_dimensions_label,
        value,
        value_is_public,
        metadata,
        certificate_type,
        source_artwork_id,
        is_sold,
        sold_at,
        account_id,
        gallery_profile_id
      `)
      .in('id', linkedArtworkIds);

    if (artworksError) {
      console.error('[Exhibitions] getExhibitionWithDetails: artworks fetch failed', artworksError);
    }
    rawArtworkRows = rows || [];
  }

  console.log('[Exhibitions] raw artwork artist_names', rawArtworkRows.slice(0, 10).map((a) => ({
    id: a.id,
    title: a.title,
    artist_name: a.artist_name,
    artist_account_id: a.artist_account_id,
    artist_profile_id: a.artist_profile_id,
  })));

  // Resolve artist names from linked accounts / profiles when artist_name is empty
  const missingNameAccountIds = Array.from(
    new Set(
      rawArtworkRows
        .filter((a) => !String(a.artist_name ?? '').trim() && a.artist_account_id)
        .map((a) => a.artist_account_id as string),
    ),
  );
  const missingNameProfileIds = Array.from(
    new Set(
      rawArtworkRows
        .filter((a) => !String(a.artist_name ?? '').trim() && a.artist_profile_id)
        .map((a) => a.artist_profile_id as string),
    ),
  );

  const accountNameMap = new Map<string, string>();
  if (missingNameAccountIds.length > 0) {
    console.log('[Exhibitions] resolving artist names from accounts', { count: missingNameAccountIds.length });
    const { data: accountRows, error: accountErr } = await asUntyped(client)
      .from('accounts')
      .select('id, name')
      .in('id', missingNameAccountIds);
    if (accountErr) {
      console.error('[Exhibitions] failed to resolve artist account names', accountErr);
    }
    for (const row of accountRows || []) {
      if (row.id && row.name) accountNameMap.set(row.id, row.name);
    }
    console.log('[Exhibitions] resolved artist account names', { resolved: accountNameMap.size });
  }

  const profileNameMap = new Map<string, string>();
  if (missingNameProfileIds.length > 0) {
    console.log('[Exhibitions] resolving artist names from profiles', { count: missingNameProfileIds.length });
    const { data: profileRows, error: profileErr } = await asUntyped(client)
      .from('user_profiles')
      .select('id, name')
      .in('id', missingNameProfileIds);
    if (profileErr) {
      console.error('[Exhibitions] failed to resolve artist profile names', profileErr);
    }
    for (const row of profileRows || []) {
      if (row.id && row.name) profileNameMap.set(row.id, row.name);
    }
    console.log('[Exhibitions] resolved artist profile names', { resolved: profileNameMap.size });
  }

  // A work linked through both the artist's COA and the Certificate of Show
  // issued from it is listed once, as the COA.
  const { rows: visibleArtworkRows, foldedInto } = preferArtistCoa(
    rawArtworkRows
      .filter((row) => {
        if (row.status === 'verified') return true;
        if (canSeeDraftListings && row.status === 'draft') return true;
        return false;
      })
      .map((row) => ({
        ...row,
        id: row.id as string,
        certificate_type: (row.certificate_type as string | null) ?? null,
        source_artwork_id: (row.source_artwork_id as string | null) ?? null,
      }) as Record<string, unknown> & { id: string }),
    (artworkLinks || []).filter((l: { status?: string }) => isShownInExhibition(l.status)),
  );

  const mappedArtworks = [...visibleArtworkRows, ...rawArtworkRows.filter((r) => foldedInto.has(r.id as string))]
    .sort((a, b) => (linkOrder.get(a.id as string) ?? 0) - (linkOrder.get(b.id as string) ?? 0))
    .map((a) => {
      const meta =
        a.metadata && typeof a.metadata === 'object' ? (a.metadata as Record<string, unknown>) : {};
      // The work's value is its price everywhere. Value is private unless the
      // owner made it public, so only the exhibition's managers see a private
      // one. Older checklist uploads kept the price in metadata instead.
      const artworkValue =
        typeof a.value === 'string' && a.value.trim() ? a.value.trim() : null;
      const legacyListPrice =
        typeof meta.exhibition_list_price === 'string' && meta.exhibition_list_price.trim()
          ? meta.exhibition_list_price.trim()
          : null;
      const listPrice =
        artworkValue && (a.value_is_public === true || canSeeDraftListings)
          ? artworkValue
          : legacyListPrice;
      const rawArtistName =
        typeof a.artist_name === 'string' && a.artist_name.trim() ? a.artist_name.trim() : null;
      const resolvedArtistName =
        rawArtistName ??
        (a.artist_account_id ? (accountNameMap.get(a.artist_account_id as string) ?? null) : null) ??
        (a.artist_profile_id ? (profileNameMap.get(a.artist_profile_id as string) ?? null) : null);
      return {
        id: a.id as string,
        title: a.title as string,
        artist_name: resolvedArtistName,
        description: (a.description as string | null) ?? null,
        image_url: a.image_url as string | null,
        dimensions: (a.dimensions as string | null) ?? null,
        medium: (a.medium as string | null) ?? null,
        creation_date: (a.creation_date as string | null) ?? null,
        edition: (a.edition as string | null) ?? null,
        certificate_number: (a.certificate_number as string | null) ?? null,
        credit_line: formatCreditLine({
          creditLine: a.credit_line as string | null,
          ownedBy: a.owned_by as string | null,
          ownedByIsPublic: a.owned_by_is_public === true,
          accessionNumber: a.accession_number as string | null,
        }),
        image_dimensions: (a.image_dimensions as string | null) ?? null,
        image_dimensions_label: (a.image_dimensions_label as string | null) ?? null,
        listPriceDisplay: listPrice,
        isSold: Boolean(a.is_sold || a.sold_at),
        status: a.status as string,
        cosId: undefined as string | undefined,
        editable: undefined as ExhibitionWithDetails['artworks'][number]['editable'],
      };
    });

  // A gallery checklist price may sit on the COS; the COA shown in its place keeps it.
  const mappedById = new Map(mappedArtworks.map((a) => [a.id, a]));
  for (const [foldedId, coaId] of foldedInto) {
    const coa = mappedById.get(coaId);
    const folded = mappedById.get(foldedId);
    if (coa && folded && !coa.listPriceDisplay) coa.listPriceDisplay = folded.listPriceDisplay;
    // Sold through the show's COS, or by the artist on their COA: either way it's sold.
    if (coa && folded && (coa.isSold || folded.isSold)) coa.isSold = folded.isSold = true;
    const foldedRow = rawArtworkRows.find((r) => r.id === foldedId);
    if (coa && folded && foldedRow?.certificate_type === CERTIFICATE_TYPES.SHOW) {
      // The show's own photo of the work, set on its Certificate of Show.
      if (folded.image_url) coa.image_url = folded.image_url;
      if (canSeeDraftListings && !coa.cosId) coa.cosId = foldedId;
    }
  }
  const filteredArtworks = mappedArtworks.filter((a) => !foldedInto.has(a.id));

  // Which works the viewer can edit from the show, and from which record.
  if (canManage && viewerId) {
    const rowById = new Map(rawArtworkRows.map((r) => [r.id as string, r]));
    const permissionCache = new Map<string, Promise<boolean>>();
    await Promise.all(
      filteredArtworks.map(async (a) => {
        const editId = a.cosId ?? a.id;
        const row = rowById.get(editId);
        const source = mappedById.get(editId);
        if (!row || !source) return;
        const accountId = row.account_id as string;
        const galleryProfileId = (row.gallery_profile_id as string | null) ?? undefined;
        const key = `${accountId}:${galleryProfileId ?? ''}`;
        if (!permissionCache.has(key)) {
          permissionCache.set(
            key,
            canEditGalleryArtworks(viewerId, { account_id: accountId, gallery_profile_id: galleryProfileId }).catch(
              (err) => {
                console.error('[Exhibitions] edit permission check failed', { editId, err });
                return false;
              },
            ),
          );
        }
        if (!(await permissionCache.get(key))) return;
        const rawValue = typeof row.value === 'string' && row.value.trim() ? row.value.trim() : null;
        a.editable = {
          id: editId,
          title: source.title,
          artist_name: source.artist_name,
          creation_date: source.creation_date,
          medium: source.medium,
          dimensions: source.dimensions,
          description: source.description,
          value: rawValue ?? source.listPriceDisplay,
          image_url: source.image_url,
        };
      }),
    );
  }

  const withArtistName = filteredArtworks.filter((a) => Boolean(a.artist_name?.trim())).length;
  const missingArtistName = filteredArtworks.length - withArtistName;
  console.log('[Exhibitions] getExhibitionWithDetails completed', {
    exhibitionId,
    linkedCount: linkedArtworkIds.length,
    visibleCount: filteredArtworks.length,
    withArtistName,
    missingArtistName,
    canSeeDraftListings,
  });

  const creditedArtists = (artists || [])
    .filter((ea: any) => ea.accounts)
    .map((ea: any) => ({
      id: ea.accounts.id as string,
      name: ea.accounts.name as string,
      picture_url: (ea.accounts.picture_url as string | null) ?? null,
    }));

  const showArtists = await resolveShowArtists(
    client,
    creditedArtists,
    visibleArtworkRows.map((a) => ({
      artist_name: (a.artist_name as string | null) ?? null,
      artist_account_id: (a.artist_account_id as string | null) ?? null,
      artist_profile_id: (a.artist_profile_id as string | null) ?? null,
    })),
  );

  let venue: ExhibitionVenue | null = null;
  if (exhibition.gallery_profile_id) {
    const { data: venueRow, error: venueErr } = await asUntyped(client)
      .from('user_profiles')
      .select('id, name, role, user_id, address, is_active')
      .eq('id', exhibition.gallery_profile_id)
      .maybeSingle();
    if (venueErr) {
      console.error('[Exhibitions] getExhibitionWithDetails: venue lookup failed', venueErr);
    }
    if (venueRow?.is_active) {
      venue = {
        id: venueRow.id as string,
        name: venueRow.name as string,
        role: venueRow.role as string,
        userId: venueRow.user_id as string,
        address: (venueRow.address as string | null) ?? null,
      };
    }
  }

  return {
    ...exhibition,
    venue,
    venue_name: venue?.name ?? null,
    artists: creditedArtists,
    artworks: filteredArtworks,
    showArtists,
  };
}

