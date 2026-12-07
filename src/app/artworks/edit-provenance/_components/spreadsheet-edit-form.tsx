'use client';

import { useRef, useState, useTransition } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import Image from 'next/image';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronsUpDown,
  Eye,
  Loader2,
  Lock,
  Sparkles,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import { PrintMenu } from './print-menu';
import { ArtworkLinksField, cleanArtworkLinks } from './artwork-links-field';
import { saveArtworkLinks } from '../../_actions/artwork-links';
import { MAX_ARTWORK_LINKS, readCollectionLinks, type CollectionLink } from '~/lib/collection-links';
import { ExhibitionPrintMenu } from '~/app/exhibitions/_components/exhibition-print-menu';
import type { ExhibitionWithDetails } from '~/app/exhibitions/_actions/get-exhibitions';
import { AddToListButton } from '~/app/artworks/_components/add-to-list-button';
import { AuctionWorksMenu } from '~/app/auctions/_components/auction-works-menu';
import { SendMenu } from './send-menu';
import { RegistryPhotoToggle } from '~/app/artworks/my/_components/registry-photo-toggle';
import { getSelectedProfileId } from '~/components/profile-switcher';
import { Button } from '@kit/ui/button';
import { Label } from '@kit/ui/label';
import { Input } from '@kit/ui/input';
import { Textarea } from '@kit/ui/textarea';
import { Switch } from '@kit/ui/switch';
import { Alert, AlertDescription } from '@kit/ui/alert';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@kit/ui/select';
import { Popover, PopoverContent, PopoverTrigger } from '@kit/ui/popover';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from '@kit/ui/command';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from '@kit/ui/sheet';
import { cn } from '@kit/ui/utils';
import { toast } from '@kit/ui/sonner';
import { batchUpdateProvenance } from '../_actions/batch-update-provenance';
import { updateArtworkImage } from '../_actions/update-artwork-image';
import {
  isLikelyImageFile,
  prepareImageForUpload,
  MAX_UPLOAD_IMAGE_BYTES,
} from '~/lib/client-image-upload';
import { publishExhibitionListing } from '~/app/exhibitions/_actions/publish-exhibition-listing';
import {
  CuratorWorksList,
  type CuratorWork,
} from '~/app/exhibitions/[id]/curate/_components/curator-works-list';
import { markArtworkSold } from '~/app/artworks/[id]/_actions/mark-artwork-sold';
import { SoldToPicker, type SoldToValue } from './sold-to-picker';
import { RequestValuationRow } from './request-valuation-row';
import { DimensionsGuessBadge } from '~/components/dimensions-guess-badge';
import { isPhotoDerivedDimensions } from '~/lib/artwork-measure/suggest';
import { DimensionsInput } from '~/components/dimensions-input';
import { MediumInput } from '~/components/medium-input';
import { normalizeDimensionsInput } from '~/lib/dimensions';
import { formatDimensions } from '~/lib/dimensions';
import {
  certificateEligibleForRegistryPhoto,
  USER_ROLES,
  type UserRole,
} from '~/lib/user-roles';

type LinkableExhibition = {
  id: string;
  title: string;
  start_date: string | null;
  end_date: string | null;
};

type Artwork = {
  id: string;
  title: string;
  certificate_number: string | null;
  artist_name: string | null;
  description: string | null;
  creation_date: string | null;
  medium: string | null;
  dimensions: string | null;
  dimensions_source?: string | null;
  former_owners: string | null;
  auction_history: string | null;
  exhibition_history: string | null;
  historic_context: string | null;
  celebrity_notes: string | null;
  is_public: boolean | null;
  value: string | null;
  value_is_public: boolean | null;
  edition: string | null;
  production_location: string | null;
  owned_by: string | null;
  owned_by_is_public: boolean | null;
  sold_by: string | null;
  sold_by_is_public: boolean | null;
  classification?: string | null;
  credit_line?: string | null;
  accession_number?: string | null;
  image_dimensions?: string | null;
  image_dimensions_label?: string | null;
  image_url: string | null;
  is_sold: boolean | null;
  display_order: number | null;
  certificate_type?: string | null;
  /** DB status; draft rows are showroom listings not yet published. */
  status?: string | null;
  /** artworks.links: [{ id, label, url }], printable as wall-label QR codes. */
  links?: unknown;
};

type ArtworkFormData = {
  title: string;
  artist_name: string;
  description: string;
  creation_date: string;
  medium: string;
  dimensions: string;
  former_owners: string;
  auction_history: string;
  exhibition_id: string | null;
  exhibition_history: string;
  historic_context: string;
  celebrity_notes: string;
  is_public: boolean | null;
  value: string;
  value_is_public: boolean | null;
  edition: string;
  production_location: string;
  owned_by: string;
  owned_by_is_public: boolean | null;
  sold_by: string;
  sold_by_is_public: boolean | null;
  classification: string;
  credit_line: string;
  accession_number: string;
  image_dimensions: string;
  is_sold: boolean;
  display_order: string;
  links: CollectionLink[];
};

/** Optional blocks stacked in the primary “image & title” column (hidden until toggled). */
const OPTIONAL_PRIMARY_FIELDS = [
  'sold',
  'valuation',
  'order',
  'creation_date',
  'medium',
  'dimensions',
  'former_owners',
  'auction_history',
  'exhibition',
  'exhibition_history',
  'historic_context',
  'celebrity_notes',
  'edition',
  'classification',
  'image_dimensions',
  'credit_line',
  'accession_number',
  'production_location',
  'owned_by',
  'sold_by',
  'links',
  'is_public',
  'received',
] as const;

type OptionalPrimaryField = (typeof OPTIONAL_PRIMARY_FIELDS)[number];

/** Fields that can be stamped onto every selected artwork at once via "Bulk edit selected". */
const BULK_EDIT_FIELDS: Array<{
  key: Exclude<keyof ArtworkFormData, 'title' | 'exhibition_id' | 'links'>;
  label: string;
  kind: 'text' | 'textarea' | 'date' | 'number' | 'boolean';
}> = [
  { key: 'medium', label: 'Medium', kind: 'text' },
  { key: 'dimensions', label: 'Dimensions', kind: 'text' },
  { key: 'artist_name', label: 'Artist', kind: 'text' },
  { key: 'creation_date', label: 'Creation date', kind: 'date' },
  { key: 'edition', label: 'Edition', kind: 'text' },
  { key: 'classification', label: 'Classification', kind: 'text' },
  { key: 'credit_line', label: 'Credit line', kind: 'text' },
  { key: 'production_location', label: 'Production location', kind: 'text' },
  { key: 'owned_by', label: 'Owned by', kind: 'text' },
  { key: 'sold_by', label: 'Sold by', kind: 'text' },
  { key: 'value', label: 'Value', kind: 'text' },
  { key: 'display_order', label: 'Display order', kind: 'number' },
  { key: 'description', label: 'Description', kind: 'textarea' },
  { key: 'former_owners', label: 'Former owners', kind: 'textarea' },
  { key: 'auction_history', label: 'Auction history', kind: 'textarea' },
  { key: 'exhibition_history', label: 'Exhibition history', kind: 'textarea' },
  { key: 'historic_context', label: 'Historic context', kind: 'textarea' },
  { key: 'celebrity_notes', label: 'Celebrity notes', kind: 'textarea' },
  { key: 'is_public', label: 'Public listing', kind: 'boolean' },
  { key: 'value_is_public', label: 'Value is public', kind: 'boolean' },
  { key: 'owned_by_is_public', label: 'Owned-by is public', kind: 'boolean' },
  { key: 'sold_by_is_public', label: 'Sold-by is public', kind: 'boolean' },
  { key: 'is_sold', label: 'Marked as sold', kind: 'boolean' },
];

const OPTIONAL_PRIMARY_LABELS: Record<OptionalPrimaryField, string> = {
  sold: 'Mark as Sold',
  valuation: 'Provenance Valuation',
  order: 'Display order',
  creation_date: 'Creation date',
  medium: 'Medium',
  dimensions: 'Dimensions',
  former_owners: 'Former owners',
  auction_history: 'Auction history',
  exhibition: 'Exhibition link',
  exhibition_history: 'Exhibition history',
  historic_context: 'Historic context',
  celebrity_notes: 'Celebrity notes',
  edition: 'Edition',
  classification: 'Classification',
  image_dimensions: 'Image / sheet dimensions',
  credit_line: 'Credit line',
  accession_number: 'Accession number',
  production_location: 'Production location',
  owned_by: 'Owned by',
  sold_by: 'Sold by',
  links: 'Links',
  is_public: 'Public listing',
  received: 'Received',
};

