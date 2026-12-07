'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Plus, X, Image as ImageIcon, Search, ListPlus, Trash2, Camera, Upload, Loader2, Pencil } from 'lucide-react';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@kit/ui/tabs';
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@kit/ui/dialog';
import { EditorialDialogContent } from '~/components/editorial-dialog';
import { toast } from '@kit/ui/sonner';
import { useRouter } from 'next/navigation';
import {
  addArtworkToExhibition,
  removeArtworkFromExhibition,
} from '../_actions/manage-exhibition-artworks';
import { createQuickExhibitionListings } from '../_actions/create-exhibition-listings';
import { publishExhibitionListing } from '../_actions/publish-exhibition-listing';
import { updateExhibitionListing } from '../_actions/update-exhibition-listing';
import type { ExhibitionWithDetails } from '../_actions/get-exhibitions';
import { FindByPhotoDialog } from '~/app/artworks/_components/find-by-photo-dialog';
import { ReserveArtworkDialog } from './reserve-artwork-dialog';
import { ArrangeWorksDialog } from './arrange-works-dialog';
import { SoldDot } from '~/components/sold-dot';
import { AddToCartButton } from '~/app/cart/_components/add-to-cart-button';
import { BuyNowButton } from '~/app/cart/_components/buy-now-button';
import { formatPrice } from '~/lib/cart/format';
import { formatDimensions } from '~/lib/dimensions';
import { updateArtworkImage } from '~/app/artworks/edit-provenance/_actions/update-artwork-image';
import {
  isLikelyImageFile,
  prepareImageForUpload,
  MAX_UPLOAD_IMAGE_BYTES,
} from '~/lib/client-image-upload';

/** Visitor-side "request to reserve" settings; null when reserving is off. */
export interface ReserveOptions {
  contactPhone: string | null;
  /** Works the gallery has accepted a reservation for (shown as Reserved). */
  reservedArtworkIds: string[];
  defaultName?: string;
  defaultEmail?: string;
}

/**
 * Works that can be bought online, keyed by the id shown: through the show
 * (exhibitionId set) or through the work's own certificate (exhibitionId null).
 */
export interface SalesOptions {
  listings: Record<
    string,
    { priceCents: number | null; currency: string; purchasable: boolean; held: boolean; exhibitionId: string | null }
  >;
}

