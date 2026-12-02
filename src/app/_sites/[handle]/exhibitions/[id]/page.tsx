import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSiteData } from '../../_data/get-site-data';
import { resolveAccent } from '../../../_templates/palette';
import { stripMarkdown } from '~/lib/strip-markdown';
import { preferArtistCoa } from '~/app/exhibitions/_helpers/prefer-artist-coa';
import { SoldDot } from '~/components/sold-dot';
import { formatDimensions } from '~/lib/dimensions';

export const dynamic = 'force-dynamic';

export default async function SiteExhibitionPage({
  params,
}: {
  params: Promise<{ handle: string; id: string }>;
}) {
  const { handle, id } = await params;

  const [site, exhibition] = await Promise.all([
    getSiteData(handle),
    fetchExhibition(id),
  ]);

  if (!site || !site.published_at || !exhibition) {
    notFound();
  }

  const accentColor = resolveAccent(site.theme.accent);

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', color: '#111', background: '#fff', minHeight: '100svh' }}>
      <div className="max-w-4xl mx-auto px-6 pt-8">
        <Link
          href="/"
          className="text-xs uppercase tracking-widest transition-opacity hover:opacity-60"
          style={{ color: accentColor }}
        >
          ← {site.name}
        </Link>
      </div>

      <div className="max-w-4xl mx-auto px-6 py-12">
        {/* Hero image */}
        {exhibition.image_url && (
          <div className="relative aspect-video overflow-hidden mb-10 bg-gray-50">
            <Image
              src={exhibition.image_url}
              alt={exhibition.title}
              fill
              className="object-cover"
              unoptimized
              priority
            />
          </div>
        )}

        {/* Title block */}
        <div className="mb-10">
          <h1 className="text-3xl font-semibold leading-snug mb-3" style={{ color: '#111' }}>
            {exhibition.title}
          </h1>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm" style={{ color: '#888' }}>
            <span>
              {new Date(exhibition.start_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}
              {exhibition.end_date && (
                <> – {new Date(exhibition.end_date).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' })}</>
              )}
            </span>
            {exhibition.location && <span>{exhibition.location}</span>}
          </div>
        </div>

        {/* Description */}
        {exhibition.description && (
          <p className="text-base leading-relaxed mb-12 max-w-2xl whitespace-pre-line" style={{ color: '#444' }}>
            {stripMarkdown(exhibition.description)}
          </p>
        )}

        {/* Artworks in exhibition */}
        {exhibition.artworks.length > 0 && (
          <div>
            <p className="text-xs uppercase tracking-widest mb-6" style={{ color: accentColor }}>
              Works
            </p>
            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              {exhibition.artworks.map((artwork: any) => (
                <div key={artwork.id}>
                  <div className="relative aspect-square overflow-hidden bg-gray-50 mb-2">
                    {artwork.isSold && <SoldDot variant="overlay" />}
                    {artwork.image_url ? (
                      <Image
                        src={artwork.image_url}
                        alt={artwork.title}
                        fill
                        className="object-cover"
                        unoptimized
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <span className="text-xs text-gray-400">No image</span>
                      </div>
                    )}
                  </div>
                  <p className="text-xs font-medium" style={{ color: '#111' }}>{artwork.title}</p>
                  {artwork.artist_name && (
                    <p className="text-xs mt-0.5" style={{ color: '#666' }}>{artwork.artist_name}</p>
                  )}
                  {artwork.dimensions && (
                    <p className="text-xs mt-0.5" style={{ color: '#777' }}>{formatDimensions(artwork.dimensions)}</p>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

async function fetchExhibition(exhibitionId: string) {
  const client = getSupabaseServerClient();
  const sb = client as any;

  const { data: ex, error } = await sb
    .from('exhibitions')
    .select('id, title, description, start_date, end_date, location, image_url')
    .eq('id', exhibitionId)
    .maybeSingle();

  if (error || !ex) return null;

  const { data: artworkLinks } = await sb
    .from('exhibition_artworks')
    .select(`
      artwork_id,
      cos_artwork_id,
      artworks!exhibition_artworks_artwork_id_fkey (
        id, title, artist_name, artist_account_id, artist_profile_id, account_id, image_url, dimensions,
        certificate_type, source_artwork_id, is_sold, sold_at
      )
    `)
    .eq('exhibition_id', exhibitionId)
    .eq('status', 'selected')
    .limit(24);

  // A sale recorded on either the artist's COA or the show's COS marks the work sold.
  const soldIds = new Set<string>();
  const linkedPairs: Array<[string, string]> = [];
  for (const r of (artworkLinks ?? []) as Array<Record<string, any>>) {
    const a = Array.isArray(r.artworks) ? r.artworks[0] : r.artworks;
    if (a && (a.is_sold || a.sold_at)) soldIds.add(a.id);
    if (a?.source_artwork_id) linkedPairs.push([a.id, a.source_artwork_id]);
    if (r.cos_artwork_id && r.cos_artwork_id !== r.artwork_id) linkedPairs.push([r.artwork_id, r.cos_artwork_id]);
  }
  for (const [x, y] of linkedPairs) {
    if (soldIds.has(x) || soldIds.has(y)) {
      soldIds.add(x);
      soldIds.add(y);
    }
  }

  // A work linked through both the artist's COA and its Certificate of Show is shown once, as the COA.
  const { rows: linkedArtworks } = preferArtistCoa(
    (artworkLinks ?? [])
      .map((r: Record<string, unknown>) => r.artworks)
      .filter(Boolean) as Array<{ id: string; certificate_type: string | null; source_artwork_id: string | null }>,
    artworkLinks ?? [],
  );

  const missingAccountIds = Array.from(
    new Set(
      linkedArtworks
        .filter((a: Record<string, unknown>) => !a.artist_name && a.artist_account_id)
        .map((a: Record<string, unknown>) => a.artist_account_id as string),
    ),
  );
  const missingProfileIds = Array.from(
    new Set(
      linkedArtworks
        .filter((a: Record<string, unknown>) => !a.artist_name && !a.artist_account_id && a.artist_profile_id)
        .map((a: Record<string, unknown>) => a.artist_profile_id as string),
    ),
  );

  const accountNameById = new Map<string, string>();
  const profileNameById = new Map<string, string>();

  if (missingAccountIds.length > 0) {
    console.log('[Sites] fetchExhibition resolving artist names from accounts', {
      count: missingAccountIds.length,
      exhibitionId,
    });
    const { data: accountRows, error: accountError } = await sb
      .from('accounts')
      .select('id, name')
      .in('id', missingAccountIds);
    if (accountError) {
      console.error('[Sites] fetchExhibition accounts lookup failed', accountError);
    }
    for (const row of accountRows ?? []) {
      if (row.id && row.name) accountNameById.set(row.id, row.name);
    }
  }

  if (missingProfileIds.length > 0) {
    console.log('[Sites] fetchExhibition resolving artist names from profiles', {
      count: missingProfileIds.length,
      exhibitionId,
    });
    const { data: profileRows, error: profileError } = await sb
      .from('user_profiles')
      .select('id, name')
      .in('id', missingProfileIds);
    if (profileError) {
      console.error('[Sites] fetchExhibition profile lookup failed', profileError);
    }
    for (const row of profileRows ?? []) {
      if (row.id && row.name) profileNameById.set(row.id, row.name);
    }
  }

  const artworks = linkedArtworks.map((artwork: any) => {
    const resolvedArtistName =
      artwork.artist_name
      ?? (artwork.artist_account_id ? (accountNameById.get(artwork.artist_account_id) ?? null) : null)
      ?? (artwork.artist_profile_id ? (profileNameById.get(artwork.artist_profile_id) ?? null) : null);

    return {
      ...artwork,
      isSold: soldIds.has(artwork.id),
      artist_name: resolvedArtistName,
    };
  });

  return { ...ex, artworks };
}

