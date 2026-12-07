'use client';

import { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, Image as ImageIcon, Loader2, Upload } from 'lucide-react';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@kit/ui/sheet';
import { toast } from '@kit/ui/sonner';
import { updateArtworkImage } from '~/app/artworks/edit-provenance/_actions/update-artwork-image';
import { updateProvenance } from '~/app/artworks/[id]/edit/_actions/update-provenance';
import {
  isLikelyImageFile,
  prepareImageForUpload,
  MAX_UPLOAD_IMAGE_BYTES,
} from '~/lib/client-image-upload';

/** The fields of an exhibition work that can be edited in place. */
export interface QuickEditWork {
  id: string;
  /** The record that is edited (the show's COS when there is one). */
  editId: string;
  title: string;
  artist_name: string | null;
  creation_date: string | null;
  medium: string | null;
  dimensions: string | null;
  description: string | null;
  value: string | null;
  image_url: string | null;
  /** Edits go to the show's certificate and are offered to the artist's own. */
  viaShowCertificate: boolean;
}

/**
 * Upload a photo for an exhibition work from the browser (converted and
 * compressed first: Server Action bodies over ~4.5MB are rejected).
 * Returns the new image URL, or null after showing an error toast.
 */
export async function uploadExhibitionWorkPhoto(artworkId: string, file: File): Promise<string | null> {
  if (!isLikelyImageFile(file)) {
    toast.error('Please choose an image file.');
    return null;
  }
  console.log('[ExhibitionWorkQuickEdit] uploading photo', { artworkId });
  try {
    const prepared = await prepareImageForUpload(file);
    if (prepared.size > MAX_UPLOAD_IMAGE_BYTES) {
      toast.error('Photo is too large to upload. Please choose an image under 4 MB.');
      return null;
    }
    const fd = new FormData();
    fd.append('image', prepared);
    const res = await updateArtworkImage(artworkId, fd);
    if (!res.success || !res.imageUrl) {
      toast.error(res.error ?? 'Failed to upload photo');
      return null;
    }
    toast.success(
      res.sentToArtist
        ? `Photo added. ${res.sentToArtist} was notified and can add it to their certificate.`
        : 'Photo added',
    );
    return res.imageUrl;
  } catch (e: unknown) {
    console.error('[ExhibitionWorkQuickEdit] photo upload failed', e);
    toast.error(e instanceof Error ? e.message : 'Failed to upload photo');
    return null;
  }
}

