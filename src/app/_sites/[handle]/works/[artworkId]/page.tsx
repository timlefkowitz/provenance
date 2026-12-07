import { asUntyped } from '~/lib/supabase-untyped';
import Image from 'next/image';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { getSiteData } from '../../_data/get-site-data';
import { resolveAccent } from '../../../_templates/palette';
import { ArtworkInquireModal } from '../../../_components/artwork-inquire-modal';
import { ArtworkBuyButton } from '../../../_components/artwork-buy-button';
import { isSellingEnabled } from '~/lib/stripe-connect';
import { formatDimensions, imageDimensionsHeading } from '~/lib/dimensions';
import { DimensionsGuessBadge } from '~/components/dimensions-guess-badge';
import { isPhotoDerivedDimensions } from '~/lib/artwork-measure/suggest';
import { formatAcquisition } from '~/lib/acquisition';
import {
  acceptsReproductionRequests,
  aiTrainingRobots,
  copyrightNotice,
  rightsStatusLabel,
} from '~/lib/rights';
import { RequestReproductionDialog } from '~/app/artworks/_components/request-reproduction-dialog';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ artworkId: string }>;
}) {
  const { artworkId } = await params;
  const { data } = await asUntyped(getSupabaseServerAdminClient())
    .from('artworks')
    .select('ai_training_opt_out')
    .eq('id', artworkId)
    .maybeSingle();
  const robots = aiTrainingRobots(data?.ai_training_opt_out as boolean | null | undefined);
  // Asks crawlers not to train AI on this page or its images (opt-out by default).
  return robots ? { other: { robots } } : {};
}