function CertificatePreviewPanel({
  artwork,
  data,
  exhibition,
  onClose,
}: {
  artwork: Artwork;
  data: ArtworkFormData;
  exhibition: LinkableExhibition | null;
  onClose: () => void;
}) {
  const [imageError, setImageError] = useState(false);

  const formatDate = (iso: string | null | undefined) => {
    if (!iso) return null;
    try {
      return new Date(iso).toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    } catch {
      return iso;
    }
  };

  const hasProvenance =
    data.former_owners ||
    data.auction_history ||
    data.exhibition_history ||
    data.historic_context ||
    data.celebrity_notes;

  return (
    <div className="h-full overflow-y-auto bg-parchment">
      {/* Header strip */}
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-wine/20 bg-parchment/95 backdrop-blur-md px-4 py-3">
        <p className="text-xs font-serif text-ink/60">
          Certificate preview — edits appear live
        </p>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full p-1 text-ink/50 hover:text-ink/80 transition-colors"
          aria-label="Close preview"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Certificate body */}
      <div className="p-4 sm:p-6">
        <div className="bg-white border-double-box p-4 sm:p-8 shadow-md">
          {/* Cert header */}
          <div className="text-center mb-6 border-b-2 border-wine pb-5">
            <h1 className="text-2xl sm:text-3xl font-display font-bold text-wine mb-1 tracking-widest">
              CERTIFICATE OF AUTHENTICITY
            </h1>
            <p className="text-ink/70 font-serif text-sm">
              Provenance | A Journal of Art, Objects &amp; Their Histories
            </p>
          </div>

          {/* Certificate number */}
          {artwork.certificate_number && (
            <div className="mb-5">
              <p className="text-xs text-ink/60 font-serif mb-0.5">Certificate Number</p>
              <p className="text-base font-display font-bold text-wine break-all">
                {artwork.certificate_number}
              </p>
            </div>
          )}

          {/* Artwork image */}
          {artwork.image_url && !imageError && (
            <div className="mb-6 text-center">
              <div className="inline-block border-2 border-wine p-2 sm:p-3 bg-parchment max-w-full">
                <div className="relative w-full max-w-full">
                  <Image
                    src={artwork.image_url}
                    alt={data.title || artwork.title || 'Artwork'}
                    width={400}
                    height={280}
                    className="object-contain w-full h-auto max-h-52 sm:max-h-64"
                    unoptimized
                    onError={() => setImageError(true)}
                  />
                </div>
              </div>
            </div>
          )}

          {/* Core fields */}
          <div className="space-y-3 mb-6">
            <div className="border-b border-wine/20 pb-2">
              <p className="text-xs text-ink/60 font-serif mb-0.5">Title</p>
              <p className="text-xl font-display font-bold text-wine break-words">
                {data.title || 'Untitled Artwork'}
              </p>
            </div>

            {data.artist_name && (
              <div className="border-b border-wine/20 pb-2">
                <p className="text-xs text-ink/60 font-serif mb-0.5">Artist</p>
                <p className="text-base font-serif text-wine break-words">{data.artist_name}</p>
              </div>
            )}

            {data.description && (
              <div className="border-b border-wine/20 pb-2">
                <p className="text-xs text-ink/60 font-serif mb-0.5">Description</p>
                <p className="text-sm font-serif text-ink whitespace-pre-wrap break-words">
                  {data.description}
                </p>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {data.creation_date && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Creation Date</p>
                  <p className="text-sm font-serif text-ink">{formatDate(data.creation_date)}</p>
                </div>
              )}
              {data.medium && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Medium</p>
                  <p className="text-sm font-serif text-ink break-words">{data.medium}</p>
                </div>
              )}
              {data.dimensions && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Dimensions</p>
                  <p className="text-sm font-serif text-ink break-words">{formatDimensions(data.dimensions, {
                      feet:
                        data.dimensions === (artwork.dimensions || '') &&
                        isPhotoDerivedDimensions(artwork.dimensions_source),
                    })}
                  </p>
                  {data.dimensions === (artwork.dimensions || '') && (
                    <DimensionsGuessBadge source={artwork.dimensions_source} className="mt-1" />
                  )}
                </div>
              )}
              {data.edition && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Edition</p>
                  <p className="text-sm font-serif text-ink break-words">{data.edition}</p>
                </div>
              )}
              {data.production_location && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Production Location</p>
                  <p className="text-sm font-serif text-ink break-words">{data.production_location}</p>
                </div>
              )}
              {data.value && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Value</p>
                  <p className="text-sm font-serif text-ink break-words">{data.value}</p>
                </div>
              )}
              {data.owned_by && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Owned By</p>
                  <p className="text-sm font-serif text-ink break-words">{data.owned_by}</p>
                </div>
              )}
              {data.sold_by && (
                <div className="border-b border-wine/20 pb-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Sold By</p>
                  <p className="text-sm font-serif text-ink break-words">{data.sold_by}</p>
                </div>
              )}
              {exhibition && (
                <div className="border-b border-wine/20 pb-2 sm:col-span-2">
                  <p className="text-xs text-ink/60 font-serif mb-0.5">Exhibition</p>
                  <p className="text-sm font-serif text-wine break-words">{exhibition.title}</p>
                  {exhibition.start_date && (
                    <p className="text-xs text-ink/60 font-serif mt-0.5">
                      {formatDate(exhibition.start_date)}
                      {exhibition.end_date ? ` – ${formatDate(exhibition.end_date)}` : ''}
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Provenance section */}
          {hasProvenance && (
            <div className="border-t-2 border-wine pt-5 mt-5">
              <h2 className="text-xl font-display font-bold text-wine mb-3">Provenance</h2>
              <div className="space-y-3">
                {data.former_owners && (
                  <div>
                    <p className="text-xs text-ink/60 font-serif mb-0.5 font-semibold">Former Owners</p>
                    <p className="text-sm font-serif text-ink whitespace-pre-wrap break-words">
                      {data.former_owners}
                    </p>
                  </div>
                )}
                {data.auction_history && (
                  <div>
                    <p className="text-xs text-ink/60 font-serif mb-0.5 font-semibold">Auction History</p>
                    <p className="text-sm font-serif text-ink whitespace-pre-wrap break-words">
                      {data.auction_history}
                    </p>
                  </div>
                )}
                {data.exhibition_history && (
                  <div>
                    <p className="text-xs text-ink/60 font-serif mb-0.5 font-semibold">Exhibition History</p>
                    <p className="text-sm font-serif text-ink whitespace-pre-wrap break-words">
                      {data.exhibition_history}
                    </p>
                  </div>
                )}
                {data.historic_context && (
                  <div>
                    <p className="text-xs text-ink/60 font-serif mb-0.5 font-semibold">Historic Context</p>
                    <p className="text-sm font-serif text-ink whitespace-pre-wrap break-words">
                      {data.historic_context}
                    </p>
                  </div>
                )}
                {data.celebrity_notes && (
                  <div>
                    <p className="text-xs text-ink/60 font-serif mb-0.5 font-semibold">Special Notes</p>
                    <p className="text-sm font-serif text-ink whitespace-pre-wrap break-words">
                      {data.celebrity_notes}
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Authentication statement */}
          <div className="border-t-2 border-wine pt-5 mt-6">
            <p className="text-sm font-serif text-ink leading-relaxed break-words">
              This certifies that the artwork described above has been registered in the Provenance
              registry and assigned the certificate number{' '}
              <span className="font-bold text-wine break-all">
                {artwork.certificate_number || '—'}
              </span>
              . This certificate serves as a record of authenticity and provenance for the artwork.
            </p>
          </div>

          {/* Footer */}
          <div className="mt-8 pt-4 border-t border-wine/20 text-center">
            <p className="text-xs text-ink/50 font-serif">
              Provenance | Verified provenance entries and immutable historical timelines
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}

function ExhibitionCombobox({
  artworkId: _artworkId,
  value,
  options,
  onChange,
}: {
  artworkId: string;
  value: string | null;
  options: LinkableExhibition[];
  onChange: (value: string | null) => void;
}) {
  const [open, setOpen] = useState(false);

  const allOptions = [...options];
  if (value && !allOptions.some((e) => e.id === value)) {
    allOptions.unshift({
      id: value,
      title: 'Current linked exhibition',
      start_date: null,
      end_date: null,
    });
  }

  const selected = allOptions.find((e) => e.id === value) ?? null;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          role="combobox"
          aria-expanded={open}
          aria-label="Link to exhibition"
          className={cn(
            'font-serif text-sm min-h-11 h-auto w-full max-w-full sm:h-9 sm:min-h-0 sm:w-[200px] flex items-center justify-between rounded-md border border-wine/20 bg-background px-3 py-2 text-left',
            'hover:border-wine/40 focus:outline-none focus:ring-2 focus:ring-wine/30 focus:ring-offset-2 focus:ring-offset-parchment',
            !selected && 'text-ink/50',
          )}
        >
          <span className="truncate">
            {selected
              ? `${selected.title}${selected.start_date ? ` (${new Date(selected.start_date).getFullYear()})` : ''}`
              : allOptions.length === 0
                ? 'No exhibitions'
                : 'Select exhibition'}
          </span>
          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        className="w-[min(calc(100vw-2rem),280px)] sm:w-[260px] p-0"
        align="start"
      >
        <Command>
          <CommandInput placeholder="Search exhibitions..." className="font-serif text-sm" />
          <CommandList>
            <CommandEmpty className="font-serif text-sm py-3 text-center text-ink/60">
              No exhibitions found.
            </CommandEmpty>
            <CommandGroup>
              <CommandItem
                value="__none__"
                onSelect={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="font-serif text-sm"
              >
                <Check className={cn('mr-2 h-4 w-4', value === null ? 'opacity-100' : 'opacity-0')} />
                None
              </CommandItem>
              {allOptions.map((ex) => {
                const year = ex.start_date ? new Date(ex.start_date).getFullYear() : null;
                return (
                  <CommandItem
                    key={ex.id}
                    value={`${ex.title}${year ? ` ${year}` : ''}`}
                    onSelect={() => {
                      onChange(ex.id);
                      setOpen(false);
                    }}
                    className="font-serif text-sm"
                  >
                    <Check className={cn('mr-2 h-4 w-4 shrink-0', value === ex.id ? 'opacity-100' : 'opacity-0')} />
                    <span className="truncate">
                      {ex.title}
                      {year ? <span className="text-xs text-ink/60 ml-1">({year})</span> : null}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}

export function SpreadsheetEditForm({
  artworks,
  linkableExhibitions,
  initialExhibitionIdByArtworkId,
  exhibitionPriceByArtworkId = {},
  exhibitionIdsByArtworkId = {},
  curatableExhibitionIds = [],
  curatorMode = null,
  receiverName,
  assignExhibitionId = null,
  assignExhibitionTitle = null,
  galleryName,
  senderRole,
  galleryProfiles = [],
  registryArtworkIdsByScope = {},
}: {
  artworks: Artwork[];
  linkableExhibitions: LinkableExhibition[];
  initialExhibitionIdByArtworkId: Record<string, string | null>;
  /**
   * The price each work was given in its show, prefilled as its Value when the
   * work has none (saved on the next Save).
   */
  exhibitionPriceByArtworkId?: Record<string, string | null>;
  /** Every show each work is in; the viewer filter matches any of them. */
  exhibitionIdsByArtworkId?: Record<string, string[]>;
  /** Shows the user manages, which can be opened in curator mode. */
  curatableExhibitionIds?: string[];
  /** Curator mode for one show: its works that aren't in this collection. */
  curatorMode?: {
    /** The whole show for its print menu; null if it couldn't be loaded. */
    printExhibition: ExhibitionWithDetails | null;
    printOwnerName: string | null;
    exhibitionId: string;
    title: string;
    works: CuratorWork[];
    inCollectionCount: number;
    awaitingCosCount: number;
  } | null;
  receiverName?: string;
  assignExhibitionId?: string | null;
  assignExhibitionTitle?: string | null;
  galleryName?: string;
  senderRole?: UserRole | null;
  galleryProfiles?: { id: string; name: string; role: string }[];
  /**
   * Map of scope key → ordered registry artwork IDs for /registry directory preview.
   * Key is 'artist' (0–1 COA) or a gallery profile id (0–5 COS/COO/COA).
   */
  registryArtworkIdsByScope?: Record<string, string[]>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [pending, startTransition] = useTransition();
  const [curatorNavPending, startCuratorNav] = useTransition();
  const [publishingArtworkId, setPublishingArtworkId] = useState<string | null>(null);
  const [uploadingImageId, setUploadingImageId] = useState<string | null>(null);
  const imageUploadRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const imageCameraRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [previewArtworkId, setPreviewArtworkId] = useState<string | null>(null);
  const isAssignFlow = Boolean(assignExhibitionId);

  // ── Registry photo state ──────────────────────────────────────────
  // Mirrors registryArtworkIdsByScope but is updated when the user toggles stars.
  const [registrySelections, setRegistrySelections] = useState<Record<string, string[]>>(
    () => ({ ...registryArtworkIdsByScope }),
  );

  /** Whether the current mode supports setting a registry photo. */
  const canSetRegistryPhoto =
    senderRole === 'artist' || senderRole === 'gallery';

  /** Scope key for the currently active mode: 'artist' or the gallery profile id. */
  function getActiveScopeKey(): string | null {
    if (senderRole === 'artist') return 'artist';
    if (senderRole === 'gallery') {
      // Try localStorage first (set when the user has multiple galleries and
      // has explicitly chosen one via ProfileSwitcher).
      const profileId = getSelectedProfileId();
      if (profileId) return profileId;

      // Fall back to the first gallery profile key supplied by the server.
      // This covers the common case where a user has exactly one gallery —
      // ProfileSwitcher never renders (and never writes to localStorage) for
      // single-profile users, so getSelectedProfileId() returns null even
      // though there IS a valid profile.
      const galleryKeys = Object.keys(registryArtworkIdsByScope).filter(
        (k) => k !== 'artist',
      );
      return galleryKeys[0] ?? null;
    }
    return null;
  }

  /** Registry / directory artwork ids for the active scope (artist or gallery). */
  function getActiveRegistryIds(): string[] {
    const key = getActiveScopeKey();
    if (!key) return [];
    return registrySelections[key] ?? [];
  }

  const handleRegistrySelectionChange = (nextIds: string[]) => {
    const key = getActiveScopeKey();
    if (!key) return;
    setRegistrySelections((prev) => ({ ...prev, [key]: nextIds }));
  };
  const [selectedCollectionFilter, setSelectedCollectionFilter] = useState(
    isAssignFlow ? '__unassigned__' : (curatorMode?.exhibitionId ?? '__all__'),
  );
  const [artworkSearchTerm, setArtworkSearchTerm] = useState('');
  const [assignConfirmation, setAssignConfirmation] = useState<number | null>(null);
  const [bulkEditFieldKey, setBulkEditFieldKey] = useState<
    (typeof BULK_EDIT_FIELDS)[number]['key']
  >('medium');
  const [bulkEditTextValue, setBulkEditTextValue] = useState('');
  const [bulkEditBoolValue, setBulkEditBoolValue] = useState(true);
  const [selectedArtworkIds, setSelectedArtworkIds] = useState<Set<string>>(() => {
    if (artworks.length === 0 || isAssignFlow) {
      return new Set();
    }
    return new Set([artworks[0].id]);
  });
  /** Extra provenance blocks shown inside the primary image & title column. */
  const [optionalPrimaryFields, setOptionalPrimaryFields] = useState<Set<OptionalPrimaryField>>(
    () => new Set(),
  );
  /** Per-artwork date for the "Received" stamp, defaults to today's date. */
  const todayIso = new Date().toISOString().split('T')[0];
  const [receivedDates, setReceivedDates] = useState<Record<string, string>>(() =>
    Object.fromEntries(artworks.map((a) => [a.id, todayIso])),
  );
  /** Per-artwork confirmation that a "Received" stamp was applied this session. */
  const [receivedStamped, setReceivedStamped] = useState<Set<string>>(() => new Set());
  /** Per-artwork optional note appended to the received stamp (e.g. condition, location). */
  const [receivedNotes, setReceivedNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(artworks.map((a) => [a.id, ''])),
  );
  /** Per-artwork date for the "Sold" stamp (defaults to today). */
  const [soldDates, setSoldDates] = useState<Record<string, string>>(() =>
    Object.fromEntries(artworks.map((a) => [a.id, todayIso])),
  );
  /** Per-artwork optional note appended to the sold stamp. */
  const [soldNotes, setSoldNotes] = useState<Record<string, string>>(() =>
    Object.fromEntries(artworks.map((a) => [a.id, ''])),
  );
  /** Per-artwork optional price (display string in major units). */
  const [soldPrices, setSoldPrices] = useState<Record<string, string>>(() =>
    Object.fromEntries(artworks.map((a) => [a.id, ''])),
  );
  /** Per-artwork currency (defaults to USD). */
  const [soldCurrencies, setSoldCurrencies] = useState<Record<string, string>>(() =>
    Object.fromEntries(artworks.map((a) => [a.id, 'USD'])),
  );
  /** Per-artwork buyer selection (account, email, or off-platform name). */
  const [soldToSelections, setSoldToSelections] = useState<Record<string, SoldToValue | null>>(
    () => Object.fromEntries(artworks.map((a) => [a.id, null as SoldToValue | null])),
  );
  /** Per-artwork pending flag for the mark-as-sold server action. */
  const [sellingIds, setSellingIds] = useState<Set<string>>(() => new Set());
  /** Per-artwork inline error from the mark-as-sold server action. */
  const [sellErrors, setSellErrors] = useState<Record<string, string | null>>({});
  const [artworkData, setArtworkData] = useState<Record<string, ArtworkFormData>>(() => {
    const initial: Record<string, ArtworkFormData> = {};
    artworks.forEach((artwork) => {
      initial[artwork.id] = {
        title: artwork.title || '',
        artist_name: artwork.artist_name || '',
        description: artwork.description || '',
        creation_date: artwork.creation_date ? artwork.creation_date.split('T')[0] : '',
        medium: artwork.medium || '',
        dimensions: artwork.dimensions || '',
        former_owners: artwork.former_owners || '',
        auction_history: artwork.auction_history || '',
        exhibition_id: initialExhibitionIdByArtworkId[artwork.id] ?? null,
        exhibition_history: artwork.exhibition_history || '',
        historic_context: artwork.historic_context || '',
        celebrity_notes: artwork.celebrity_notes || '',
        is_public: artwork.is_public,
        value: artwork.value || exhibitionPriceByArtworkId[artwork.id] || '',
        value_is_public: artwork.value_is_public,
        edition: artwork.edition || '',
        production_location: artwork.production_location || '',
        owned_by: artwork.owned_by || '',
        owned_by_is_public: artwork.owned_by_is_public,
        sold_by: artwork.sold_by || '',
        sold_by_is_public: artwork.sold_by_is_public,
        classification: artwork.classification || '',
        credit_line: artwork.credit_line || '',
        accession_number: artwork.accession_number || '',
        image_dimensions: artwork.image_dimensions || '',
        is_sold: artwork.is_sold ?? false,
        display_order: artwork.display_order != null ? String(artwork.display_order) : '',
        links: readCollectionLinks(artwork.links, MAX_ARTWORK_LINKS),
      };
    });
    return initial;
  });

  const updateField = (artworkId: string, field: keyof ArtworkFormData, value: any) => {
    setArtworkData((prev) => ({
      ...prev,
      [artworkId]: {
        ...prev[artworkId],
        [field]: value,
      },
    }));
  };

  const linkableExhibitionById = new Map(
    linkableExhibitions.map((exhibition) => [exhibition.id, exhibition]),
  );

  /** All exhibitions eligible for linking (draft shows included), merged with IDs only referenced on rows. */
  const collectionOptionIds = new Set<string>();
  const collectionOptions: LinkableExhibition[] = [];

  for (const ex of linkableExhibitions) {
    if (!collectionOptionIds.has(ex.id)) {
      collectionOptionIds.add(ex.id);
      collectionOptions.push(ex);
    }
  }

  for (const artwork of artworks) {
    const ids = new Set([
      ...(exhibitionIdsByArtworkId[artwork.id] ?? []),
      ...(artworkData[artwork.id]?.exhibition_id ? [artworkData[artwork.id]!.exhibition_id!] : []),
    ]);
    for (const cid of ids) {
    if (cid && !collectionOptionIds.has(cid)) {
      collectionOptionIds.add(cid);
      collectionOptions.push(
        linkableExhibitionById.get(cid) ?? {
          id: cid,
          title: 'Current linked exhibition',
          start_date: null,
          end_date: null,
        },
      );
    }
    }
  }

  collectionOptions.sort((a, b) => {
    const ta = a.start_date ? new Date(a.start_date).getTime() : null;
    const tb = b.start_date ? new Date(b.start_date).getTime() : null;
    if (ta !== null && tb !== null && ta !== tb) return tb - ta;
    if (ta !== null && tb === null) return -1;
    if (ta === null && tb !== null) return 1;
    return (a.title || '').localeCompare(b.title || '');
  });

  const collectionFilteredArtworks = artworks.filter((artwork) => {
    const collectionId = artworkData[artwork.id]?.exhibition_id ?? null;
    if (selectedCollectionFilter === '__all__') {
      return true;
    }
    if (selectedCollectionFilter === '__unassigned__') {
      return !collectionId;
    }
    if (collectionId === selectedCollectionFilter) return true;
    // Its other shows (the edited link aside) still count.
    const initialId = initialExhibitionIdByArtworkId[artwork.id] ?? null;
    return (exhibitionIdsByArtworkId[artwork.id] ?? []).some(
      (id) => id !== initialId && id === selectedCollectionFilter,
    );
  });

  const curatorPanelOpen =
    curatorMode !== null && selectedCollectionFilter === curatorMode.exhibitionId;
  const canCurateSelected =
    curatableExhibitionIds.includes(selectedCollectionFilter) ||
    curatorMode?.exhibitionId === selectedCollectionFilter;
  const setCuratorMode = (on: boolean) => {
    startCuratorNav(() => {
      router.push(
        on ? `${pathname}?curator=${encodeURIComponent(selectedCollectionFilter)}` : pathname,
      );
    });
  };

  const normalizedSearchTerm = artworkSearchTerm.trim().toLowerCase();
  const filteredArtworks = collectionFilteredArtworks.filter((artwork) => {
    if (!normalizedSearchTerm) {
      return true;
    }
    const title = (artwork.title || '').toLowerCase();
    const artistName = (artwork.artist_name || '').toLowerCase();
    const certificateNumber = (artwork.certificate_number || '').toLowerCase();
    return (
      title.includes(normalizedSearchTerm) ||
      artistName.includes(normalizedSearchTerm) ||
      certificateNumber.includes(normalizedSearchTerm)
    );
  });

  const visibleArtworks = filteredArtworks.filter((artwork) =>
    selectedArtworkIds.has(artwork.id),
  );
  // Only the IDs that are both selected AND visible in the current filter.
  // This is what the user actually sees as "selected", and is what Send/Print
  // should act on — preventing stale selections outside the current filter from
  // silently inflating the batch (e.g. selecting all 93, then filtering to 3
  // shows "3 selected of 3 in view" but the Set still held 93).
  const visibleArtworkIds = new Set(visibleArtworks.map((a) => a.id));

  // Mobile prev/next: navigate when exactly 1 artwork is in the detail panel
  const singleVisibleArtwork = visibleArtworks.length === 1 ? visibleArtworks[0] : null;
  const currentFilteredIdx = singleVisibleArtwork
    ? filteredArtworks.findIndex((a) => a.id === singleVisibleArtwork.id)
    : -1;

  const navigateToArtwork = (idx: number) => {
    if (idx < 0 || idx >= filteredArtworks.length) return;
    setSelectedArtworkIds(new Set([filteredArtworks[idx].id]));
  };

  const toggleArtworkSelection = (artworkId: string) => {
    setSelectedArtworkIds((prev) => {
      const next = new Set(prev);
      if (next.has(artworkId)) {
        next.delete(artworkId);
      } else {
        next.add(artworkId);
      }
      return next;
    });
  };

  // Curator mode: the show's works held outside this collection, picked with
  // their own checkboxes. They join the editor's selection for printing.
  const [curatorSelectedIds, setCuratorSelectedIds] = useState<Set<string>>(() => new Set());
  const curatorWorkIds = curatorPanelOpen && curatorMode ? curatorMode.works.map((w) => w.artwork.id) : [];
  const curatorSelectedCount = curatorWorkIds.filter((id) => curatorSelectedIds.has(id)).length;
  const toggleCuratorSelection = (artworkId: string) => {
    setCuratorSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(artworkId)) next.delete(artworkId);
      else next.add(artworkId);
      return next;
    });
  };
  /** What curator mode's Print menu prints: selected works in view plus selected show works. */
  const curatorPrintIds = new Set([
    ...visibleArtworkIds,
    ...curatorWorkIds.filter((id) => curatorSelectedIds.has(id)),
  ]);

  const handleSelectAll = () => {
    setSelectedArtworkIds(new Set(filteredArtworks.map((artwork) => artwork.id)));
    if (curatorPanelOpen) setCuratorSelectedIds(new Set(curatorWorkIds));
  };

  const handleClearSelection = () => {
    setSelectedArtworkIds(new Set());
    setCuratorSelectedIds(new Set());
  };

  const toggleOptionalPrimaryField = (field: OptionalPrimaryField) => {
    setOptionalPrimaryFields((prev) => {
      const next = new Set(prev);
      if (next.has(field)) {
        next.delete(field);
      } else {
        next.add(field);
      }
      return next;
    });
  };

  const handleMarkSold = async (artworkId: string) => {
    const data = artworkData[artworkId];
    if (!data) return;
    const dateStr = soldDates[artworkId] ?? todayIso;
    const note = (soldNotes[artworkId] ?? '').trim();
    const priceStr = (soldPrices[artworkId] ?? '').trim();
    const currency = (soldCurrencies[artworkId] ?? 'USD').trim().toUpperCase() || 'USD';
    const selection = soldToSelections[artworkId] ?? null;

    let priceCents: number | null = null;
    if (priceStr) {
      const parsed = Number(priceStr.replace(/,/g, ''));
      if (Number.isFinite(parsed) && parsed >= 0) {
        priceCents = Math.round(parsed * 100);
      } else {
        setSellErrors((prev) => ({
          ...prev,
          [artworkId]: 'Enter a valid price (numbers only, e.g. 1200 or 1200.50)',
        }));
        return;
      }
    }

    setSellErrors((prev) => ({ ...prev, [artworkId]: null }));
    setSellingIds((prev) => {
      const next = new Set(prev);
      next.add(artworkId);
      return next;
    });

    console.log('[Collection] handleMarkSold started', {
      artworkId,
      hasBuyerAccount: !!selection?.accountId,
      hasEmail: !!selection?.email,
      priceCents,
    });

    try {
      const result = await markArtworkSold({
        artworkId,
        soldTo: selection
          ? {
              accountId: selection.accountId ?? null,
              email: selection.email ?? null,
              name: selection.name ?? null,
            }
          : undefined,
        priceCents,
        currency,
        soldAt: new Date(dateStr + 'T12:00:00').toISOString(),
        notes: note || null,
        soldByDisplay: data.sold_by || null,
        metadata: { source: 'collection_editor' },
      });

      if (!result.success) {
        setSellErrors((prev) => ({
          ...prev,
          [artworkId]: result.error || 'Failed to mark as sold',
        }));
        return;
      }

      const formattedDate = new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
      const buyerLabel = selection?.name
        ? ` to ${selection.name}`
        : selection?.email
        ? ` to ${selection.email}`
        : '';
      const priceLabel = priceCents
        ? ` for ${currency} ${(priceCents / 100).toLocaleString()}`
        : '';
      const entry = note
        ? `Sold${buyerLabel}${priceLabel}, ${formattedDate} — ${note}`
        : `Sold${buyerLabel}${priceLabel}, ${formattedDate}`;
      const existing = (data.auction_history || '').trim();
      const updated = existing ? `${existing}\n${entry}` : entry;

      updateField(artworkId, 'auction_history', updated);
      updateField(artworkId, 'is_sold', true);
      setSoldNotes((prev) => ({ ...prev, [artworkId]: '' }));
      setSoldPrices((prev) => ({ ...prev, [artworkId]: '' }));
      setSoldToSelections((prev) => ({ ...prev, [artworkId]: null }));

      console.log('[Collection] handleMarkSold completed', { artworkId });
    } catch (err) {
      console.error('[Collection] handleMarkSold failed', err);
      setSellErrors((prev) => ({
        ...prev,
        [artworkId]: (err as Error).message || 'Failed to mark as sold',
      }));
    } finally {
      setSellingIds((prev) => {
        const next = new Set(prev);
        next.delete(artworkId);
        return next;
      });
    }
  };

  const handlePublishDraft = async (artworkId: string) => {
    const artwork = artworks.find((a) => a.id === artworkId);
    const row = artworkData[artworkId];
    const exhibitionId = row?.exhibition_id ?? null;
    console.log('[Collection] publish draft from spreadsheet started', {
      artworkId,
      exhibitionId,
    });

    if (!artwork || !row) return;

    if (!exhibitionId) {
      toast.error('Link this listing to an exhibition (and save if you just changed it) before publishing.');
      return;
    }

    if (publishingArtworkId) return;
    setPublishingArtworkId(artworkId);
    try {
      const result = await publishExhibitionListing({ exhibitionId, artworkId });
      if (!result.success) {
        console.error('[Collection] publish draft from spreadsheet failed', result.error);
        toast.error(result.error);
        return;
      }
      console.log('[Collection] publish draft from spreadsheet success', { artworkId });
      toast.success('Listing published to the show.');
      router.refresh();
    } catch (e: unknown) {
      console.error('[Collection] publish draft from spreadsheet threw', e);
      toast.error(e instanceof Error ? e.message : 'Failed to publish');
    } finally {
      setPublishingArtworkId(null);
    }
  };

  const handleArtworkImageSelected = (artworkId: string, file: File | null) => {
    if (!file || file.size === 0) return;
    if (uploadingImageId) return;

    // iPhone photo-library picks often have an empty type or image/heic.
    if (!isLikelyImageFile(file)) {
      toast.error('Please select an image file');
      return;
    }

    setUploadingImageId(artworkId);
    startTransition(async () => {
      try {
        // Vercel rejects Server Action bodies over ~4.5MB before the action runs,
        // and HEIC doesn't display everywhere: convert + compress in the browser.
        const prepared = await prepareImageForUpload(file);
        if (prepared.size > MAX_UPLOAD_IMAGE_BYTES) {
          console.warn('[Collection] image too large after compression', {
            artworkId,
            name: file.name,
            beforeBytes: file.size,
            afterBytes: prepared.size,
          });
          toast.error('Photo is too large to upload. Please choose an image under 4 MB.');
          return;
        }
        const fd = new FormData();
        fd.append('image', prepared);
        const res = await updateArtworkImage(artworkId, fd);
        if (!res.success) {
          toast.error(res.error ?? 'Failed to upload photo');
          return;
        }
        toast.success(res.sentToArtist ? `Photo updated. ${res.sentToArtist} was notified and can add it to their certificate.` : 'Photo updated');
        router.refresh();
      } catch (e: unknown) {
        console.error('[Collection] image upload failed', e);
        toast.error(e instanceof Error ? e.message : 'Failed to upload photo');
      } finally {
        setUploadingImageId(null);
      }
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(false);

    startTransition(async () => {
      try {
        const updates: Array<{ artworkId: string; updates: any }> = [];
        const targetArtworks = visibleArtworks;

        if (targetArtworks.length === 0) {
          setError('Select at least one artwork to edit.');
          return;
        }

        for (const artwork of targetArtworks) {
          const data = artworkData[artwork.id];
          if (!data) continue;
          if (!data.title.trim()) {
            setError(
              `Title is required. Add a title for the row that currently shows "${artwork.title || 'Untitled'}".`,
            );
            return;
          }
        }

        // Links save on their own, not through the provenance update.
        const linkUpdates: Array<{ artworkId: string; links: CollectionLink[] }> = [];
        for (const artwork of targetArtworks) {
          const data = artworkData[artwork.id];
          if (!data) continue;
          const cleaned = cleanArtworkLinks(data.links);
          if (!cleaned) {
            setError(`Check the links on "${data.title || artwork.title || 'Untitled'}". One is not a usable link.`);
            return;
          }
          const original = readCollectionLinks(artwork.links, MAX_ARTWORK_LINKS);
          const key = (ls: CollectionLink[]) => JSON.stringify(ls.map((l) => [l.label, l.url]));
          if (key(cleaned) !== key(original)) linkUpdates.push({ artworkId: artwork.id, links: cleaned });
        }

        // Build update objects for each artwork
        for (const artwork of targetArtworks) {
          const data = artworkData[artwork.id];
          if (!data) continue;

          const update: any = {};

          // Only include fields that have changed from original
          if (data.title.trim() !== (artwork.title || '')) {
            update.title = data.title.trim();
          }
          if (data.artist_name !== (artwork.artist_name || '')) {
            update.artist_name = data.artist_name.trim() || null;
          }
          if (data.description !== (artwork.description || '')) {
            update.description = data.description.trim() || null;
          }
          if (data.creation_date !== (artwork.creation_date ? artwork.creation_date.split('T')[0] : '')) {
            update.creationDate = data.creation_date || null;
          }
          if (data.medium !== (artwork.medium || '')) {
            update.medium = data.medium.trim() || null;
          }
          if (data.dimensions !== (artwork.dimensions || '')) {
            update.dimensions = normalizeDimensionsInput(data.dimensions) || null;
          }
          if (data.former_owners !== (artwork.former_owners || '')) {
            update.formerOwners = data.former_owners.trim() || null;
          }
          if (data.auction_history !== (artwork.auction_history || '')) {
            update.auctionHistory = data.auction_history.trim() || null;
          }
          const initialExhibitionId =
            initialExhibitionIdByArtworkId[artwork.id] ?? null;
          if (data.exhibition_id !== initialExhibitionId) {
            update.exhibitionId = data.exhibition_id;
            update.previousExhibitionId = initialExhibitionId;
          }
          if (data.exhibition_history !== (artwork.exhibition_history || '')) {
            update.exhibitionHistory = data.exhibition_history.trim() || null;
          }
          if (data.historic_context !== (artwork.historic_context || '')) {
            update.historicContext = data.historic_context.trim() || null;
          }
          if (data.celebrity_notes !== (artwork.celebrity_notes || '')) {
            update.celebrityNotes = data.celebrity_notes.trim() || null;
          }
          if (data.value !== (artwork.value || '')) {
            update.value = data.value.trim() || null;
          }
          if (data.edition !== (artwork.edition || '')) {
            update.edition = data.edition.trim() || null;
          }
          if (data.production_location !== (artwork.production_location || '')) {
            update.productionLocation = data.production_location.trim() || null;
          }
          if (data.classification !== (artwork.classification || '')) {
            update.classification = data.classification.trim() || null;
          }
          if (data.credit_line !== (artwork.credit_line || '')) {
            update.creditLine = data.credit_line.trim() || null;
          }
          if (data.accession_number !== (artwork.accession_number || '')) {
            update.accessionNumber = data.accession_number.trim() || null;
          }
          if (data.image_dimensions !== (artwork.image_dimensions || '')) {
            update.imageDimensions = normalizeDimensionsInput(data.image_dimensions) || null;
          }
          if (data.owned_by !== (artwork.owned_by || '')) {
            update.ownedBy = data.owned_by.trim() || null;
          }
          if (data.sold_by !== (artwork.sold_by || '')) {
            update.soldBy = data.sold_by.trim() || null;
          }
          if (data.is_public !== artwork.is_public) {
            update.isPublic = data.is_public;
          }
          if (data.value_is_public !== artwork.value_is_public) {
            update.valueIsPublic = data.value_is_public;
          }
          if (data.owned_by_is_public !== artwork.owned_by_is_public) {
            update.ownedByIsPublic = data.owned_by_is_public;
          }
          if (data.sold_by_is_public !== artwork.sold_by_is_public) {
            update.soldByIsPublic = data.sold_by_is_public;
          }
          if (data.is_sold !== (artwork.is_sold ?? false)) {
            update.isSold = data.is_sold;
          }
          const parsedOrder = data.display_order !== '' ? parseInt(data.display_order, 10) : null;
          const originalOrder = artwork.display_order ?? null;
          if (parsedOrder !== originalOrder) {
            update.displayOrder = isNaN(parsedOrder as number) ? null : parsedOrder;
          }

          if (Object.keys(update).length > 0) {
            updates.push({ artworkId: artwork.id, updates: update });
          }
        }

        if (updates.length === 0 && linkUpdates.length === 0) {
          setError('No changes detected. Please make at least one change to save.');
          return;
        }

        // Update each artwork individually
        let successCount = 0;
        const errors: string[] = [];

        for (const { artworkId, links } of linkUpdates) {
          const res = await saveArtworkLinks(artworkId, links);
          const title = artworks.find((a) => a.id === artworkId)?.title || artworkId;
          if (!res.success) errors.push(`${title}: ${res.error}`);
          else if (!updates.some((u) => u.artworkId === artworkId)) successCount++;
        }

        for (const { artworkId, updates: updateData } of updates) {
          try {
            const result = await batchUpdateProvenance([artworkId], updateData);
            if (!result.error && result.sentToArtistCount) {
              toast.info(
                `Changes to "${artworks.find((a) => a.id === artworkId)?.title || 'a Certificate of Show'}" were saved. The artist was notified and can add them to their certificate.`,
              );
            }
            if (result.error) {
              errors.push(`${artworks.find(a => a.id === artworkId)?.title || artworkId}: ${result.error}`);
            } else {
              successCount++;
            }
          } catch (e) {
            console.error('[SpreadsheetEditForm] Batch update failed for artwork', artworkId, e);
            errors.push(`${artworks.find(a => a.id === artworkId)?.title || artworkId}: ${e instanceof Error ? e.message : 'Unknown error'}`);
          }
        }

        if (errors.length > 0 && successCount === 0) {
          setError(`Failed to update artworks: ${errors.join(', ')}`);
        } else if (errors.length > 0) {
          setError(`Updated ${successCount} artworks, but some failed: ${errors.join(', ')}`);
        } else {
          setSuccess(true);
          setTimeout(() => {
            router.push('/artworks/my');
          }, 2000);
        }
      } catch (e) {
        console.error('[SpreadsheetEditForm] Submit failed', e);
        setError('Something went wrong. Please try again.');
      }
    });
  };

  const handleBulkAssignToExhibition = () => {
    if (!assignExhibitionId) return;
    const targetIds = Array.from(selectedArtworkIds);
    if (targetIds.length === 0) {
      setError('Select at least one artwork to add to this exhibition.');
      return;
    }
    console.log('[Collection] bulk assign artworks to exhibition', {
      exhibitionId: assignExhibitionId,
      count: targetIds.length,
    });
    setArtworkData((prev) => {
      const next = { ...prev };
      for (const artworkId of targetIds) {
        const current = next[artworkId];
        if (!current) continue;
        next[artworkId] = { ...current, exhibition_id: assignExhibitionId };
      }
      return next;
    });
    // After assignment these rows are no longer "unassigned"; switch the viewer
    // to the new exhibition so the selection and the Save button both reflect
    // the pending changes the user is about to persist.
    setSelectedCollectionFilter(assignExhibitionId);
    setAssignConfirmation(targetIds.length);
    setError(null);
    if (typeof document !== 'undefined') {
      requestAnimationFrame(() => {
        const saveButton = document.querySelector<HTMLButtonElement>(
          'button[type="submit"][data-save-changes]',
        );
        saveButton?.scrollIntoView({ behavior: 'smooth', block: 'end' });
      });
    }
  };

  const handleSkipAssign = () => {
    router.replace('/artworks/my');
  };

  const bulkEditFieldDef = BULK_EDIT_FIELDS.find((f) => f.key === bulkEditFieldKey)!;

  const handleBulkApplyField = () => {
    const targetIds = Array.from(selectedArtworkIds);
    if (targetIds.length === 0) {
      setError('Select at least one artwork above to bulk edit.');
      return;
    }
    const nextValue: ArtworkFormData[typeof bulkEditFieldDef.key] =
      bulkEditFieldDef.kind === 'boolean' ? bulkEditBoolValue : bulkEditTextValue;

    setArtworkData((prev) => {
      const next = { ...prev };
      for (const artworkId of targetIds) {
        const current = next[artworkId];
        if (!current) continue;
        next[artworkId] = { ...current, [bulkEditFieldDef.key]: nextValue };
      }
      return next;
    });

    setError(null);
    toast.success(
      `Set "${bulkEditFieldDef.label}" for ${targetIds.length} selected artwork${targetIds.length === 1 ? '' : 's'}. Review below, then Save changes.`,
    );
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 w-full max-w-full overflow-x-hidden">
      {isAssignFlow && assignExhibitionId && (
        <div className="sticky top-0 z-30 -mx-4 px-4 sm:mx-0 sm:px-0">
          <div className="rounded-2xl border border-ink/20 bg-ink text-parchment shadow-lg px-4 py-4 sm:px-5 sm:py-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div className="flex items-start gap-3 min-w-0">
                <span className="mt-0.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-parchment/10">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div className="min-w-0 space-y-1">
                  <p className="text-[11px] font-landing font-light tracking-[0.28em] uppercase text-parchment/70">
                    New exhibition
                  </p>
                  <p className="font-display text-lg sm:text-xl font-semibold truncate">
                    Add artworks to {assignExhibitionTitle || 'your exhibition'}
                  </p>
                  <p className="font-serif text-sm text-parchment/80">
                    Tap the unassigned thumbnails below to select pieces, then press Assign selected. Save changes when you are done.
                  </p>
                  {assignConfirmation !== null && (
                    <p className="font-serif text-xs text-parchment/85">
                      Queued {assignConfirmation} {assignConfirmation === 1 ? 'artwork' : 'artworks'} for this exhibition. Scroll down and hit Save changes to persist.
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap sm:shrink-0">
                <Button
                  type="button"
                  onClick={handleBulkAssignToExhibition}
                  disabled={selectedArtworkIds.size === 0}
                  className="bg-parchment text-ink hover:bg-parchment/90 font-serif h-10 px-4 text-sm disabled:opacity-60"
                >
                  Assign selected ({selectedArtworkIds.size})
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleSkipAssign}
                  className="border-parchment/40 bg-transparent text-parchment hover:bg-parchment/10 font-serif h-10 px-4 text-sm"
                >
                  Skip for now
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      {error && (
        <Alert variant="destructive" className="mb-6">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {success && (
        <Alert className="mb-6 bg-green-50 border-green-200">
          <AlertDescription className="text-green-800">
            Successfully updated artworks! Redirecting...
          </AlertDescription>
        </Alert>
      )}

      <div className="space-y-3">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <p className="text-sm text-ink/70 font-serif leading-relaxed">
            Swipe the row to browse pieces, tap to select or deselect, then edit below.
          </p>
          <div className="grid w-full gap-3 sm:grid-cols-2 lg:w-auto lg:min-w-0">
            <div className="w-full min-w-0 sm:w-[280px]">
              <p className="text-xs text-ink/60 font-serif mb-1">Collection in viewer</p>
              <Select
                value={selectedCollectionFilter}
                onValueChange={setSelectedCollectionFilter}
              >
                <SelectTrigger className="font-serif h-9 border-wine/20">
                  <SelectValue placeholder="All collections" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__" className="font-serif">
                    All collections
                  </SelectItem>
                  <SelectItem value="__unassigned__" className="font-serif">
                    Unassigned artworks
                  </SelectItem>
                  {collectionOptions.map((collection) => (
                    <SelectItem
                      key={collection.id}
                      value={collection.id}
                      className="font-serif"
                    >
                      {collection.title}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {canCurateSelected && (
                <label className="mt-2 flex items-center gap-2 font-serif text-xs text-ink/70">
                  <Switch
                    checked={curatorPanelOpen}
                    onCheckedChange={setCuratorMode}
                    disabled={curatorNavPending}
                    aria-label="Curator mode: show every work in this exhibition"
                  />
                  Curator mode
                  {curatorNavPending && <Loader2 className="h-3 w-3 animate-spin" aria-hidden />}
                  <span className="text-ink/45">· every work in the show</span>
                </label>
              )}
            </div>
            <div className="w-full min-w-0 sm:w-[280px]">
              <p className="text-xs text-ink/60 font-serif mb-1">Search artworks</p>
              <Input
                value={artworkSearchTerm}
                onChange={(e) => setArtworkSearchTerm(e.target.value)}
                className="font-serif h-9 border-wine/20"
                placeholder="Title, artist, or cert #"
                aria-label="Search artworks in viewer"
              />
            </div>
          </div>
        </div>
        <div
          className="max-w-full overflow-x-auto pb-3 -mx-1 px-1 scroll-pl-3 scroll-pr-3 snap-x snap-mandatory [scrollbar-width:thin] sm:scroll-pl-0 sm:scroll-pr-0 sm:mx-0 sm:px-0"
          role="region"
          aria-label="Artwork thumbnails"
        >
          {filteredArtworks.length === 0 ? (
            <div className="py-8 text-center rounded-xl border border-dashed border-wine/20 bg-wine/[0.03]">
              <p className="text-sm text-ink/60 font-serif px-4">
                No artworks match this filter. Try “All collections” or clear search.
              </p>
            </div>
          ) : (
            <div className="flex gap-3 py-1">
              {filteredArtworks.map((artwork) => {
                const isSelected = selectedArtworkIds.has(artwork.id);
                const scopeKey = getActiveScopeKey();
                const canPinRegistryThumbnail =
                  senderRole === USER_ROLES.ARTIST
                    ? certificateEligibleForRegistryPhoto(
                        USER_ROLES.ARTIST,
                        artwork.certificate_type,
                      )
                    : senderRole === USER_ROLES.GALLERY
                      ? certificateEligibleForRegistryPhoto(
                          USER_ROLES.GALLERY,
                          artwork.certificate_type,
                        )
                      : false;
                const isRegistryPhoto =
                  canPinRegistryThumbnail &&
                  !!scopeKey &&
                  getActiveRegistryIds().includes(artwork.id);
                return (
                  <div key={artwork.id} className="group snap-start shrink-0 w-[min(9.25rem,calc(50vw-1.75rem))] sm:w-[132px]">
                    <button
                      type="button"
                      onClick={() => toggleArtworkSelection(artwork.id)}
                      className={cn(
                        'w-full p-2 rounded-xl border text-left transition-all touch-manipulation',
                        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-wine/40 focus-visible:ring-offset-2 focus-visible:ring-offset-parchment',
                        isSelected
                          ? 'border-wine bg-wine/10 shadow-sm ring-1 ring-wine/20'
                          : 'border-wine/20 bg-parchment/80 opacity-80 hover:opacity-100 active:scale-[0.99]',
                        isRegistryPhoto && 'ring-2 ring-wine/40',
                      )}
                      aria-pressed={isSelected}
                    >
                      <div className="relative w-full aspect-[4/3] min-h-[5.5rem] rounded-lg overflow-hidden border border-wine/20 bg-ink/5">
                        {artwork.image_url ? (
                          <Image
                            src={artwork.image_url}
                            alt={artwork.title || 'Artwork'}
                            fill
                            className="object-cover"
                            sizes="(max-width:640px) 45vw, 132px"
                            unoptimized
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center">
                            <span className="text-ink/40 text-xs font-serif">No Image</span>
                          </div>
                        )}
                        {isSelected ? (
                          <div className="absolute top-1 right-1 w-5 h-5 rounded-full bg-wine text-parchment flex items-center justify-center">
                            <Check className="w-3.5 h-3.5" />
                          </div>
                        ) : null}
                        {artwork.is_public === false ? (
                          <span
                            className={cn(
                              'absolute rounded px-1.5 py-0.5 bg-ink/70 text-[9px] font-serif text-parchment uppercase tracking-wide flex items-center gap-0.5',
                              isSelected ? 'bottom-1 right-1' : 'top-1 right-1',
                            )}
                            title="Private — only you can see this item"
                            aria-label="Private"
                          >
                            <Lock className="h-2.5 w-2.5" aria-hidden />
                            Private
                          </span>
                        ) : null}
                        {(artworkData[artwork.id]?.is_sold || artwork.is_sold) ? (
                          <span
                            className="absolute bottom-1 left-1 block h-2.5 w-2.5 rounded-full bg-[#b84040] ring-2 ring-white/70"
                            aria-label="Sold"
                            title="Sold"
                          />
                        ) : null}
                        {artwork.status === 'draft' ? (
                          <span
                            className="absolute bottom-1 right-1 rounded px-1.5 py-0.5 bg-black/55 text-[9px] font-serif font-medium text-amber-100 uppercase tracking-wide"
                            title="Draft listing — publish when ready"
                          >
                            Draft
                          </span>
                        ) : null}
                        {artwork.display_order != null ? (
                          <div className="absolute top-1 left-1 rounded px-1.5 py-0.5 bg-wine/80 text-parchment text-[9px] font-display font-bold">
                            #{artwork.display_order}
                          </div>
                        ) : null}
                        {canSetRegistryPhoto && canPinRegistryThumbnail && scopeKey && (
                          <RegistryPhotoToggle
                            artworkId={artwork.id}
                            mode={senderRole as 'artist' | 'gallery'}
                            galleryProfileId={senderRole === 'gallery' ? (scopeKey !== 'artist' ? scopeKey : undefined) : undefined}
                            isSelected={isRegistryPhoto}
                            gallerySelectedIds={
                              senderRole === USER_ROLES.GALLERY ? getActiveRegistryIds() : undefined
                            }
                            onSelectionChange={handleRegistrySelectionChange}
                          />
                        )}
                      </div>
                      <p className="mt-2 text-xs font-serif text-ink line-clamp-2 min-h-[2.25rem] text-left leading-snug">
                        {artwork.title || 'Untitled'}
                      </p>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {curatorPanelOpen && curatorMode && (
          <details
            open
            className="rounded-xl border border-wine/20 bg-wine/[0.03] p-4 [&_summary::-webkit-details-marker]:hidden"
          >
            <summary className="cursor-pointer list-none">
              <p className="text-[11px] font-serif uppercase tracking-widest text-wine/60">
                Curator mode · {curatorMode.title}
              </p>
              <p className="mt-1 font-serif text-sm text-ink/70">
                {curatorMode.works.length === 0
                  ? `All ${curatorMode.inCollectionCount} works in this show are in your collection above.`
                  : `${curatorMode.inCollectionCount} works in your collection above, and ${curatorMode.works.length} more in the show held by artists or others. Their changes go to the holder to accept.`}
              </p>
            </summary>
            {curatorMode.works.length > 0 && (
              <div className="mt-6">
                <CuratorWorksList
                  works={curatorMode.works}
                  exhibitionId={curatorMode.exhibitionId}
                  awaitingCosCount={curatorMode.awaitingCosCount}
                  selection={{ selectedIds: curatorSelectedIds, onToggle: toggleCuratorSelection }}
                />
              </div>
            )}
          </details>
        )}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <p className="text-xs text-ink/60 font-serif order-2 sm:order-1">
            {curatorPanelOpen && curatorWorkIds.length > 0
              ? `${visibleArtworks.length + curatorSelectedCount} selected of ${filteredArtworks.length + curatorWorkIds.length} in the show`
              : `${visibleArtworks.length} selected of ${filteredArtworks.length} in view`}
          </p>
          <div className="flex items-center gap-2 order-1 sm:order-2 justify-end sm:justify-start">
            <Button
              type="button"
              variant="outline"
              onClick={handleSelectAll}
              className="h-9 min-h-9 px-3 text-xs font-serif touch-manipulation sm:h-7 sm:min-h-0 sm:px-2"
            >
              Select all
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleClearSelection}
              className="h-9 min-h-9 px-3 text-xs font-serif touch-manipulation sm:h-7 sm:min-h-0 sm:px-2"
            >
              Clear
            </Button>
            {curatorPanelOpen && curatorMode?.printExhibition ? (
              <ExhibitionPrintMenu
                exhibition={curatorMode.printExhibition}
                ownerName={curatorMode.printOwnerName}
                selectedArtworkIds={curatorPrintIds}
              />
            ) : (
              <PrintMenu
                artworks={artworks}
                artworkData={artworkData}
                selectedArtworkIds={visibleArtworkIds}
                galleryName={galleryName}
              />
            )}
            <AddToListButton artworkIds={Array.from(visibleArtworkIds)} showQuickAdd={false} />
            <AuctionWorksMenu artworkIds={Array.from(visibleArtworkIds)} />
            <SendMenu
              selectedArtworkIds={visibleArtworkIds}
              senderRole={senderRole}
              galleryProfiles={galleryProfiles}
            />
          </div>
        </div>
      </div>

      {/* Bulk edit: stamp one field's value onto every currently selected artwork's row */}
      <div className="rounded-2xl border border-wine/15 bg-gradient-to-b from-parchment to-wine/[0.04] px-4 py-4 sm:px-5 space-y-3 shadow-sm">
        <div>
          <p className="text-xs font-display font-semibold uppercase tracking-wide text-wine">
            Bulk edit selected ({selectedArtworkIds.size})
          </p>
          <p className="text-xs text-ink/60 font-serif mt-1 max-w-2xl">
            Choose a field and a value, then apply it to every selected artwork at once instead of
            editing each row below individually. Review the rows, then hit Save changes to persist.
          </p>
        </div>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="w-full sm:w-[220px]">
            <p className="text-xs text-ink/60 font-serif mb-1">Field</p>
            <Select
              value={bulkEditFieldKey}
              onValueChange={(value) => {
                setBulkEditFieldKey(value as typeof bulkEditFieldKey);
                setBulkEditTextValue('');
                setBulkEditBoolValue(true);
              }}
            >
              <SelectTrigger className="font-serif h-9 border-wine/20">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {BULK_EDIT_FIELDS.map((field) => (
                  <SelectItem key={field.key} value={field.key} className="font-serif">
                    {field.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="w-full flex-1 min-w-0">
            <p className="text-xs text-ink/60 font-serif mb-1">Value</p>
            {bulkEditFieldDef.kind === 'boolean' ? (
              <Select
                value={bulkEditBoolValue ? 'yes' : 'no'}
                onValueChange={(value) => setBulkEditBoolValue(value === 'yes')}
              >
                <SelectTrigger className="font-serif h-9 border-wine/20">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes" className="font-serif">
                    Yes
                  </SelectItem>
                  <SelectItem value="no" className="font-serif">
                    No
                  </SelectItem>
                </SelectContent>
              </Select>
            ) : bulkEditFieldDef.kind === 'textarea' ? (
              <Textarea
                value={bulkEditTextValue}
                onChange={(e) => setBulkEditTextValue(e.target.value)}
                className="font-serif min-h-9 border-wine/20"
                rows={2}
                placeholder={`New ${bulkEditFieldDef.label.toLowerCase()} for all selected`}
              />
            ) : bulkEditFieldDef.key === 'medium' ? (
              <MediumInput
                value={bulkEditTextValue}
                onChange={setBulkEditTextValue}
                className="font-serif h-9 border-wine/20"
                placeholder="New medium for all selected"
                aria-label="New medium for all selected"
              />
            ) : (
              <Input
                value={bulkEditTextValue}
                onChange={(e) => setBulkEditTextValue(e.target.value)}
                type={
                  bulkEditFieldDef.kind === 'date'
                    ? 'date'
                    : bulkEditFieldDef.kind === 'number'
                      ? 'number'
                      : 'text'
                }
                className="font-serif h-9 border-wine/20"
                placeholder={`New ${bulkEditFieldDef.label.toLowerCase()} for all selected`}
              />
            )}
          </div>
          <Button
            type="button"
            onClick={handleBulkApplyField}
            disabled={selectedArtworkIds.size === 0}
            className="h-9 px-4 font-serif text-sm disabled:opacity-60 shrink-0"
          >
            Apply to {selectedArtworkIds.size} selected
          </Button>
        </div>
      </div>

      {/* Which extra fields appear in each row (below image, title, artist, description, value) */}
      <div className="rounded-2xl border border-wine/15 bg-gradient-to-b from-parchment to-wine/[0.04] px-4 py-4 sm:px-5 space-y-3 shadow-sm">
        <div>
          <p className="text-xs font-display font-semibold uppercase tracking-wide text-wine">
            Fields in each artwork row
          </p>
          <p className="text-xs text-ink/60 font-serif mt-1 max-w-2xl">
            Image, title, artist, description, and value are always shown. Tap a label to add or
            remove other fields—they appear in the same card under the value.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {OPTIONAL_PRIMARY_FIELDS.map((field) => {
            const active = optionalPrimaryFields.has(field);
            return (
              <Button
                key={field}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="sm"
                onClick={() => toggleOptionalPrimaryField(field)}
                className="font-serif text-xs h-9 sm:h-8 rounded-full border-wine/25 touch-manipulation"
                aria-pressed={active}
              >
                {OPTIONAL_PRIMARY_LABELS[field]}
              </Button>
            );
          })}
        </div>
      </div>

      {/* Mobile prev/next navigation — shown when exactly 1 artwork is in the detail panel */}
      {singleVisibleArtwork && currentFilteredIdx >= 0 && (
        <div className="flex items-center justify-between gap-3 lg:hidden">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigateToArtwork(currentFilteredIdx - 1)}
            disabled={currentFilteredIdx === 0}
            className="font-serif h-10 px-3 border-wine/25 touch-manipulation flex items-center gap-1.5 disabled:opacity-40"
            aria-label="Previous artwork"
          >
            <ChevronLeft className="h-4 w-4 shrink-0" />
            <span className="hidden xs:inline">Prev</span>
          </Button>
          <p className="text-xs font-serif text-ink/60 text-center min-w-0 truncate px-2">
            <span className="font-semibold text-ink/80">{singleVisibleArtwork.title || 'Untitled'}</span>
            <span className="text-ink/40 ml-1.5">
              {currentFilteredIdx + 1} / {filteredArtworks.length}
            </span>
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => navigateToArtwork(currentFilteredIdx + 1)}
            disabled={currentFilteredIdx === filteredArtworks.length - 1}
            className="font-serif h-10 px-3 border-wine/25 touch-manipulation flex items-center gap-1.5 disabled:opacity-40"
            aria-label="Next artwork"
          >
            <span className="hidden xs:inline">Next</span>
            <ChevronRight className="h-4 w-4 shrink-0" />
          </Button>
        </div>
      )}

      {/* Spreadsheet: one column per artwork — core fields + toggled extras */}
      <div className="max-w-full overflow-x-auto border border-wine/15 rounded-2xl bg-parchment/70 shadow-sm">
        {visibleArtworks.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-ink/70 font-serif">
              Select one or more artworks above to edit.
            </p>
          </div>
        ) : (
          <table className="w-full min-w-0">
            <thead className="bg-wine/[0.08] sticky top-0 z-10 backdrop-blur-sm">
              <tr>
                <th className="px-3 py-3 sm:px-5 sm:py-3.5 text-left text-xs sm:text-sm font-display text-wine font-bold tracking-wide uppercase border-b border-wine/15">
                  Artwork details
                </th>
              </tr>
            </thead>
            <tbody>
              {visibleArtworks.map((artwork) => {
                const data = artworkData[artwork.id];
                if (!data) return null;

                const optionalOrdered = OPTIONAL_PRIMARY_FIELDS.filter((f) =>
                  optionalPrimaryFields.has(f),
                );

                return (
                  <tr
                    key={artwork.id}
                    className="border-b border-wine/10 bg-wine/10 hover:bg-wine/15"
                  >
                    <td className="px-3 py-4 sm:px-5 align-top">
                      <div className="max-w-xl min-w-0 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-2 mb-1">
                          <p className="text-[10px] text-ink/40 font-serif uppercase tracking-wide">
                            Editing
                          </p>
                          <div className="flex flex-wrap items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setPreviewArtworkId(artwork.id)}
                            className="flex items-center gap-1 rounded-full border border-wine/25 bg-parchment px-2.5 py-1 text-[11px] font-serif text-wine hover:bg-wine/10 hover:border-wine/50 transition-colors touch-manipulation"
                            aria-label="Preview certificate"
                          >
                            <Eye className="h-3 w-3" />
                            Preview certificate
                          </button>
                          {(senderRole === 'gallery' || senderRole === 'institution') &&
                          artwork.status === 'draft' ? (
                            <Button
                              type="button"
                              size="sm"
                              disabled={
                                publishingArtworkId === artwork.id ||
                                !Boolean((data.exhibition_id || '').trim()) ||
                                !Boolean((artwork.title || '').trim()) ||
                                !Boolean((artwork.image_url || '').trim())
                              }
                              title={
                                !Boolean((data.exhibition_id || '').trim())
                                  ? 'Choose an exhibition for this listing in “Exhibition link” and save any changes first.'
                                  : !Boolean((artwork.title || '').trim()) ||
                                      !Boolean((artwork.image_url || '').trim())
                                    ? 'Add a saved title and photo before publishing.'
                                    : undefined
                              }
                              className="font-serif text-[11px] h-8 px-2.5 shrink-0 bg-wine text-parchment hover:bg-wine/90 flex items-center gap-1"
                              onClick={() => handlePublishDraft(artwork.id)}
                            >
                              {publishingArtworkId === artwork.id ? (
                                <>
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                                  Publishing…
                                </>
                              ) : (
                                'Publish'
                              )}
                            </Button>
                          ) : null}
                          </div>
                        </div>

                        <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                          {(() => {
                            const scopeKey = getActiveScopeKey();
                            const canPinRegistryThumbnail =
                              senderRole === USER_ROLES.ARTIST
                                ? certificateEligibleForRegistryPhoto(
                                    USER_ROLES.ARTIST,
                                    artwork.certificate_type,
                                  )
                                : senderRole === USER_ROLES.GALLERY
                                  ? certificateEligibleForRegistryPhoto(
                                      USER_ROLES.GALLERY,
                                      artwork.certificate_type,
                                    )
                                  : false;
                            const isPanelRegistryPhoto =
                              canPinRegistryThumbnail &&
                              !!scopeKey &&
                              getActiveRegistryIds().includes(artwork.id);
                            const isUploadingImage = uploadingImageId === artwork.id;
                            return (
                              <div className="group/image mx-auto sm:mx-0 flex-shrink-0 space-y-2">
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  ref={(el) => {
                                    imageUploadRefs.current[artwork.id] = el;
                                  }}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] ?? null;
                                    handleArtworkImageSelected(artwork.id, f);
                                    e.target.value = '';
                                  }}
                                />
                                <input
                                  type="file"
                                  accept="image/*"
                                  capture="environment"
                                  className="hidden"
                                  ref={(el) => {
                                    imageCameraRefs.current[artwork.id] = el;
                                  }}
                                  onChange={(e) => {
                                    const f = e.target.files?.[0] ?? null;
                                    handleArtworkImageSelected(artwork.id, f);
                                    e.target.value = '';
                                  }}
                                />
                                {artwork.image_url ? (
                                  <div
                                    className={cn(
                                      'relative w-full max-w-[11rem] aspect-square sm:max-w-none sm:w-20 sm:h-20 sm:aspect-auto rounded-xl sm:rounded-lg overflow-hidden border border-wine/20 shadow-sm',
                                      isPanelRegistryPhoto && 'ring-2 ring-wine/40',
                                    )}
                                  >
                                    <Image
                                      src={artwork.image_url}
                                      alt={data.title || artwork.title}
                                      fill
                                      className="object-cover"
                                      sizes="(max-width:640px) 90vw, 80px"
                                      unoptimized
                                    />
                                    {isUploadingImage && (
                                      <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                                        <Loader2 className="h-6 w-6 text-white animate-spin" aria-hidden />
                                      </div>
                                    )}
                                    {canSetRegistryPhoto && canPinRegistryThumbnail && scopeKey && (
                                      <RegistryPhotoToggle
                                        artworkId={artwork.id}
                                        mode={senderRole as 'artist' | 'gallery'}
                                        galleryProfileId={
                                          senderRole === 'gallery'
                                            ? scopeKey !== 'artist'
                                              ? scopeKey
                                              : undefined
                                            : undefined
                                        }
                                        isSelected={isPanelRegistryPhoto}
                                        gallerySelectedIds={
                                          senderRole === USER_ROLES.GALLERY
                                            ? getActiveRegistryIds()
                                            : undefined
                                        }
                                        onSelectionChange={handleRegistrySelectionChange}
                                      />
                                    )}
                                    <button
                                      type="button"
                                      disabled={isUploadingImage || pending}
                                      onClick={() => imageUploadRefs.current[artwork.id]?.click()}
                                      className="absolute inset-x-0 bottom-0 py-1.5 bg-black/55 text-white text-[10px] font-serif opacity-0 group-hover/image:opacity-100 transition-opacity disabled:cursor-not-allowed"
                                    >
                                      Change photo
                                    </button>
                                  </div>
                                ) : (
                                  <div className="w-full max-w-[11rem] aspect-square sm:max-w-none sm:w-20 sm:h-20 sm:aspect-auto flex-shrink-0 rounded-xl sm:rounded-lg border border-dashed border-wine/25 bg-ink/5 flex flex-col items-center justify-center gap-2 p-2 relative">
                                    {isUploadingImage ? (
                                      <Loader2 className="h-6 w-6 text-wine/60 animate-spin" aria-hidden />
                                    ) : (
                                      <>
                                        <span className="text-ink/30 text-xs font-serif text-center">
                                          No image
                                        </span>
                                        <div className="flex flex-col gap-1.5 w-full max-w-[9rem]">
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={pending}
                                            className="font-serif text-[10px] h-7 border-wine/25 px-2"
                                            onClick={() => imageUploadRefs.current[artwork.id]?.click()}
                                          >
                                            <Upload className="h-3 w-3 mr-1" />
                                            Upload
                                          </Button>
                                          <Button
                                            type="button"
                                            variant="outline"
                                            size="sm"
                                            disabled={pending}
                                            className="font-serif text-[10px] h-7 border-wine/25 px-2"
                                            onClick={() => imageCameraRefs.current[artwork.id]?.click()}
                                          >
                                            <Camera className="h-3 w-3 mr-1" />
                                            Take photo
                                          </Button>
                                        </div>
                                      </>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                          <div className="min-w-0 flex-1 space-y-2 w-full">
                            <div className="space-y-1">
                              <Label className="text-xs font-serif text-ink/60">Title</Label>
                              <Input
                                value={data.title}
                                onChange={(e) =>
                                  updateField(artwork.id, 'title', e.target.value)
                                }
                                className="font-display font-semibold text-wine text-sm h-9 border-wine/20"
                                placeholder="Artwork title"
                                aria-label="Artwork title"
                              />
                            </div>
                            {artwork.certificate_number ? (
                              <p className="text-xs text-ink/50 font-serif truncate">
                                {artwork.certificate_number}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-serif text-ink/60">Artist</Label>
                          <Input
                            value={data.artist_name}
                            onChange={(e) =>
                              updateField(artwork.id, 'artist_name', e.target.value)
                            }
                            className="font-serif text-sm h-9 border-wine/20"
                            placeholder="Artist name"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-serif text-ink/60">Description</Label>
                          <Textarea
                            value={data.description}
                            onChange={(e) =>
                              updateField(artwork.id, 'description', e.target.value)
                            }
                            className="font-serif text-sm min-h-[72px] border-wine/20 resize-y"
                            placeholder="Description"
                            rows={3}
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-serif text-ink/60">Value</Label>
                          <Input
                            value={data.value}
                            onChange={(e) => updateField(artwork.id, 'value', e.target.value)}
                            className="font-serif text-sm h-9 border-wine/20"
                            placeholder="$10,000"
                          />
                        </div>

                        {optionalOrdered.map((field) => (
                          <div
                            key={`${artwork.id}-${field}`}
                            className="space-y-1 pt-2 border-t border-wine/15"
                          >
                            {field === 'creation_date' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.creation_date}
                                </Label>
                                <Input
                                  type="date"
                                  value={data.creation_date}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'creation_date', e.target.value)
                                  }
                                  className="font-serif text-sm h-9 border-wine/20"
                                />
                              </>
                            ) : null}
                            {field === 'medium' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.medium}
                                </Label>
                                <MediumInput
                                  value={data.medium}
                                  onChange={(next) => updateField(artwork.id, 'medium', next)}
                                  className="font-serif text-sm h-9 border-wine/20"
                                  aria-label="Medium"
                                />
                              </>
                            ) : null}
                            {field === 'dimensions' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.dimensions}
                                </Label>
                                <DimensionsInput
                                  value={data.dimensions}
                                  onChange={(v) => updateField(artwork.id, 'dimensions', v)}
                                  inputClassName="font-serif text-sm h-9 border-wine/20"
                                  aria-label="Dimensions"
                                />
                              </>
                            ) : null}
                            {field === 'former_owners' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.former_owners}
                                </Label>
                                <Textarea
                                  value={data.former_owners}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'former_owners', e.target.value)
                                  }
                                  className="font-serif text-sm min-h-[60px] border-wine/20 resize-y"
                                  placeholder="Former owners"
                                  rows={2}
                                />
                              </>
                            ) : null}
                            {field === 'auction_history' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.auction_history}
                                </Label>
                                <Textarea
                                  value={data.auction_history}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'auction_history', e.target.value)
                                  }
                                  className="font-serif text-sm min-h-[60px] border-wine/20 resize-y"
                                  placeholder="Auction history"
                                  rows={2}
                                />
                              </>
                            ) : null}
                            {field === 'exhibition' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.exhibition}
                                </Label>
                                <ExhibitionCombobox
                                  artworkId={artwork.id}
                                  value={data.exhibition_id ?? null}
                                  options={linkableExhibitions}
                                  onChange={(v) => updateField(artwork.id, 'exhibition_id', v)}
                                />
                                <p className="text-[10px] text-ink/50 font-serif leading-tight">
                                  Optional link. Use exhibition history for free-text notes.
                                </p>
                              </>
                            ) : null}
                            {field === 'exhibition_history' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.exhibition_history}
                                </Label>
                                <Textarea
                                  value={data.exhibition_history}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'exhibition_history', e.target.value)
                                  }
                                  className="font-serif text-sm min-h-[60px] border-wine/20 resize-y"
                                  placeholder="Exhibitions and literature"
                                  rows={2}
                                />
                              </>
                            ) : null}
                            {field === 'historic_context' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.historic_context}
                                </Label>
                                <Textarea
                                  value={data.historic_context}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'historic_context', e.target.value)
                                  }
                                  className="font-serif text-sm min-h-[60px] border-wine/20 resize-y"
                                  placeholder="Historic context"
                                  rows={2}
                                />
                              </>
                            ) : null}
                            {field === 'celebrity_notes' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.celebrity_notes}
                                </Label>
                                <Textarea
                                  value={data.celebrity_notes}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'celebrity_notes', e.target.value)
                                  }
                                  className="font-serif text-sm min-h-[60px] border-wine/20 resize-y"
                                  placeholder="Celebrity notes"
                                  rows={2}
                                />
                              </>
                            ) : null}
                            {field === 'edition' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.edition}
                                </Label>
                                <Input
                                  value={data.edition}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'edition', e.target.value)
                                  }
                                  className="font-serif text-sm h-9 border-wine/20"
                                  placeholder="e.g., 1/10"
                                />
                              </>
                            ) : null}
                            {field === 'classification' ||
                            field === 'credit_line' ||
                            field === 'accession_number' ||
                            field === 'image_dimensions' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS[field]}
                                </Label>
                                {field === 'image_dimensions' ? (
                                  <DimensionsInput
                                    value={data.image_dimensions}
                                    onChange={(v) => updateField(artwork.id, 'image_dimensions', v)}
                                    inputClassName="font-serif text-sm h-9 border-wine/20"
                                    compact
                                  />
                                ) : (
                                  <Input
                                    value={data[field]}
                                    onChange={(e) => updateField(artwork.id, field, e.target.value)}
                                    className="font-serif text-sm h-9 border-wine/20"
                                    placeholder={
                                      field === 'classification'
                                        ? 'e.g., work on paper'
                                        : field === 'credit_line'
                                          ? 'e.g., Gift of the artist'
                                          : 'e.g., 2017.01.12'
                                    }
                                  />
                                )}
                              </>
                            ) : null}
                            {field === 'production_location' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.production_location}
                                </Label>
                                <Input
                                  value={data.production_location}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'production_location', e.target.value)
                                  }
                                  className="font-serif text-sm h-9 border-wine/20"
                                  placeholder="Where it was made"
                                />
                              </>
                            ) : null}
                            {field === 'owned_by' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.owned_by}
                                </Label>
                                <Input
                                  value={data.owned_by}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'owned_by', e.target.value)
                                  }
                                  className="font-serif text-sm h-9 border-wine/20"
                                  placeholder="Owner or collection"
                                />
                              </>
                            ) : null}
                            {field === 'sold_by' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.sold_by}
                                </Label>
                                <Input
                                  value={data.sold_by}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'sold_by', e.target.value)
                                  }
                                  className="font-serif text-sm h-9 border-wine/20"
                                  placeholder="Gallery or seller"
                                />
                              </>
                            ) : null}
                            {field === 'links' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.links}
                                </Label>
                                <ArtworkLinksField
                                  links={data.links}
                                  onChange={(next) => updateField(artwork.id, 'links', next)}
                                />
                              </>
                            ) : null}
                            {field === 'is_public' ? (
                              <div className="flex items-center justify-between gap-3 rounded-md border border-wine/20 bg-parchment/60 px-3 py-2">
                                <div>
                                  <Label className="text-xs font-serif text-ink/80">
                                    {OPTIONAL_PRIMARY_LABELS.is_public}
                                  </Label>
                                  <p className="text-[10px] text-ink/50 font-serif">
                                    Visible on your public profile when on.
                                  </p>
                                </div>
                                <Switch
                                  checked={data.is_public ?? false}
                                  onCheckedChange={(checked) =>
                                    updateField(artwork.id, 'is_public', checked)
                                  }
                                />
                              </div>
                            ) : null}
                            {field === 'received' ? (
                              <div className="rounded-md border border-wine/20 bg-wine/[0.03] p-3 space-y-2.5">
                                <div>
                                  <p className="text-xs font-serif font-medium text-ink/80">
                                    {OPTIONAL_PRIMARY_LABELS.received}
                                  </p>
                                  <p className="text-[10px] text-ink/50 font-serif mt-0.5 leading-snug">
                                    Stamps &ldquo;Received by {receiverName}&rdquo; into Former owners on Save.
                                  </p>
                                </div>
                                {/* Date */}
                                <Input
                                  type="date"
                                  value={receivedDates[artwork.id] ?? todayIso}
                                  onChange={(e) =>
                                    setReceivedDates((prev) => ({
                                      ...prev,
                                      [artwork.id]: e.target.value,
                                    }))
                                  }
                                  className="font-serif text-sm h-9 border-wine/20 w-full"
                                  aria-label="Date received"
                                />
                                {/* Note (optional) */}
                                <Input
                                  type="text"
                                  placeholder="Note (optional) — condition, location…"
                                  value={receivedNotes[artwork.id] ?? ''}
                                  onChange={(e) =>
                                    setReceivedNotes((prev) => ({
                                      ...prev,
                                      [artwork.id]: e.target.value,
                                    }))
                                  }
                                  className="font-serif text-xs h-8 border-wine/20 w-full placeholder:text-ink/30"
                                  aria-label="Received note"
                                />
                                {/* Button */}
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() => {
                                    const dateStr = receivedDates[artwork.id] ?? todayIso;
                                    const formattedDate = new Date(dateStr + 'T12:00:00').toLocaleDateString('en-US', {
                                      year: 'numeric',
                                      month: 'long',
                                      day: 'numeric',
                                    });
                                    const note = (receivedNotes[artwork.id] ?? '').trim();
                                    const entry = note
                                      ? `Received by ${receiverName}, ${formattedDate} — ${note}`
                                      : `Received by ${receiverName}, ${formattedDate}`;
                                    const existing = data.former_owners.trim();
                                    const updated = existing ? `${existing}\n${entry}` : entry;
                                    updateField(artwork.id, 'former_owners', updated);
                                    setReceivedStamped((prev) => new Set(prev).add(artwork.id));
                                    setReceivedNotes((prev) => ({ ...prev, [artwork.id]: '' }));
                                  }}
                                  className="font-serif text-xs h-8 w-full bg-wine text-parchment hover:bg-wine/90 whitespace-nowrap touch-manipulation"
                                >
                                  Mark as Received
                                </Button>
                                {receivedStamped.has(artwork.id) ? (
                                  <p className="text-[10px] text-green-700 font-serif">
                                    ✓ Stamped — hit Save changes to persist.
                                  </p>
                                ) : null}
                              </div>
                            ) : null}
                            {field === 'sold' ? (
                              <div className="rounded-md border border-wine/20 bg-wine/[0.03] p-3 space-y-2.5">
                                {data.is_sold ? (
                                  <div className="flex items-center gap-2 justify-between">
                                    <div className="flex items-center gap-2">
                                      <Tag className="h-3.5 w-3.5 text-ink/60 shrink-0" />
                                      <p className="text-xs font-serif font-medium text-ink/80">
                                        Marked as sold
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => updateField(artwork.id, 'is_sold', false)}
                                      className="text-[10px] font-serif text-ink/40 underline underline-offset-2 hover:text-ink/70 transition-colors touch-manipulation"
                                    >
                                      Undo
                                    </button>
                                  </div>
                                ) : (
                                  <>
                                    <div>
                                      <p className="text-xs font-serif font-medium text-ink/80">
                                        {OPTIONAL_PRIMARY_LABELS.sold}
                                      </p>
                                      <p className="text-[10px] text-ink/50 font-serif mt-0.5 leading-snug">
                                        Records a structured sale. If the buyer is on the platform or has an email, we send an ownership-transfer invite.
                                      </p>
                                    </div>
                                    <div className="space-y-1.5">
                                      <Label className="text-[10px] font-serif uppercase tracking-wide text-ink/50">
                                        Buyer
                                      </Label>
                                      <SoldToPicker
                                        value={soldToSelections[artwork.id] ?? null}
                                        onChange={(next) =>
                                          setSoldToSelections((prev) => ({ ...prev, [artwork.id]: next }))
                                        }
                                      />
                                    </div>
                                    <div className="grid grid-cols-3 gap-2">
                                      <div className="col-span-2 space-y-1.5">
                                        <Label className="text-[10px] font-serif uppercase tracking-wide text-ink/50">
                                          Price (optional)
                                        </Label>
                                        <Input
                                          type="text"
                                          inputMode="decimal"
                                          placeholder="e.g. 2500"
                                          value={soldPrices[artwork.id] ?? ''}
                                          onChange={(e) =>
                                            setSoldPrices((prev) => ({
                                              ...prev,
                                              [artwork.id]: e.target.value,
                                            }))
                                          }
                                          className="font-serif text-sm h-9 border-wine/20 w-full"
                                          aria-label="Sale price"
                                        />
                                      </div>
                                      <div className="space-y-1.5">
                                        <Label className="text-[10px] font-serif uppercase tracking-wide text-ink/50">
                                          Currency
                                        </Label>
                                        <Input
                                          type="text"
                                          maxLength={3}
                                          value={soldCurrencies[artwork.id] ?? 'USD'}
                                          onChange={(e) =>
                                            setSoldCurrencies((prev) => ({
                                              ...prev,
                                              [artwork.id]: e.target.value.toUpperCase(),
                                            }))
                                          }
                                          className="font-serif text-sm h-9 border-wine/20 w-full uppercase"
                                          aria-label="Sale currency"
                                        />
                                      </div>
                                    </div>
                                    <div className="space-y-1.5">
                                      <Label className="text-[10px] font-serif uppercase tracking-wide text-ink/50">
                                        Sale date
                                      </Label>
                                      <Input
                                        type="date"
                                        value={soldDates[artwork.id] ?? todayIso}
                                        onChange={(e) =>
                                          setSoldDates((prev) => ({ ...prev, [artwork.id]: e.target.value }))
                                        }
                                        className="font-serif text-sm h-9 border-wine/20 w-full"
                                        aria-label="Date sold"
                                      />
                                    </div>
                                    <Input
                                      type="text"
                                      placeholder="Note (optional) — venue, condition, terms…"
                                      value={soldNotes[artwork.id] ?? ''}
                                      onChange={(e) =>
                                        setSoldNotes((prev) => ({ ...prev, [artwork.id]: e.target.value }))
                                      }
                                      className="font-serif text-xs h-8 border-wine/20 w-full placeholder:text-ink/30"
                                      aria-label="Sold note"
                                    />
                                    {sellErrors[artwork.id] ? (
                                      <p className="text-[11px] text-red-700 font-serif">
                                        {sellErrors[artwork.id]}
                                      </p>
                                    ) : null}
                                    <Button
                                      type="button"
                                      size="sm"
                                      disabled={sellingIds.has(artwork.id)}
                                      onClick={() => handleMarkSold(artwork.id)}
                                      className="font-serif text-xs h-8 w-full bg-ink text-parchment hover:bg-ink/90 whitespace-nowrap touch-manipulation disabled:opacity-60"
                                    >
                                      {sellingIds.has(artwork.id) ? 'Recording sale…' : 'Mark as Sold'}
                                    </Button>
                                  </>
                                )}
                              </div>
                            ) : null}
                            {field === 'valuation' ? (
                              <RequestValuationRow artworkId={artwork.id} />
                            ) : null}
                            {field === 'order' ? (
                              <>
                                <Label className="text-xs font-serif text-ink/60">
                                  {OPTIONAL_PRIMARY_LABELS.order}
                                </Label>
                                <Input
                                  type="number"
                                  min="1"
                                  value={data.display_order}
                                  onChange={(e) =>
                                    updateField(artwork.id, 'display_order', e.target.value)
                                  }
                                  className="font-serif text-sm h-9 border-wine/20 w-24"
                                  placeholder="e.g., 1"
                                  aria-label="Display order"
                                />
                                <p className="text-[10px] text-ink/50 font-serif leading-snug">
                                  Sets the exhibition / collection display order. Lower numbers appear first.
                                </p>
                              </>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Certificate preview sheet */}
      <Sheet
        open={previewArtworkId !== null}
        onOpenChange={(open) => {
          if (!open) setPreviewArtworkId(null);
        }}
      >
        <SheetContent
          side="right"
          className="w-full sm:max-w-lg p-0 bg-parchment border-wine/20"
        >
          <SheetHeader className="sr-only">
            <SheetTitle>Certificate Preview</SheetTitle>
          </SheetHeader>
          {previewArtworkId && (() => {
            const previewArtwork = artworks.find((a) => a.id === previewArtworkId);
            const previewData = artworkData[previewArtworkId];
            if (!previewArtwork || !previewData) return null;
            const linkedExhibitionId = previewData.exhibition_id;
            const linkedExhibition = linkedExhibitionId
              ? (linkableExhibitions.find((e) => e.id === linkedExhibitionId) ?? null)
              : null;
            return (
              <CertificatePreviewPanel
                artwork={previewArtwork}
                data={previewData}
                exhibition={linkedExhibition}
                onClose={() => setPreviewArtworkId(null)}
              />
            );
          })()}
        </SheetContent>
      </Sheet>

      {/* Submit Button */}
      <div
        className={cn(
          'flex flex-col-reverse gap-3 sm:flex-row sm:justify-end sm:items-center',
          // Clear the native tab bar (--tabbar-h is 0 on the web).
          'sticky bottom-[calc(var(--tabbar-h,0px)+env(safe-area-inset-bottom,0px))] z-20 -mx-4 px-4 sm:mx-0 sm:px-0',
          'border-t border-wine/20 bg-parchment/95 backdrop-blur-md py-4',
          'pb-[max(1rem,env(safe-area-inset-bottom))] sm:pb-4',
        )}
      >
        <Button
          type="button"
          variant="outline"
          onClick={() => router.push('/artworks/my')}
          disabled={pending}
          className="font-serif h-11 w-full sm:h-10 sm:w-auto touch-manipulation"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          data-save-changes
          disabled={pending || visibleArtworks.length === 0}
          className="bg-wine text-parchment hover:bg-wine/90 font-serif h-11 w-full sm:h-10 sm:w-auto touch-manipulation"
        >
          {pending
            ? 'Saving...'
            : `Save changes (${visibleArtworks.length})`}
        </Button>
      </div>
    </form>
  );
}
