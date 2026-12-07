import { asUntyped } from '~/lib/supabase-untyped';
import { CertificateBuyBox } from '~/app/cart/_components/certificate-buy-box';
import { findCertificateOffer } from '~/lib/exhibition-sales/certificate-offer';
import { computeScanStats, stripScanDetails } from '~/lib/scan-stats';
import { loadOneCertificateViewStats } from '~/lib/load-view-stats';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { CertificateOfAuthenticity } from './_components/certificate-of-authenticity';
import { CertificateViralCta } from '~/components/certificate-viral-cta';
import { VoidedCertificateNotice } from './_components/voided-certificate-notice';
import { getUserProfileByRole } from '~/app/profiles/_actions/get-user-profiles';
import { canEditGalleryArtworks, canManageGallery } from '~/app/profiles/_actions/gallery-members';
import { signaturePublicUrl } from '~/lib/signatures';
import { CERTIFICATE_TYPES, getCertificateTypeLabel, getUserRole, isTeamProfileRole, USER_ROLES } from '~/lib/user-roles';
import { collectionOwnerName } from '~/lib/managed-collections';

import { getArtworkExhibitions } from './_actions/get-artwork-exhibition';
import { canSellArtwork } from '~/lib/sales/can-sell-artwork';
import { sanitizePublications } from '~/lib/valuation/provenance-value';
import { getChainArtworkIds } from '~/lib/provenance/chain';
import { loadChainCertificates } from '~/lib/provenance/load-chain-certificates';
import { loadChainProvenanceValues } from '~/lib/valuation/load-chain-provenance-values';
import type { ArtworkAttachmentRow } from './_components/upload-attachments-dialog';
import type { ProvenanceValuation } from './_components/provenance-valuation-block';
import appConfig from '~/config/app.config';
import { safeJsonLd } from '~/lib/safe-json-ld';
import { getBlockedUserIds, isOwnedByBlocked } from '~/lib/moderation/blocks';
import { BlockedContentNotice, ContentSafetyMenu } from '~/components/moderation/content-safety-menu';
import { CertificateViewRecorder } from './_components/certificate-view-recorder';
import { formatNumber, parseDimensions } from '~/lib/dimensions';
import { aiTrainingRobots } from '~/lib/rights';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const client = asUntyped(getSupabaseServerClient());

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- artworks table not fully typed on client
  const { data: artwork } = await asUntyped(client)
    .from('artworks')
    .select('title, artist_name, image_url, status, certificate_type, ai_training_opt_out')
    .eq('id', id)
    .single();

  const certLabel = getCertificateTypeLabel(
    (artwork?.certificate_type as string) || CERTIFICATE_TYPES.AUTHENTICITY,
  );

  const title = artwork?.title
    ? `${artwork.title}${artwork.artist_name ? ` by ${artwork.artist_name}` : ''} — ${certLabel} | Provenance`
    : `${certLabel} | Provenance`;

  const description = artwork?.artist_name
    ? `${certLabel} for "${artwork.title}" by ${artwork.artist_name}. Verified on Provenance.`
    : artwork?.title
    ? `${certLabel} for "${artwork.title}". Verified on Provenance.`
    : `Verified ${certLabel.toLowerCase()} on Provenance.`;

  const images = artwork?.image_url
    ? [{ url: artwork.image_url, width: 1200, height: 630, alt: artwork.title ?? 'Artwork' }]
    : [];

  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
      images,
    },
    twitter: {
      card: images.length ? 'summary_large_image' : 'summary',
      title,
      description,
      images: images.map((i) => i.url),
    },
    // Asks crawlers not to train AI on this page or its images (opt-out by default).
    ...(aiTrainingRobots(artwork?.ai_training_opt_out as boolean | null | undefined)
      ? { other: { robots: aiTrainingRobots(artwork?.ai_training_opt_out as boolean | null | undefined)! } }
      : {}),
  };
}