export default async function SiteArtworkPage({
  params,
}: {
  params: Promise<{ handle: string; artworkId: string }>;
}) {
  const { handle, artworkId } = await params;

  const [site, artworkData] = await Promise.all([
    getSiteData(handle),
    fetchArtwork(artworkId),
  ]);

  if (!site || !site.published_at || !artworkData) {
    notFound();
  }

  const accentColor = resolveAccent(site.theme.accent);

  const sellingEnabled = artworkData.for_sale && !artworkData.sold_at
    ? await isSellingEnabled(artworkData.account_id)
    : false;

  const showInquireButton = artworkData.inquire_enabled && !artworkData.sold_at;
  const showBuyButton = sellingEnabled && !!artworkData.stripe_price_id;
  const isSold = !!artworkData.sold_at;

  const formattedPrice = artworkData.sale_price
    ? new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: (artworkData.sale_currency ?? 'usd').toUpperCase(),
        minimumFractionDigits: 0,
        maximumFractionDigits: 0,
      }).format(Number(artworkData.sale_price))
    : null;

  return (
    <div style={{ fontFamily: 'system-ui, sans-serif', color: '#111', background: '#fff', minHeight: '100svh' }}>
      {/* Back link */}
      <div className="max-w-4xl mx-auto px-6 pt-8">
        <Link
          href="/"
          className="text-xs uppercase tracking-widest transition-opacity hover:opacity-60"
          style={{ color: accentColor }}
        >
          ← {site.name}
        </Link>
      </div>

      {/* Artwork detail */}
      <div className="max-w-4xl mx-auto px-6 py-12">
        <div className="grid md:grid-cols-2 gap-12 items-start">
          {/* Image */}
          <div className="relative aspect-square bg-gray-50 overflow-hidden">
            {artworkData.image_url ? (
              <Image
                src={artworkData.image_url}
                alt={artworkData.title}
                fill
                className="object-contain"
                unoptimized
                priority
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center">
                <span className="text-xs text-gray-400">No image</span>
              </div>
            )}
          </div>

          {/* Details */}
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-semibold leading-snug" style={{ color: '#111' }}>
                {artworkData.title}
              </h1>
              {artworkData.artist_name && (
                <p className="text-sm mt-1" style={{ color: '#666' }}>
                  {artworkData.artist_name}
                </p>
              )}
            </div>

            {(
              [
                ['Date', artworkData.creation_date ? String(new Date(artworkData.creation_date).getUTCFullYear()) : null],
                ['Medium', artworkData.medium],
                ['Classification', artworkData.classification],
                [
                  'Dimensions',
                  artworkData.dimensions
                    ? formatDimensions(artworkData.dimensions, {
                        feet: isPhotoDerivedDimensions(artworkData.dimensions_source),
                      })
                    : null,
                ],
                [
                  imageDimensionsHeading(artworkData.image_dimensions_label),
                  artworkData.image_dimensions ? formatDimensions(artworkData.image_dimensions) : null,
                ],
                ['Edition', artworkData.edition],
                ['Credit Line', artworkData.credit_line],
                [
                  'Copyright',
                  [
                    copyrightNotice({
                      holder: artworkData.copyright_holder,
                      year: artworkData.copyright_year,
                      artistName: artworkData.artist_name,
                      creationDate: artworkData.creation_date,
                      rightsStatus: artworkData.rights_status,
                    }),
                    rightsStatusLabel(artworkData.rights_status),
                  ]
                    .filter(Boolean)
                    .join(' · '),
                ],
                [
                  'Acquisition',
                  formatAcquisition({
                    method: artworkData.acquisition_method,
                    date: artworkData.acquisition_date,
                    source: artworkData.acquisition_source,
                    sourceIsPublic: artworkData.acquisition_source_is_public,
                  }),
                ],
              ] as Array<[string, string | null | undefined]>
            )
              .filter(([, v]) => typeof v === 'string' && v.trim())
              .map(([label, v]) => (
                <div key={label}>
                  <p className="text-xs uppercase tracking-widest mb-1" style={{ color: '#aaa' }}>
                    {label}
                  </p>
                  <p className="text-sm" style={{ color: '#444' }}>{v}</p>
                  {label === 'Dimensions' && (
                    <DimensionsGuessBadge source={artworkData.dimensions_source} className="mt-1" />
                  )}
                </div>
              ))}

            {artworkData.description && (
              <div>
                <p className="text-xs uppercase tracking-widest mb-2" style={{ color: '#aaa' }}>
                  About this work
                </p>
                <p className="text-sm leading-relaxed" style={{ color: '#444' }}>
                  {artworkData.description}
                </p>
              </div>
            )}

            {/* Price */}
            {(showBuyButton || isSold) && formattedPrice && (
              <div>
                <p className="text-xs uppercase tracking-widest mb-1" style={{ color: '#aaa' }}>
                  {isSold ? 'Sold' : 'Price'}
                </p>
                <p className="text-lg font-semibold" style={{ color: '#111' }}>
                  {formattedPrice}
                  {isSold && (
                    <span
                      className="ml-2 text-xs uppercase tracking-widest px-2 py-0.5 rounded"
                      style={{ background: '#f0f0f0', color: '#888', verticalAlign: 'middle' }}
                    >
                      Sold
                    </span>
                  )}
                </p>
              </div>
            )}

            <div>
              <p className="text-xs uppercase tracking-widest mb-1" style={{ color: '#aaa' }}>
                Added
              </p>
              <p className="text-sm" style={{ color: '#444' }}>
                {new Date(artworkData.created_at).toLocaleDateString('en-US', {
                  year: 'numeric',
                  month: 'long',
                  day: 'numeric',
                })}
              </p>
            </div>

            {acceptsReproductionRequests(artworkData.rights_status) && (
              <RequestReproductionDialog
                artworkId={artworkData.id}
                artworkTitle={artworkData.title}
                holderName={artworkData.copyright_holder || artworkData.artist_name}
                triggerClassName="text-xs underline underline-offset-4 hover:opacity-70"
                triggerStyle={{ color: accentColor }}
              />
            )}

            {/* CTAs */}
            {!isSold && (showInquireButton || showBuyButton) && (
              <div style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', paddingTop: '8px' }}>
                {showInquireButton && (
                  <ArtworkInquireModal
                    artworkId={artworkData.id}
                    ownerAccountId={artworkData.account_id}
                    artworkTitle={artworkData.title}
                    accentColor={accentColor}
                  />
                )}
                {showBuyButton && formattedPrice && (
                  <ArtworkBuyButton
                    artworkId={artworkData.id}
                    label={`Buy — ${formattedPrice}`}
                    accentColor={accentColor}
                  />
                )}
              </div>
            )}

            {isSold && (
              <div
                style={{
                  display: 'inline-block',
                  padding: '10px 20px',
                  fontFamily: 'system-ui, sans-serif',
                  fontSize: '12px',
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                  color: '#888',
                  border: '1px solid #ddd',
                  borderRadius: '2px',
                }}
              >
                This work has been sold
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}


async function fetchArtwork(artworkId: string) {
  const admin = getSupabaseServerAdminClient();
  const { data } = await asUntyped(admin)
    .from('artworks')
    .select('id, account_id, title, artist_name, image_url, description, dimensions, dimensions_source, medium, creation_date, edition, classification, credit_line, image_dimensions, image_dimensions_label, acquisition_method, acquisition_date, acquisition_source, acquisition_source_is_public, copyright_holder, copyright_year, rights_status, created_at, inquire_enabled, for_sale, sale_price, sale_currency, stripe_price_id, sold_at')
    .eq('id', artworkId)
    .eq('status', 'verified')
    .eq('is_public', true)
    .maybeSingle();
  return data ?? null;
}