/** No-photo tile for the show's managers: tap (or drop a file) to add the work's photo. */
export function AddPhotoPlaceholder({ artworkId, title }: { artworkId: string; title: string }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [uploading, startUpload] = useTransition();
  const [dragOver, setDragOver] = useState(false);

  const upload = (file: File | undefined) => {
    if (!file) return;
    startUpload(async () => {
      const url = await uploadExhibitionWorkPhoto(artworkId, file);
      if (inputRef.current) inputRef.current.value = '';
      if (url) router.refresh();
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

/**
 * Edit an exhibition's works in place, one after another, without leaving the
 * show. Built for a phone: full-width sheet, large fields, Save & next.
 */
export function ExhibitionWorkQuickEditSheet({
  exhibitionId,
  works,
  openId,
  onOpenIdChange,
}: {
  exhibitionId: string;
  works: QuickEditWork[];
  openId: string | null;
  onOpenIdChange: (id: string | null) => void;
}) {
  const index = openId ? works.findIndex((w) => w.id === openId) : -1;
  const work = index >= 0 ? works[index]! : null;

  return (
    <Sheet open={Boolean(work)} onOpenChange={(open) => !open && onOpenIdChange(null)}>
      <SheetContent side="right" className="w-full sm:max-w-md p-0 flex flex-col gap-0">
        {work && (
          <QuickEditForm
            key={work.id}
            exhibitionId={exhibitionId}
            work={work}
            position={index + 1}
            total={works.length}
            prevId={index > 0 ? works[index - 1]!.id : null}
            nextId={index < works.length - 1 ? works[index + 1]!.id : null}
            onNavigate={onOpenIdChange}
          />
        )}
      </SheetContent>
    </Sheet>
  );
}

type FieldKey = 'title' | 'artist_name' | 'creation_date' | 'medium' | 'dimensions' | 'value' | 'description';

function initialFields(work: QuickEditWork): Record<FieldKey, string> {
  return {
    title: work.title ?? '',
    artist_name: work.artist_name ?? '',
    creation_date: work.creation_date ?? '',
    medium: work.medium ?? '',
    dimensions: work.dimensions ?? '',
    value: work.value ?? '',
    description: work.description ?? '',
  };
}

function QuickEditForm({
  exhibitionId,
  work,
  position,
  total,
  prevId,
  nextId,
  onNavigate,
}: {
  exhibitionId: string;
  work: QuickEditWork;
  position: number;
  total: number;
  prevId: string | null;
  nextId: string | null;
  onNavigate: (id: string | null) => void;
}) {
  const router = useRouter();
  const [initial] = useState(() => initialFields(work));
  const [fields, setFields] = useState(initial);
  const [imageUrl, setImageUrl] = useState(work.image_url);
  const [saving, startSave] = useTransition();
  const [uploading, startUpload] = useTransition();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const changed = (Object.keys(fields) as FieldKey[]).filter(
    (k) => fields[k].trim() !== initial[k].trim(),
  );
  const busy = saving || uploading;

  const set = (key: FieldKey) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setFields((f) => ({ ...f, [key]: e.target.value }));

  /** Save changed fields, then go to `then` (an id, null to close, undefined to stay). */
  const save = (then?: string | null) => {
    if (changed.length === 0) {
      if (then !== undefined) onNavigate(then);
      return;
    }
    if (changed.includes('title') && !fields.title.trim()) {
      toast.error('Title cannot be empty.');
      return;
    }
    const v = (k: FieldKey) => fields[k].trim();
    const update: Parameters<typeof updateProvenance>[1] = {};
    if (changed.includes('title')) update.title = v('title');
    if (changed.includes('artist_name')) update.artist_name = v('artist_name');
    if (changed.includes('creation_date')) update.creationDate = v('creation_date');
    if (changed.includes('medium')) update.medium = v('medium');
    if (changed.includes('dimensions')) update.dimensions = v('dimensions');
    if (changed.includes('value')) update.value = v('value');
    if (changed.includes('description')) update.description = v('description');

    console.log('[ExhibitionWorkQuickEdit] saving', { artworkId: work.editId, fields: changed });
    startSave(async () => {
      try {
        const res = await updateProvenance(work.editId, update);
        if (!res || 'error' in res) {
          toast.error((res && 'error' in res && res.error) || 'Failed to save');
          return;
        }
        toast.success(
          'sentToArtist' in res && res.sentToArtist
            ? `Saved. ${res.sentToArtist} was notified of the changes.`
            : 'Saved',
        );
        router.refresh();
        if (then !== undefined) onNavigate(then);
      } catch (e: unknown) {
        console.error('[ExhibitionWorkQuickEdit] save failed', e);
        toast.error(e instanceof Error ? e.message : 'Failed to save');
      }
    });
  };

  const pickPhoto = (file: File | undefined) => {
    if (!file) return;
    startUpload(async () => {
      const url = await uploadExhibitionWorkPhoto(work.editId, file);
      if (fileRef.current) fileRef.current.value = '';
      if (url) {
        setImageUrl(url);
        router.refresh();
      }
    });
  };

  const inputClass = 'font-serif text-base sm:text-sm h-11 sm:h-10';

  return (
    <form
      className="flex h-full flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        save(nextId ?? null);
      }}
    >
      <SheetHeader className="px-4 pt-4 pb-3 pr-12 border-b border-wine/10 text-left">
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0"
            disabled={!prevId || busy}
            onClick={() => save(prevId)}
            aria-label="Previous work"
          >
            <ChevronLeft className="h-5 w-5" />
          </Button>
          <div className="min-w-0 flex-1 text-center">
            <SheetTitle className="font-display text-base truncate">
              {fields.title.trim() || 'Untitled'}
            </SheetTitle>
            <SheetDescription className="font-serif text-xs">
              Work {position} of {total}
            </SheetDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-9 w-9 shrink-0"
            disabled={!nextId || busy}
            onClick={() => save(nextId)}
            aria-label="Next work"
          >
            <ChevronRight className="h-5 w-5" />
          </Button>
        </div>
      </SheetHeader>

      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          disabled={uploading}
          className="relative block w-full overflow-hidden rounded-lg bg-wine/5 disabled:cursor-wait"
          aria-label={imageUrl ? 'Change photo' : 'Add photo'}
        >
          {imageUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrl} alt={fields.title} className="block w-full max-h-64 object-contain" />
          ) : (
            <div className="aspect-[4/3] flex items-center justify-center">
              <ImageIcon className="h-10 w-10 text-wine/25" />
            </div>
          )}
          <span className="absolute bottom-2 left-1/2 -translate-x-1/2 inline-flex items-center gap-1.5 rounded-md border border-wine/25 bg-parchment/90 px-3 py-1.5 text-xs font-serif text-wine">
            {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            {uploading ? 'Uploading…' : imageUrl ? 'Change photo' : 'Add photo'}
          </span>
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="image/*,.heic,.heif"
          className="hidden"
          onChange={(e) => pickPhoto(e.target.files?.[0])}
        />

        {work.viaShowCertificate && (
          <p className="rounded-md bg-wine/5 px-3 py-2 text-xs font-serif text-ink/60">
            Changes are saved to the show&apos;s certificate. The artist is asked to add them to theirs.
          </p>
        )}

        <Field label="Title" id="qe-title">
          <Input id="qe-title" value={fields.title} onChange={set('title')} className={inputClass} />
        </Field>
        <Field label="Artist" id="qe-artist">
          <Input
            id="qe-artist"
            value={fields.artist_name}
            onChange={set('artist_name')}
            autoComplete="off"
            className={inputClass}
          />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Year" id="qe-year">
            <Input
              id="qe-year"
              value={fields.creation_date}
              onChange={set('creation_date')}
              inputMode="numeric"
              placeholder="2024"
              className={inputClass}
            />
          </Field>
          <Field label="Price" id="qe-price">
            <Input
              id="qe-price"
              value={fields.value}
              onChange={set('value')}
              inputMode="decimal"
              placeholder="$2,400"
              className={inputClass}
            />
          </Field>
        </div>
        <Field label="Medium" id="qe-medium">
          <Input
            id="qe-medium"
            value={fields.medium}
            onChange={set('medium')}
            placeholder="Oil on canvas"
            className={inputClass}
          />
        </Field>
        <Field label="Dimensions" id="qe-dimensions">
          <Input
            id="qe-dimensions"
            value={fields.dimensions}
            onChange={set('dimensions')}
            placeholder={'24 × 36 in'}
            className={inputClass}
          />
        </Field>
        <Field label="Description" id="qe-description">
          <textarea
            id="qe-description"
            value={fields.description}
            onChange={set('description')}
            rows={4}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 font-serif text-base sm:text-sm shadow-xs focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
        </Field>

        <Link
          href={`/artworks/${work.editId}/certificate?exhibition=${exhibitionId}`}
          className="block text-center text-xs font-serif text-ink/50 underline underline-offset-2 hover:text-wine"
        >
          More details on the certificate
        </Link>
      </div>

      <div className="flex gap-2 border-t border-wine/10 px-4 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <Button
          type="button"
          variant="outline"
          className="flex-1 h-11 font-serif border-wine/25"
          disabled={busy}
          onClick={() => save(null)}
        >
          {changed.length ? 'Save & close' : 'Close'}
        </Button>
        {nextId && (
          <Button type="submit" className="flex-1 h-11 font-serif" disabled={busy}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : changed.length ? 'Save & next' : 'Next'}
          </Button>
        )}
      </div>
    </form>
  );
}

function Field({ label, id, children }: { label: string; id: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="text-[11px] uppercase tracking-widest font-serif text-ink/50">
        {label}
      </Label>
      {children}
    </div>
  );
}