export default async function CertificatePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  console.log('[v0] [Certificate] Page loading for artwork ID:', id);
  
  const resolvedSearchParams = await searchParams;
  const showVerifyCta = resolvedSearchParams?.verify === '1';
  const client = asUntyped(getSupabaseServerClient());
  const { data: { user } } = await client.auth.getUser();
  console.log('[v0] [Certificate] User authenticated:', !!user, user?.id ? `(${user.id.slice(0, 8)}...)` : '');

  // Fetch artwork - allow public access for verified artworks
  // Authenticated users can also see their own artworks
  // Only select the columns we need for better performance
  let artwork;
  let error;

  if (user) {
    // Authenticated users can see their own artworks or verified artworks
    const { data, error: err } = await asUntyped(client)
      .from('artworks')
      .select(`
        id,
        account_id,
        title,
        description,
        artist_name,
        artist_account_id,
        artist_profile_id,
        creation_date,
        medium,
        dimensions,
        dimensions_source,
        classification,
        credit_line,
        accession_number,
        acquisition_method,
        acquisition_date,
        acquisition_source,
        acquisition_source_is_public,
        copyright_holder,
        copyright_year,
        rights_status,
        ai_training_opt_out,
        image_dimensions,
        image_dimensions_label,
        signature_path,
        signed_by_name,
        signed_at,
        certificate_issued_at,
        image_url,
        original_image_url,
        certificate_number,
        created_at,
        former_owners,
        auction_history,
        exhibition_history,
        historic_context,
        celebrity_notes,
        value,
        value_is_public,
        edition,
        production_location,
        owned_by,
        owned_by_is_public,
        sold_by,
        sold_by_is_public,
        is_sold,
        sold_at,
        sold_price_cents,
        sold_currency,
        is_public,
        metadata,
        status,
        certificate_status,
        voided_at,
        void_reason,
        certificate_type,
        gallery_profile_id,
        provenance_history
      `)
      .eq('id', id)
      .single();

    // Non-verified works (drafts) are visible to their owner and the
    // gallery / institution team; everyone else only sees verified ones.
    if (
      data &&
      data.status !== 'verified' &&
      !(await canEditGalleryArtworks(user.id, {
        account_id: data.account_id,
        gallery_profile_id: data.gallery_profile_id ?? undefined,
      }))
    ) {
      artwork = null;
    } else {
      artwork = data;
    }
    error = err;
  } else {
    // Anonymous users can only see verified artworks
    const { data, error: err } = await asUntyped(client)
      .from('artworks')
      .select(`
        id,
        account_id,
        title,
        description,
        artist_name,
        artist_account_id,
        artist_profile_id,
        creation_date,
        medium,
        dimensions,
        dimensions_source,
        classification,
        credit_line,
        accession_number,
        acquisition_method,
        acquisition_date,
        acquisition_source,
        acquisition_source_is_public,
        copyright_holder,
        copyright_year,
        rights_status,
        ai_training_opt_out,
        image_dimensions,
        image_dimensions_label,
        signature_path,
        signed_by_name,
        signed_at,
        certificate_issued_at,
        image_url,
        original_image_url,
        certificate_number,
        created_at,
        former_owners,
        auction_history,
        exhibition_history,
        historic_context,
        celebrity_notes,
        value,
        value_is_public,
        edition,
        production_location,
        owned_by,
        owned_by_is_public,
        sold_by,
        sold_by_is_public,
        is_sold,
        sold_at,
        sold_price_cents,
        sold_currency,
        is_public,
        metadata,
        status,
        certificate_status,
        voided_at,
        void_reason,
        certificate_type,
        gallery_profile_id,
        provenance_history
      `)
      .eq('id', id)
      .eq('status', 'verified')
      .single();
    
    artwork = data;
    error = err;
  }

  if (error || !artwork) {
    // A voided certificate still answers its QR code: say it is void rather
    // than bouncing the visitor, so an old printout can't pass as current.
    const { data: voided } = await asUntyped(getSupabaseServerAdminClient())
      .from('artworks')
      .select('title, artist_name, certificate_number, certificate_type, voided_at')
      .eq('id', id)
      .eq('status', 'voided')
      .maybeSingle();
    if (voided) {
      return <VoidedCertificateNotice certificate={voided} />;
    }
    console.log('[v0] [Certificate] Redirecting to /artworks - error:', error?.message || 'No error', '| artwork found:', !!artwork);
    if (error) {
      console.log('[v0] [Certificate] Full error:', JSON.stringify(error, null, 2));
    }
    redirect('/artworks');
  }
  console.log('[v0] [Certificate] Artwork found:', artwork.id, artwork.title, '| status:', artwork.status, '| is_public:', artwork.is_public, '| account_id:', artwork.account_id?.slice(0, 8) + '...');

  // Check if the current user is the owner
  const isOwner = !!(user && artwork.account_id === user.id);

  let canEditCertificate = false;
  if (user) {
    try {
      canEditCertificate = await canEditGalleryArtworks(user.id, {
        account_id: artwork.account_id,
        gallery_profile_id: artwork.gallery_profile_id ?? undefined,
      });
    } catch (e) {
      console.error('[Certificate] canEditGalleryArtworks failed', e);
    }
  }

  // Same rule the sale / Certificate of Ownership actions enforce: holder, their
  // team, or a manager of a show that hung any certificate of this work.
  let canSell = isOwner || canEditCertificate;
  if (user && !canSell) {
    try {
      canSell = await canSellArtwork(user.id, artwork);
    } catch (e) {
      console.error('[Certificate] canSellArtwork failed', e);
    }
  }

  let attachments: ArtworkAttachmentRow[] = [];
  if (artwork?.id) {
    const { data: attRows, error: attErr } = await asUntyped(client)
      .from('artwork_attachments')
      .select('id, file_url, file_name, file_type, created_at')
      .eq('artwork_id', artwork.id)
      .order('created_at', { ascending: true });
    if (attErr) {
      console.error('[Certificate] artwork_attachments query failed', attErr);
    } else {
      attachments = (attRows ?? []).map(
        (a: { id: string; file_url: string; file_name: string; file_type: string; label?: string | null; is_public?: boolean; created_at: string }) => ({
          id: a.id,
          file_url: a.file_url,
          file_name: a.file_name,
          file_type: (a.file_type === 'document' ? 'document' : 'image') as 'image' | 'document',
          label: a.label ?? null,
          is_public: a.is_public ?? true,
          created_at: a.created_at,
        }),
      );
    }
  }

  let canRequestProvenanceAsGallery = false;
  if (user && (artwork.certificate_type === CERTIFICATE_TYPES.SHOW || artwork.certificate_type === CERTIFICATE_TYPES.RECORD) && artwork.gallery_profile_id) {
    try {
      canRequestProvenanceAsGallery = await canManageGallery(
        user.id,
        artwork.gallery_profile_id as string,
      );
    } catch (e) {
      console.error('[Certificate] canManageGallery check failed', e);
    }
  }
  const canRequestProvenance = isOwner || canRequestProvenanceAsGallery;
  
  // Get creator account info and check admin status in parallel
  let creatorInfo: { name: string; role: string | null; profileId?: string; slug?: string; accountId?: string } | null = null;
  let userIsAdmin = false;
  
  try {
    // Fetch creator account info (needed for all users)
    const creatorAccountPromise = client
      .from('accounts')
      .select('name, public_data')
      .eq('id', artwork.account_id)
      .single();
    
    // Fetch current user's account for admin check (only if user is logged in)
    const currentUserAccountPromise = user 
      ? client
          .from('accounts')
          .select('public_data')
          .eq('id', user.id)
          .single()
      : Promise.resolve({ data: null, error: null });
    
    // Execute both queries in parallel
    const [creatorAccountResult, currentUserAccountResult] = await Promise.all([
      creatorAccountPromise,
      currentUserAccountPromise,
    ]);
    
    // Process creator info
    if (creatorAccountResult.data) {
      const creatorRole = getUserRole(creatorAccountResult.data.public_data as Record<string, unknown>);
      
      // For galleries, fetch the gallery profile name instead of account name
      let creatorName = creatorAccountResult.data.name;
      let profileId: string | null = null;
      let slug: string | null = null;
      let presentedRole: string | null = creatorRole;
      let profileAccountId: string = artwork.account_id;

      // Posted under a gallery / institution profile (possibly by a team member): credit that
      // profile, whatever mode the posting account is in now.
      let postedUnderTeamProfile = false;
      if (artwork.gallery_profile_id) {
        const { data: teamProfile } = await client
          .from('user_profiles')
          .select('id, user_id, name, role, slug')
          .eq('id', artwork.gallery_profile_id)
          .maybeSingle();
        if (teamProfile && isTeamProfileRole(teamProfile.role)) {
          postedUnderTeamProfile = true;
          creatorName = teamProfile.name || creatorName;
          profileId = teamProfile.id;
          slug = teamProfile.slug || null;
          presentedRole = teamProfile.role;
          profileAccountId = teamProfile.user_id || artwork.account_id;
        }
      }

      if (!postedUnderTeamProfile && isTeamProfileRole(creatorRole)) {
        // First, try to find a profile with a specific name (like "FL!GHT")
        // Search for profiles that might be the primary gallery profile
        const { data: profilesByName } = await client
          .from('user_profiles')
          .select('*')
          .eq('user_id', artwork.account_id)
          .eq('role', creatorRole)
          .eq('is_active', true)
          .order('name', { ascending: true }); // Order by name to get consistent results
        
        let galleryProfile = null;
        
        // If there are multiple profiles, prefer one that doesn't match the account name
        // (this helps find the gallery profile like "FL!GHT" vs account name "Timothy Lefkowitz")
        if (profilesByName && profilesByName.length > 0) {
          // First, try to find a profile that doesn't match the account name
          galleryProfile = profilesByName.find(
            (p) => p.name.toLowerCase() !== creatorAccountResult.data.name.toLowerCase()
          );
          // If not found, use the first one
          if (!galleryProfile) {
            galleryProfile = profilesByName[0];
          }
        } else {
          // Fallback to getUserProfileByRole if direct query doesn't work
          galleryProfile = await getUserProfileByRole(artwork.account_id, creatorRole);
        }
        
        if (galleryProfile) {
          // Always use gallery profile name if profile exists, even if name is same as account
          creatorName = galleryProfile.name || creatorAccountResult.data.name;
          profileId = galleryProfile.id;
          slug = galleryProfile.slug || null;
        }
      }

      // Posted into a collector profile (e.g. a collection managed for someone else): the owner
      // named on the certificate is that profile, not the account that posted it.
      if (artwork.gallery_profile_id && !postedUnderTeamProfile) {
        const { data: postedProfile } = await client
          .from('user_profiles')
          .select('name, role, managed_for_name')
          .eq('id', artwork.gallery_profile_id)
          .maybeSingle();
        if (postedProfile?.role === USER_ROLES.COLLECTOR) {
          creatorName = collectionOwnerName(postedProfile) || creatorName;
        }
      }

      creatorInfo = {
        name: creatorName,
        role: presentedRole,
        profileId: profileId || undefined,
        slug: slug || undefined,
        accountId: profileAccountId,
      };
    }
    
    // Check admin status
    if (currentUserAccountResult.data?.public_data) {
      const publicData = currentUserAccountResult.data.public_data as Record<string, unknown>;
      userIsAdmin = publicData.admin === true;
    }
  } catch (error) {
    console.error('Error fetching account info:', error);
  }

  // Guideline 1.2: hide content from users the viewer has blocked.
  const blockedIds = await getBlockedUserIds(user?.id);
  if (!isOwner && isOwnedByBlocked(blockedIds, artwork.account_id, artwork.artist_account_id)) {
    const blockedOwner = blockedIds.has(artwork.account_id) ? artwork.account_id : artwork.artist_account_id;
    return <BlockedContentNotice ownerId={blockedOwner} ownerName={blockedOwner === artwork.account_id ? creatorInfo?.name : artwork.artist_name} />;
  }

  // Every show this artwork has been in, newest first; the edit dialog takes the latest.
  const exhibitions = await getArtworkExhibitions(artwork.id);

  // Separate query so certificates still load if the publications column is missing.
  let publications: ReturnType<typeof sanitizePublications> = [];
  {
    const { data: pubRow, error: pubError } = await asUntyped(client)
      .from('artworks')
      .select('publications')
      .eq('id', artwork.id)
      .maybeSingle();
    if (pubError) console.error('[Certificate] publications fetch failed', pubError.message);
    else publications = sanitizePublications(pubRow?.publications);
  }
  const exhibition = exhibitions[0] ?? null;

  // Opened from an exhibition (?exhibition=<id>): offer a way straight back to it.
  const fromExhibitionParam = resolvedSearchParams?.exhibition;
  const fromExhibitionId =
    user && typeof fromExhibitionParam === 'string' && /^[0-9a-f-]{36}$/i.test(fromExhibitionParam)
      ? fromExhibitionParam
      : null;
  const backToExhibition = fromExhibitionId
    ? {
        id: fromExhibitionId,
        title: exhibitions.find((ex) => ex.id === fromExhibitionId)?.title ?? null,
      }
    : null;

  // A Certificate of Show issued for a curator-run show (owner mode `artist`) is stamped
  // with the posting account's gallery profile; credit the curator instead. Judge by the
  // show the certificate was issued for (metadata.exhibition_id, else the poster's earliest
  // show), so a gallery certificate later added to a curator show still credits the gallery.
  if (creatorInfo && artwork.certificate_type === CERTIFICATE_TYPES.SHOW) {
    const metadataExhibitionId = (artwork.metadata as Record<string, unknown> | null)?.exhibition_id;
    const postersShows = exhibitions.filter((ex) => ex.gallery?.id === artwork.account_id);
    const issuingShow =
      postersShows.find((ex) => ex.id === metadataExhibitionId) ?? postersShows.at(-1) ?? null;
    const curatorShow = issuingShow?.owner_role === USER_ROLES.ARTIST ? issuingShow : null;
    if (curatorShow) {
      creatorInfo = {
        name: curatorShow.curator || curatorShow.gallery?.name || creatorInfo.name,
        role: 'curator',
        accountId: artwork.account_id,
      };
    }
  }

  const certificateType = artwork.certificate_type || 'authenticity';

  // A provenance record can be upgraded to the certificate its poster issues:
  // a Certificate of Show (gallery/institution team) or a Certificate of
  // Authenticity (the artist themself). An unsigned COA can be signed by its artist.
  const isArtistOfWork = !!(
    user &&
    (artwork.artist_account_id === user.id ||
      (!artwork.gallery_profile_id && !artwork.artist_account_id && artwork.account_id === user.id))
  );
  let issuableCertificate: 'show' | 'authenticity' | null = null;
  if (user && certificateType === 'record' && artwork.status !== 'voided') {
    if (artwork.gallery_profile_id && (isOwner || canEditCertificate)) issuableCertificate = 'show';
    else if (isArtistOfWork) issuableCertificate = 'authenticity';
  }
  const canSignCertificate =
    certificateType === 'authenticity' && isArtistOfWork && !artwork.signature_path;
  const signatureUrl = signaturePublicUrl(artwork.signature_path);

  // Latest provenance valuation (public for non-owners, latest for owners).
  let latestValuation: ProvenanceValuation | null = null;
  try {
    const admin = asUntyped(getSupabaseServerAdminClient());
    let query = asUntyped(admin)
      .from('artwork_valuations')
      .select(
        'id, artwork_id, generated_at, engine_version, llm_model, estimated_value_cents, confidence_low_cents, confidence_high_cents, cultural_importance_score, liquidity_score, forgery_risk_score, rarity_index, former_owners_count, notable_collectors_count, museum_count, exhibition_count, scholarly_citations_count, artist_market_cap_cents, auction_history_summary, market_signals, narrative, is_public',
      )
      .eq('artwork_id', artwork.id)
      .order('generated_at', { ascending: false })
      .limit(1);
    if (!isOwner && !canEditCertificate) {
      query = query.eq('is_public', true);
    }
    const { data: valuationRows, error: valuationError } = await query;
    if (valuationError) {
      console.error('[Certificate] artwork_valuations fetch failed', valuationError);
    } else if (Array.isArray(valuationRows) && valuationRows.length > 0) {
      latestValuation = valuationRows[0] as ProvenanceValuation;
    }
  } catch (err) {
    console.error('[Certificate] artwork_valuations fetch exception', err);
  }

  // Provenance Value is one figure per work: every certificate in the chain
  // (CoA, CoS, CoO) shares its shows, publications and sales.
  const chainAdmin = getSupabaseServerAdminClient();
  const chainIds = getChainArtworkIds(chainAdmin, artwork.id)
    .then(({ ids }) => ids)
    .catch((err) => {
      console.error('[Certificate] chain ids fetch failed', err);
      return [artwork.id];
    });
  const [provenanceValues, chainShows, linkedCertificates] = await Promise.all([
    loadChainProvenanceValues(asUntyped(chainAdmin), [artwork.id]),
    chainIds
      .then((ids) =>
        Promise.all(ids.filter((id) => id !== artwork.id).map((id) => getArtworkExhibitions(id))),
      )
      .catch((err) => {
        console.error('[Certificate] chain exhibitions fetch failed', err);
        return [] as Awaited<ReturnType<typeof getArtworkExhibitions>>[];
      }),
    // Every CoA / CoS / CoO issued for this work, listed in each one's Provenance.
    chainIds.then((ids) => loadChainCertificates(chainAdmin, ids, artwork.id)),
  ]);
  const provenanceValue = provenanceValues.get(artwork.id) ?? null;
  // The shows of every linked certificate, so a CoO lists where the work hung.
  const chainExhibitions = [...exhibitions];
  for (const ex of chainShows.flat()) {
    if (!chainExhibitions.some((e) => e.id === ex.id)) chainExhibitions.push(ex);
  }
  chainExhibitions.sort((a, b) => (b.start_date || '').localeCompare(a.start_date || ''));

  const pageUrl = new URL(`/artworks/${artwork.id}/certificate`, appConfig.url).href;
  const artworkJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'VisualArtwork',
    name: artwork.title,
    url: pageUrl,
    ...(artwork.artist_name ? { creator: { '@type': 'Person', name: artwork.artist_name } } : {}),
    ...(artwork.creation_date ? { dateCreated: artwork.creation_date } : {}),
    ...(artwork.medium ? { artMedium: artwork.medium } : {}),
    ...dimensionsJsonLd(artwork.dimensions),
    ...(artwork.description ? { description: artwork.description } : {}),
    ...(artwork.image_url ? { image: artwork.image_url } : {}),
    ...(artwork.certificate_number ? { identifier: String(artwork.certificate_number) } : {}),
    ...(artwork.production_location ? { locationCreated: { '@type': 'Place', name: artwork.production_location } } : {}),
    isPartOf: { '@type': 'WebSite', name: 'Provenance', url: appConfig.url },
  };

  // Buy / Add to cart when the work can be bought online, through a show or its holder's shop.
  const offer =
    artwork.status === 'verified'
      ? await chainIds
          .then((ids) => findCertificateOffer(asUntyped(chainAdmin), artwork.id, ids))
          .catch((err) => {
            console.error('[Certificate] offer lookup failed', { artworkId: artwork.id, err });
            return null;
          })
      : null;

  const viewStats = await loadOneCertificateViewStats(artwork.id).catch((err) => {
    console.error('[Certificate] view stats failed', { artworkId: artwork.id, err });
    return undefined;
  });

  return (
    <>
      <script
        key="ld:artwork"
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(artworkJsonLd) }}
      />
      {!isOwner && (
        <div className="container mx-auto max-w-5xl px-4 pt-3 flex justify-end">
          <ContentSafetyMenu
            targetType="artwork"
            targetId={artwork.id}
            ownerId={artwork.account_id}
            ownerName={creatorInfo?.name}
            currentUserId={user?.id ?? null}
          />
        </div>
      )}
      {backToExhibition && (
        <div className="border-b border-wine/10">
          <div className="container mx-auto max-w-5xl px-4">
            <Link
              href={`/exhibitions/${backToExhibition.id}`}
              className="inline-flex min-h-11 items-center gap-1.5 font-serif text-sm text-wine hover:text-wine/80"
            >
              <ChevronLeft className="h-4 w-4 shrink-0" />
              <span className="truncate">
                Back to {backToExhibition.title ? backToExhibition.title : 'exhibition'}
              </span>
            </Link>
          </div>
        </div>
      )}
      <CertificateViewRecorder artworkId={artwork.id} />
      {offer && (
        <CertificateBuyBox
          artworkId={offer.artworkId}
          exhibitionId={offer.exhibitionId}
          exhibitionTitle={offer.exhibitionTitle}
          priceCents={offer.priceCents}
          currency={offer.currency}
          held={offer.held}
          preview={isOwner || canSell}
          signInHref={
            offer.requiresAccount && !user
              ? `/auth/sign-in?next=${encodeURIComponent(`/artworks/${artwork.id}/certificate`)}`
              : null
          }
        />
      )}
      <CertificateOfAuthenticity 
        // Scan dates and places are for the owner and admins; everyone gets the counts.
        artwork={isOwner || userIsAdmin ? artwork : { ...artwork, metadata: stripScanDetails(artwork.metadata) }}
        scanStats={computeScanStats(artwork.metadata)}
        viewStats={viewStats}
        isOwner={isOwner} 
        canEditCertificate={canEditCertificate}
        canSell={canSell}
        canRequestProvenance={canRequestProvenance}
        isAdmin={userIsAdmin}
        creatorInfo={creatorInfo}
        exhibition={exhibition}
        exhibitions={chainExhibitions}
        showVerifyCta={showVerifyCta}
        certificateStatus={artwork.certificate_status ?? null}
        certificateType={certificateType}
        attachments={attachments}
        valuation={latestValuation}
        publications={publications}
        provenanceValue={provenanceValue}
        linkedCertificates={linkedCertificates}
        issuableCertificate={issuableCertificate}
        canSignCertificate={canSignCertificate}
        signatureUrl={signatureUrl}
        voided={
          artwork.status === 'voided'
            ? { at: artwork.voided_at ?? null, reason: artwork.void_reason ?? null }
            : null
        }
      />
      {/* Viral acquisition surface: shown only to unauthenticated visitors */}
      {!user && artwork.status === 'verified' && (
        <div className="container mx-auto max-w-3xl px-4 pb-16">
          <CertificateViralCta
            artworkTitle={artwork.title}
            artistName={artwork.artist_name}
          />
        </div>
      )}
    </>
  );
}

/** schema.org VisualArtwork height/width/depth from a dimensions string (UN/CEFACT unit codes). */
function dimensionsJsonLd(dimensions: string | null | undefined): Record<string, unknown> {
  const parsed = parseDimensions(dimensions);
  if (!parsed) return {};
  const unitCode = parsed.unit === 'in' ? 'INH' : 'CMT';
  const keys = ['height', 'width', 'depth'] as const;
  return Object.fromEntries(
    parsed.values.slice(0, 3).map((v, i) => [
      keys[i],
      { '@type': 'Distance', name: `${formatNumber(v)} ${parsed.unit}`, value: Number(formatNumber(v)), unitCode },
    ]),
  );
}