export function ExhibitionDetails({
  exhibition,
  isOwner,
  reserve,
  sales,
}: {
  exhibition: ExhibitionWithDetails;
  isOwner: boolean;
  reserve?: ReserveOptions | null;
  sales?: SalesOptions | null;
}) {
  const reservedIds = useMemo(
    () => new Set(reserve?.reservedArtworkIds ?? []),
    [reserve?.reservedArtworkIds],
  );
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [artistSearch, setArtistSearch] = useState('');
  const [filterNoImage, setFilterNoImage] = useState(false);

  const noImageCount = useMemo(
    () => exhibition.artworks.filter((a) => !a.image_url).length,
    [exhibition.artworks],
  );

  const visibleArtworks = useMemo(() => {
    let list = exhibition.artworks;
    if (filterNoImage) list = list.filter((a) => !a.image_url);
    const q = artistSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((artwork) => {
      const artist = artwork.artist_name?.trim().toLowerCase() ?? '';
      const title = artwork.title?.trim().toLowerCase() ?? '';
      return artist.includes(q) || title.includes(q);
    });
  }, [artistSearch, filterNoImage, exhibition.artworks]);

  const handleAddArtwork = async (artworkId: string) => {
    startTransition(async () => {
      try {
        await addArtworkToExhibition(exhibition.id, artworkId);
        toast.success('Artwork added to exhibition');
        router.refresh();
      } catch (error: unknown) {
        console.error('[ExhibitionDetails] Error adding artwork', error);
        toast.error(error instanceof Error ? error.message : 'Failed to add artwork');
      }
    });
  };

  const handleRemoveArtwork = async (artworkId: string) => {
    setRemovingId(artworkId);
    startTransition(async () => {
      try {
        await removeArtworkFromExhibition(exhibition.id, artworkId);
        toast.success('Artwork removed');
        router.refresh();
      } catch (error: unknown) {
        console.error('[ExhibitionDetails] Error removing artwork', error);
        toast.error(error instanceof Error ? error.message : 'Failed to remove artwork');
      } finally {
        setRemovingId(null);
      }
    });
  };

  // The show's managers open the Certificate of Show they issued for a work,
  // where they edit its photo and details; visitors see the artist's COA.
  const certificateHref = (artwork: { id: string; cosId?: string }) =>
    `/artworks/${isOwner && artwork.cosId ? artwork.cosId : artwork.id}/certificate`;

  if (exhibition.artworks.length === 0 && !isOwner) {
    return (
      <div className="text-center py-24 border border-dashed border-wine/15 rounded-2xl">
        <p className="text-[10px] uppercase tracking-widest text-ink/25 font-serif mb-3">
          No Works Listed
        </p>
        <p className="text-ink/35 font-serif text-sm">Artworks will appear here once added.</p>
      </div>
    );
  }

  return (
    <div>
      {isOwner && (
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-6">
          <div className="w-full sm:max-w-sm flex flex-col gap-2">
            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink/35" />
                <Input
                  value={artistSearch}
                  onChange={(e) => setArtistSearch(e.target.value)}
                  placeholder="Search by artist name or title…"
                  className="pl-9 font-serif"
                  aria-label="Search exhibition listings by artist name or title"
                  disabled={exhibition.artworks.length === 0}
                />
              </div>
              <button
                type="button"
                onClick={() => setFilterNoImage((v) => !v)}
                disabled={exhibition.artworks.length === 0}
                title={filterNoImage ? 'Show all artworks' : 'Show only artworks without a photo'}
                className={`shrink-0 flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-serif transition-colors ${
                  filterNoImage
                    ? 'border-wine bg-wine/10 text-wine'
                    : 'border-wine/20 bg-transparent text-ink/50 hover:border-wine/40 hover:text-ink disabled:opacity-40'
                }`}
              >
                <ImageIcon className="h-3.5 w-3.5" />
                No photo
                {noImageCount > 0 && (
                  <span className={`rounded-full px-1.5 py-0 text-[10px] font-medium ${filterNoImage ? 'bg-wine text-parchment' : 'bg-wine/10 text-wine'}`}>
                    {noImageCount}
                  </span>
                )}
              </button>
              {exhibition.artworks.length > 0 && (
                <FindByPhotoDialog
                  exhibitionId={exhibition.id}
                  trigger={
                    <button
                      type="button"
                      title="Identify a piece in this exhibition from a photo"
                      className="shrink-0 flex items-center gap-1.5 rounded-md border border-wine/20 bg-transparent px-2.5 py-1.5 text-xs font-serif text-ink/50 transition-colors hover:border-wine/40 hover:text-ink"
                    >
                      <Camera className="h-3.5 w-3.5" />
                      Find by photo
                    </button>
                  }
                />
              )}
              {exhibition.artworks.length > 1 && (
                <ArrangeWorksDialog exhibitionId={exhibition.id} artworks={exhibition.artworks} />
              )}
            </div>
            {exhibition.artworks.length === 0 ? (
              <p className="text-[11px] font-serif text-ink/45">
                Add listings below, then filter them here.
              </p>
            ) : artistSearch.trim() || filterNoImage ? (
              <p className="text-[11px] font-serif text-ink/45">
                {visibleArtworks.length === 0
                  ? 'No works match.'
                  : `${visibleArtworks.length} work${visibleArtworks.length === 1 ? '' : 's'} shown`}
              </p>
            ) : null}
          </div>
          <AddArtworkDialog
            exhibitionId={exhibition.id}
            onAdd={handleAddArtwork}
            existingArtworkIds={exhibition.artworks.map((a) => a.id)}
          />
        </div>
      )}

      {exhibition.artworks.length === 0 && isOwner && (
        <div className="text-center py-24 border border-dashed border-wine/15 rounded-2xl">
          <p className="text-[10px] uppercase tracking-widest text-ink/25 font-serif mb-3">
            No Works Yet
          </p>
          <p className="text-ink/35 font-serif text-sm">Add artworks to this exhibition using the button above.</p>
        </div>
      )}

      {exhibition.artworks.length > 0 && (
        <>
          {!isOwner && (
            <div className="flex justify-end mb-4">
              <FindByPhotoDialog exhibitionId={exhibition.id} />
            </div>
          )}
          <div className="columns-1 sm:columns-2 lg:columns-3 gap-4 md:gap-5 space-y-0">
          {visibleArtworks.map((artwork) => (
            <div
              key={artwork.id}
              className="group relative break-inside-avoid mb-4 md:mb-5 rounded-lg bg-parchment/60 overflow-hidden"
            >
              {!artwork.image_url && isOwner ? (
                <div className="relative">
                  <AddPhotoPlaceholder artworkId={artwork.cosId ?? artwork.id} title={artwork.title} />
                  {artwork.isSold && <SoldDot variant="overlay" />}
                </div>
              ) : (
              <Link href={certificateHref(artwork)} className="block relative overflow-hidden">
                {artwork.image_url ? (
                  <div className="relative w-full overflow-hidden">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={artwork.image_url}
                      alt={artwork.title}
                      className="w-full h-auto object-cover block transition-transform duration-700 group-hover:scale-[1.02]"
                      loading="lazy"
                    />
                  </div>
                ) : (
                  <div className="aspect-[4/3] flex items-center justify-center bg-wine/5">
                    <ImageIcon className="h-10 w-10 text-wine/20" />
                  </div>
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/20 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-300 pointer-events-none" />
                {artwork.isSold && <SoldDot variant="overlay" />}
              </Link>
              )}

              {(artwork.title ||
                artwork.description ||
                artwork.artist_name ||
                artwork.dimensions ||
                artwork.listPriceDisplay ||
                reserve ||
                sales ||
                isOwner ||
                artwork.status === 'draft') && (
                <div className="px-4 pt-3 pb-4 border-t border-wine/10">
                  <Link href={certificateHref(artwork)} className="block hover:bg-wine/[0.03] -mx-2 px-2 rounded-md transition-colors">
                    {artwork.title && (
                      <p className="font-serif text-sm font-semibold text-ink leading-snug line-clamp-2 group-hover:text-wine transition-colors">
                        {artwork.title}
                      </p>
                    )}
                  </Link>

                  {isOwner && artwork.status === 'draft' ? (
                    <EditableArtistName
                      exhibitionId={exhibition.id}
                      artworkId={artwork.id}
                      initialName={artwork.artist_name}
                    />
                  ) : artwork.artist_name?.trim() ? (
                    <p className="font-serif text-sm text-ink/65 leading-snug mt-0.5">
                      {artwork.artist_name.trim()}
                    </p>
                  ) : null}

                  {artwork.description && (
                    <Link
                      href={certificateHref(artwork)}
                      className="block hover:bg-wine/[0.03] -mx-2 px-2 rounded-md transition-colors"
                    >
                      <p className="font-serif text-xs text-ink/50 leading-relaxed line-clamp-3 mt-1">
                        {artwork.description}
                      </p>
                    </Link>
                  )}

                  {(artwork.isSold || artwork.listPriceDisplay || sales?.listings[artwork.id]?.purchasable || artwork.dimensions || (isOwner && artwork.status === 'draft')) && (
                    <div className="flex flex-wrap gap-x-3 gap-y-1 mt-2 text-[11px] font-serif text-ink/45">
                      {artwork.isSold ? (
                        <span className="inline-flex items-center gap-1.5 text-ink/55">
                          <SoldDot className="h-2 w-2" />
                          Sold
                        </span>
                      ) : sales?.listings[artwork.id]?.purchasable ? (
                        <span className="text-ink/70">
                          {formatPrice(
                            sales.listings[artwork.id]!.priceCents ?? 0,
                            sales.listings[artwork.id]!.currency,
                          )}
                        </span>
                      ) : (
                        artwork.listPriceDisplay && (
                          <span className="text-ink/55">{artwork.listPriceDisplay}</span>
                        )
                      )}
                      {artwork.dimensions && <span>{formatDimensions(artwork.dimensions)}</span>}
                      {isOwner && artwork.status === 'draft' && (
                        <span className="text-amber-800/90">
                          Draft · add a photo, then publish to show publicly
                        </span>
                      )}
                    </div>
                  )}

                  {!artwork.isSold && sales?.listings[artwork.id]?.purchasable &&
                    (isOwner ? (
                      <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest font-serif text-wine/70">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        For sale online
                      </p>
                    ) : (
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <AddToCartButton
                          artworkId={artwork.id}
                          exhibitionId={sales.listings[artwork.id]!.exhibitionId}
                          held={sales.listings[artwork.id]!.held}
                        />
                        {!sales.listings[artwork.id]!.held && (
                          <BuyNowButton
                            artworkId={artwork.id}
                            exhibitionId={sales.listings[artwork.id]!.exhibitionId}
                            size="sm"
                          />
                        )}
                      </div>
                    ))}

                  {reservedIds.has(artwork.id) ? (
                    <p className="mt-3 inline-flex items-center gap-1.5 text-[11px] uppercase tracking-widest font-serif text-wine">
                      <span className="h-1.5 w-1.5 rounded-full bg-wine" />
                      Reserved
                    </p>
                  ) : (
                    reserve &&
                    !isOwner &&
                    artwork.status === 'verified' && (
                      <div className="mt-3">
                        <ReserveArtworkDialog
                          exhibitionId={exhibition.id}
                          artworkId={artwork.id}
                          artworkTitle={artwork.title}
                          contactPhone={reserve.contactPhone}
                          defaultName={reserve.defaultName}
                          defaultEmail={reserve.defaultEmail}
                        />
                      </div>
                    )
                  )}

                  {isOwner && artwork.status === 'draft' && (
                    <div className="flex flex-wrap items-center gap-2 mt-3">
                      <PublishDraftButton
                        exhibitionId={exhibition.id}
                        artworkId={artwork.id}
                        hasImage={Boolean(artwork.image_url?.trim())}
                        hasTitle={Boolean(artwork.title?.trim())}
                      />
                      <Button variant="outline" size="sm" className="font-serif text-xs h-8 border-wine/25" asChild>
                        <Link href={certificateHref(artwork)}>Edit details</Link>
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {isOwner && (
                <button
                  type="button"
                  onClick={() => handleRemoveArtwork(artwork.id)}
                  disabled={removingId === artwork.id || pending}
                  aria-label="Remove artwork"
                  className="absolute top-2.5 right-2.5 h-7 w-7 rounded-full bg-black/50 hover:bg-black/80 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-all duration-200 backdrop-blur-sm disabled:cursor-not-allowed"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          ))}
          </div>
        </>
      )}
    </div>
  );
}

/** No-photo tile for the show's managers: click (or drop a file) to add the work's photo. */
function AddPhotoPlaceholder({ artworkId, title }: { artworkId: string; title: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, startUpload] = useTransition();
  const [dragOver, setDragOver] = useState(false);

  const upload = (file: File | undefined) => {
    if (!file) return;
    if (!isLikelyImageFile(file)) {
      toast.error('Please choose an image file.');
      return;
    }
    console.log('[ExhibitionDetails] add photo', { artworkId });
    startUpload(async () => {
      try {
        // Server Action bodies over ~4.5MB are rejected; convert + compress first.
        const prepared = await prepareImageForUpload(file);
        if (prepared.size > MAX_UPLOAD_IMAGE_BYTES) {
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
        toast.success(
          res.sentToArtist
            ? `Photo added. ${res.sentToArtist} was notified and can add it to their certificate.`
            : 'Photo added',
        );
        router.refresh();
      } catch (e: unknown) {
        console.error('[ExhibitionDetails] add photo failed', e);
        toast.error(e instanceof Error ? e.message : 'Failed to upload photo');
      } finally {
        if (inputRef.current) inputRef.current.value = '';
      }
    });
  };

  return (
    <button
      type="button"
      onClick={() => inputRef.current?.click()}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        upload(e.dataTransfer.files?.[0]);
      }}
      disabled={uploading}
      aria-label={`Add a photo for ${title || 'this work'}`}
      className={`w-full aspect-[4/3] flex flex-col items-center justify-center gap-2 transition-colors ${
        dragOver ? 'bg-wine/15' : 'bg-wine/5 hover:bg-wine/10'
      } disabled:cursor-wait`}
    >
      {uploading ? (
        <Loader2 className="h-8 w-8 text-wine/50 animate-spin" />
      ) : (
        <ImageIcon className="h-10 w-10 text-wine/25" />
      )}
      <span className="inline-flex items-center gap-1.5 rounded-md border border-wine/25 bg-parchment/80 px-3 py-1.5 text-xs font-serif text-wine">
        <Upload className="h-3.5 w-3.5" />
        {uploading ? 'Uploading…' : 'Add photo'}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept="image/*,.heic,.heif"
        className="hidden"
        onChange={(e) => upload(e.target.files?.[0])}
      />
    </button>
  );
}

function EditableArtistName({
  exhibitionId,
  artworkId,
  initialName,
}: {
  exhibitionId: string;
  artworkId: string;
  initialName: string | null;
}) {
  const router = useRouter();
  const [name, setName] = useState(initialName ?? '');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(initialName ?? '');
  const [savePending, startSave] = useTransition();
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setName(initialName ?? '');
  }, [initialName]);

  const beginEdit = () => {
    setDraft(name);
    setEditing(true);
    queueMicrotask(() => inputRef.current?.focus());
  };

  const save = () => {
    const next = draft.trim();
    if (next === (name ?? '').trim()) {
      setEditing(false);
      return;
    }
    startSave(async () => {
      console.log('[ExhibitionDetails] updateExhibitionListing artist', { artworkId });
      try {
        const result = await updateExhibitionListing({
          exhibitionId,
          artworkId,
          artistName: next,
        });
        if (!result.success) {
          toast.error(result.error);
          return;
        }
        setName(next);
        setEditing(false);
        router.refresh();
      } catch (e: unknown) {
        console.error('[ExhibitionDetails] update artist failed', e);
        toast.error(e instanceof Error ? e.message : 'Failed to update artist');
      }
    });
  };

  if (editing) {
    return (
      <div className="flex items-center gap-1.5 mt-1">
        <Input
          ref={inputRef}
          value={draft}
          disabled={savePending}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              save();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(false);
            }
          }}
          placeholder="Artist name"
          className="h-7 text-xs font-serif"
        />
        <Button
          type="button"
          size="sm"
          className="h-7 px-2 font-serif text-xs bg-wine text-parchment hover:bg-wine/90"
          disabled={savePending}
          onClick={save}
        >
          {savePending ? <Loader2 className="h-3 w-3 animate-spin" /> : 'Save'}
        </Button>
      </div>
    );
  }

  if (name.trim()) {
    return (
      <div className="group/artist flex items-center gap-1 mt-0.5">
        <p className="font-serif text-sm text-ink/65 leading-snug">{name}</p>
        <button
          type="button"
          onClick={beginEdit}
          className="text-ink/25 opacity-0 group-hover/artist:opacity-100 transition-opacity"
          title="Edit artist name"
          aria-label="Edit artist name"
        >
          <Pencil className="h-3 w-3" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={beginEdit}
      className="flex items-center gap-1 mt-0.5 text-amber-800/80 hover:text-wine transition-colors"
    >
      <Plus className="h-3 w-3" />
      <span className="font-serif text-xs italic">Add artist name</span>
    </button>
  );
}

function PublishDraftButton({
  exhibitionId,
  artworkId,
  hasImage,
  hasTitle,
}: {
  exhibitionId: string;
  artworkId: string;
  hasImage: boolean;
  hasTitle: boolean;
}) {
  const router = useRouter();
  const [pubPending, startPub] = useTransition();
  const canPublish = hasImage && hasTitle;

  return (
    <Button
      type="button"
      size="sm"
      disabled={!canPublish || pubPending}
      title={!canPublish ? 'Add a title and photo on the certificate page (or when creating the listing), then publish.' : undefined}
      className="font-serif text-xs h-8 bg-wine text-parchment hover:bg-wine/90"
      onClick={() => {
        startPub(async () => {
          console.log('[ExhibitionDetails] publishExhibitionListing clicked', { exhibitionId, artworkId });
          try {
            const result = await publishExhibitionListing({ exhibitionId, artworkId });
            if (!result.success) {
              toast.error(result.error);
              return;
            }
            toast.success('Listing published to the show.');
            router.refresh();
          } catch (e: unknown) {
            console.error('[ExhibitionDetails] publish failed', e);
            toast.error(e instanceof Error ? e.message : 'Failed to publish');
          }
        });
      }}
    >
      {pubPending ? (
        <>
          <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" />
          Publishing…
        </>
      ) : (
        'Publish'
      )}
    </Button>
  );
}

// ─── Add Artwork Dialog ──────────────────────────────────────────────────────

type ManualRow = {
  key: string;
  title: string;
  artistName: string;
  price: string;
  dimensions: string;
  file: File | null;
  previewUrl: string | null;
};

function emptyManualRow(): ManualRow {
  return {
    key: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`,
    title: '',
    artistName: '',
    price: '',
    dimensions: '',
    file: null,
    previewUrl: null,
  };
}

const ARTIST_DATALIST_ID = 'exhibition-quick-listing-artists';

function AddArtworkDialog({
  exhibitionId,
  onAdd,
  existingArtworkIds,
}: {
  exhibitionId: string;
  onAdd: (artworkId: string) => void;
  existingArtworkIds: string[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [artworks, setArtworks] = useState<
    Array<{ id: string; title: string; image_url: string | null; artist_name: string | null }>
  >([]);
  const [loading, setLoading] = useState(false);
  const [manualRows, setManualRows] = useState<ManualRow[]>([emptyManualRow()]);
  const [manualPending, startManualTransition] = useTransition();
  const [sessionArtistNames, setSessionArtistNames] = useState<string[]>([]);
  const [artistApiNames, setArtistApiNames] = useState<string[]>([]);
  const [artistSearchQuery, setArtistSearchQuery] = useState('');
  const artistInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const fileInputRefs = useRef<Record<string, HTMLInputElement | null>>({});
  const cameraInputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  const revokePreview = (row: ManualRow) => {
    if (row.previewUrl) {
      URL.revokeObjectURL(row.previewUrl);
    }
  };

  const resetDialog = () => {
    setSearch('');
    setArtworks([]);
    setManualRows((rows) => {
      rows.forEach(revokePreview);
      return [emptyManualRow()];
    });
    setArtistApiNames([]);
    setArtistSearchQuery('');
  };

  useEffect(() => {
    if (artistSearchQuery.length < 2) {
      setArtistApiNames([]);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/search-artists?q=${encodeURIComponent(artistSearchQuery)}`,
        );
        if (response.ok) {
          const data = (await response.json()) as Array<{ name?: string }>;
          const names = data.map((a) => a.name).filter((n): n is string => Boolean(n?.trim()));
          setArtistApiNames(Array.from(new Set(names)).slice(0, 20));
        }
      } catch (error) {
        console.error('[ExhibitionDetails] Artist suggest failed', error);
      }
    }, 300);
    return () => clearTimeout(t);
  }, [artistSearchQuery]);

  const handleSearch = async (query: string) => {
    if (query.length < 2) {
      setArtworks([]);
      return;
    }
    setLoading(true);
    try {
      const response = await fetch(`/api/search-artworks?q=${encodeURIComponent(query)}`);
      if (response.ok) {
        const data = (await response.json()) as Array<{
          id: string;
          title: string;
          image_url: string | null;
          artist_name: string | null;
        }>;
        setArtworks(data.filter((a) => !existingArtworkIds.includes(a.id)));
      }
    } catch (error) {
      console.error('[ExhibitionDetails] Error searching artworks:', error);
    } finally {
      setLoading(false);
    }
  };

  const updateManualRow = useCallback((key: string, patch: Partial<ManualRow>) => {
    setManualRows((rows) =>
      rows.map((r) => {
        if (r.key !== key) return r;
        if (patch.file !== undefined && patch.file !== r.file) {
          revokePreview(r);
          const previewUrl =
            patch.file && patch.file.size > 0 ? URL.createObjectURL(patch.file) : null;
          return {
            ...r,
            ...patch,
            previewUrl,
            file: patch.file ?? null,
          };
        }
        return { ...r, ...patch };
      }),
    );
  }, []);

  const addManualRow = () => {
    const nr = emptyManualRow();
    setManualRows((rows) => {
      const namesFromRows = rows.map((r) => r.artistName.trim()).filter(Boolean);
      setSessionArtistNames((prev) => Array.from(new Set([...prev, ...namesFromRows])));
      return [...rows, nr];
    });
    queueMicrotask(() => {
      artistInputRefs.current[nr.key]?.focus();
    });
  };

  const removeManualRow = (key: string) => {
    setManualRows((rows) => {
      if (rows.length <= 1) return rows;
      const row = rows.find((r) => r.key === key);
      if (row) revokePreview(row);
      return rows.filter((r) => r.key !== key);
    });
  };

  const recordSessionArtist = (name: string) => {
    const t = name.trim();
    if (t.length < 2) return;
    setSessionArtistNames((prev) => (prev.includes(t) ? prev : [...prev, t]));
  };

  const handleSaveManualListings = () => {
    const rowsWithTitle = manualRows.filter((r) => r.title.trim().length > 0);
    if (rowsWithTitle.length === 0) {
      toast.error('Add at least one artwork with a title.');
      return;
    }

    rowsWithTitle.forEach((r) => recordSessionArtist(r.artistName));

    const payload = rowsWithTitle.map((r) => ({
      key: r.key,
      title: r.title.trim(),
      artistName: r.artistName.trim(),
      price: r.price.trim(),
      dimensions: r.dimensions.trim(),
    }));

    startManualTransition(async () => {
      // One work per request: a single bad or oversized photo can't sink the
      // rest, and if the photo can't be sent at all the text is saved alone.
      const saveRow = async (row: ManualRow, file: File | null) => {
        const fd = new FormData();
        fd.append('exhibitionId', exhibitionId);
        fd.append('items', JSON.stringify(payload.filter((p) => p.key === row.key)));
        if (file) fd.append(`image_${row.key}`, file);
        return createQuickExhibitionListings(fd);
      };

      let created = 0;
      const savedKeys = new Set<string>();
      const withoutPhoto: string[] = [];
      let failure: string | null = null;

      for (const row of rowsWithTitle) {
        const title = row.title.trim();
        let file: File | null = null;
        if (row.file && row.file.size > 0) {
          try {
            file = await prepareImageForUpload(row.file);
            if (file.size > MAX_UPLOAD_IMAGE_BYTES) file = null;
          } catch (e: unknown) {
            console.error('[ExhibitionDetails] prepare photo failed', e);
            file = null;
          }
          if (!file) withoutPhoto.push(title);
        }

        let result: Awaited<ReturnType<typeof createQuickExhibitionListings>> | null = null;
        try {
          result = await saveRow(row, file);
        } catch (e: unknown) {
          console.error('[ExhibitionDetails] Manual listing error', e);
          if (file) {
            // The request with the photo didn't go through; keep the text.
            try {
              result = await saveRow(row, null);
              withoutPhoto.push(title);
            } catch (retryErr: unknown) {
              console.error('[ExhibitionDetails] Manual listing retry error', retryErr);
            }
          }
          if (!result) failure = e instanceof Error ? e.message : 'Failed to save listings';
        }

        if (result && !result.success) {
          console.error('[ExhibitionDetails] Manual listing failed', result.error);
          failure = result.error;
        } else if (result?.success) {
          created += result.created;
          withoutPhoto.push(...result.photoFailedTitles);
          savedKeys.add(row.key);
        }
        if (failure) break;
      }

      if (created > 0) {
        toast.success(
          created === 1 ? 'Listing added to the show.' : `${created} listings added to the show.`,
        );
        router.refresh();
      }
      if (withoutPhoto.length > 0) {
        const names = withoutPhoto.map((t) => `"${t}"`).join(', ');
        toast.warning(
          `Photo couldn't be uploaded for ${names}. The details were saved; add the photo from the work's tile.`,
          { duration: 10000 },
        );
      }

      if (failure) {
        toast.error(failure);
        // Keep only the rows that still need saving.
        setManualRows((rows) => {
          const left = rows.filter((r) => !savedKeys.has(r.key));
          rows.filter((r) => savedKeys.has(r.key)).forEach(revokePreview);
          return left.length > 0 ? left : [emptyManualRow()];
        });
        return;
      }

      setOpen(false);
      resetDialog();
    });
  };

  const datalistOptions = Array.from(
    new Set([...sessionArtistNames, ...artistApiNames].filter((n) => n.trim().length > 0)),
  ).slice(0, 40);

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        if (!v) resetDialog();
      }}
    >
      <DialogTrigger asChild>
        <Button
          size="sm"
          className="bg-wine text-parchment hover:bg-wine/90 font-serif gap-1.5"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Artwork
        </Button>
      </DialogTrigger>
      <EditorialDialogContent className="sm:max-w-xl">
        <datalist id={ARTIST_DATALIST_ID}>
          {datalistOptions.map((name) => (
            <option key={name} value={name} />
          ))}
        </datalist>

        <DialogHeader>
          <DialogTitle className="font-display text-wine">Add Artwork</DialogTitle>
          <DialogDescription className="font-serif text-sm">
            Link an existing work, or add quick listings with optional photos—then publish from the exhibition page when ready.
          </DialogDescription>
        </DialogHeader>

        <Tabs defaultValue="search" className="w-full">
          <TabsList className="w-full h-auto flex flex-wrap justify-start gap-1 rounded-lg border border-wine/15 bg-parchment/50 p-1">
            <TabsTrigger
              value="search"
              className="font-serif text-xs data-[state=active]:bg-wine data-[state=active]:text-parchment rounded-md"
            >
              Search catalog
            </TabsTrigger>
            <TabsTrigger
              value="manual"
              className="font-serif text-xs data-[state=active]:bg-wine data-[state=active]:text-parchment rounded-md gap-1"
            >
              <ListPlus className="h-3 w-3" />
              Add listings
            </TabsTrigger>
          </TabsList>

          <TabsContent value="search" className="space-y-4 py-4 outline-none">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-ink/35" />
              <Input
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  handleSearch(e.target.value);
                }}
                placeholder="Search by artwork title…"
                className="pl-9 font-serif"
              />
            </div>
            <div className="max-h-64 overflow-y-auto space-y-1 -mx-1 px-1">
              {loading ? (
                <p className="text-xs text-ink/50 font-serif text-center py-4">Searching…</p>
              ) : artworks.length === 0 ? (
                <p className="text-xs text-ink/40 font-serif text-center py-4">
                  {search.length < 2 ? 'Type at least 2 characters' : 'No artworks found'}
                </p>
              ) : (
                artworks.map((artwork) => (
                  <button
                    key={artwork.id}
                    type="button"
                    className="w-full text-left flex items-center gap-3 px-3 py-2 rounded-lg hover:bg-wine/8 transition-colors group"
                    onClick={() => {
                      onAdd(artwork.id);
                      setOpen(false);
                      resetDialog();
                    }}
                  >
                    {artwork.image_url ? (
                      <div className="relative w-10 h-10 rounded overflow-hidden shrink-0 bg-parchment">
                        <Image src={artwork.image_url} alt="" fill className="object-cover" unoptimized />
                      </div>
                    ) : (
                      <div className="w-10 h-10 rounded bg-wine/10 flex items-center justify-center shrink-0">
                        <ImageIcon className="h-4 w-4 text-wine/40" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <span className="font-serif text-sm text-ink group-hover:text-wine transition-colors line-clamp-2 block">
                        {artwork.title}
                      </span>
                      {artwork.artist_name?.trim() && (
                        <span className="font-serif text-xs text-ink/50 line-clamp-1 block mt-0.5">
                          {artwork.artist_name.trim()}
                        </span>
                      )}
                    </div>
                  </button>
                ))
              )}
            </div>
          </TabsContent>

          <TabsContent value="manual" className="space-y-4 py-4 outline-none">
            <p className="text-[11px] text-ink/45 font-serif">
              Certificates of Show: drafts stay visible only to you until you publish from the exhibition.
              Add a photo here or later on the artwork page.
            </p>
            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {manualRows.map((row, index) => (
                <div
                  key={row.key}
                  className="rounded-lg border border-wine/12 bg-parchment/40 p-3 space-y-2 relative"
                >
                  {manualRows.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeManualRow(row.key)}
                      className="absolute top-2 right-2 p-1 rounded text-ink/25 hover:text-red-600 hover:bg-red-50"
                      aria-label="Remove row"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <p className="text-[10px] uppercase tracking-wider text-ink/35 font-serif font-semibold">
                    Work {index + 1}
                  </p>

                  {/* Image drop / camera */}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    ref={(el) => {
                      fileInputRefs.current[row.key] = el;
                    }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) updateManualRow(row.key, { file: f });
                      e.target.value = '';
                    }}
                  />
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    ref={(el) => {
                      cameraInputRefs.current[row.key] = el;
                    }}
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) updateManualRow(row.key, { file: f });
                      e.target.value = '';
                    }}
                  />

                  <div
                    role="presentation"
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const f = e.dataTransfer.files?.[0];
                      if (f && f.type.startsWith('image/')) {
                        updateManualRow(row.key, { file: f });
                      }
                    }}
                    className="rounded-lg border border-dashed border-wine/20 bg-parchment/60 p-3 text-center space-y-2"
                  >
                    {row.previewUrl ? (
                      <div className="relative mx-auto max-h-36 w-full overflow-hidden rounded-md">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={row.previewUrl} alt="" className="w-full h-auto max-h-36 object-cover" />
                        <button
                          type="button"
                          className="absolute top-2 right-2 rounded bg-black/55 text-white p-1 text-[10px] font-serif hover:bg-black/75"
                          onClick={() => updateManualRow(row.key, { file: null })}
                        >
                          Clear
                        </button>
                      </div>
                    ) : (
                      <p className="text-[10px] text-ink/45 font-serif">Drag a photo here, or:</p>
                    )}
                    {!row.previewUrl && (
                      <div className="flex flex-wrap justify-center gap-2">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="font-serif text-xs border-wine/25 h-8"
                          onClick={() => fileInputRefs.current[row.key]?.click()}
                        >
                          <Upload className="h-3 w-3 mr-1.5" />
                          Upload
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="font-serif text-xs border-wine/25 h-8"
                          onClick={() => cameraInputRefs.current[row.key]?.click()}
                        >
                          <Camera className="h-3 w-3 mr-1.5" />
                          Take photo
                        </Button>
                      </div>
                    )}
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor={`tl-${row.key}`} className="text-xs font-serif">
                      Title
                    </Label>
                    <Input
                      id={`tl-${row.key}`}
                      value={row.title}
                      onChange={(e) => updateManualRow(row.key, { title: e.target.value })}
                      placeholder="Artwork title"
                      className="font-serif text-sm pr-8"
                    />
                  </div>

                  <div className="grid gap-1.5">
                    <Label htmlFor={`ar-${row.key}`} className="text-xs font-serif">
                      Artist name
                    </Label>
                    <Input
                      id={`ar-${row.key}`}
                      ref={(el) => {
                        artistInputRefs.current[row.key] = el;
                      }}
                      value={row.artistName}
                      list={ARTIST_DATALIST_ID}
                      autoComplete="off"
                      onChange={(e) => {
                        updateManualRow(row.key, { artistName: e.target.value });
                        setArtistSearchQuery(e.target.value.trim());
                      }}
                      onBlur={() => recordSessionArtist(row.artistName)}
                      placeholder="Artist name"
                      className="font-serif text-sm pr-8"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="grid gap-1.5">
                      <Label htmlFor={`pr-${row.key}`} className="text-xs font-serif">
                        Price
                      </Label>
                      <Input
                        id={`pr-${row.key}`}
                        value={row.price}
                        onChange={(e) => updateManualRow(row.key, { price: e.target.value })}
                        placeholder="e.g. $1,200"
                        className="font-serif text-sm"
                      />
                    </div>
                    <div className="grid gap-1.5">
                      <Label htmlFor={`dm-${row.key}`} className="text-xs font-serif">
                        Dimensions
                      </Label>
                      <Input
                        id={`dm-${row.key}`}
                        value={row.dimensions}
                        onChange={(e) => updateManualRow(row.key, { dimensions: e.target.value })}
                        placeholder='e.g. 24 × 36 in'
                        className="font-serif text-sm"
                      />
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="font-serif border-wine/25 text-wine"
                onClick={addManualRow}
                disabled={manualPending}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />
                Add another
              </Button>
              <Button
                type="button"
                size="sm"
                className="font-serif bg-wine text-parchment hover:bg-wine/90 ml-auto"
                onClick={handleSaveManualListings}
                disabled={manualPending}
              >
                {manualPending ? 'Saving…' : 'Save listings'}
              </Button>
            </div>
          </TabsContent>
        </Tabs>
      </EditorialDialogContent>
    </Dialog>
  );
}
