'use client';

import { useEffect, useState, useTransition } from 'react';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { Switch } from '@kit/ui/switch';
import { DimensionsInput } from '~/components/dimensions-input';
import { SignaturePad } from '~/components/signature-pad';
import { getMySignature } from '~/app/profiles/_actions/signature';
import {
  checkAccessionNumberAction,
  suggestAccessionNumberAction,
} from '~/app/artworks/_actions/accession-number';
import { IMAGE_DIMENSION_LABELS } from '~/lib/dimensions';
import { accessionExample, validateAccessionNumber } from '~/lib/accession-number';
import { accessionFormatOf, accessionYear, type AccessionSettings } from '~/lib/accession-settings';

export const CLASSIFICATION_SUGGESTIONS = [
  'painting',
  'sculpture',
  'work on paper',
  'drawing',
  'print',
  'photograph',
  'textile',
  'installation',
  'new media',
  'mixed media',
  'decorative arts',
] as const;

/** Classification, credit line (institution/gallery only) and image/sheet dimensions. */
export function CatalogueFields(props: {
  classification: string;
  creditLine: string;
  imageDimensions: string;
  imageDimensionsLabel: string;
  showCreditLine: boolean;
  onChange: (patch: Partial<{
    classification: string;
    creditLine: string;
    imageDimensions: string;
    imageDimensionsLabel: string;
  }>) => void;
}) {
  return (
    <>
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="classification">Classification</Label>
          <Input
            id="classification"
            list="classification-suggestions"
            value={props.classification}
            onChange={(e) => props.onChange({ classification: e.target.value })}
            placeholder="e.g., work on paper"
            className="font-serif"
          />
          <datalist id="classification-suggestions">
            {CLASSIFICATION_SUGGESTIONS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
        {props.showCreditLine ? (
          <div className="space-y-2">
            <Label htmlFor="creditLine">Credit Line</Label>
            <Input
              id="creditLine"
              value={props.creditLine}
              onChange={(e) => props.onChange({ creditLine: e.target.value })}
              placeholder="e.g., Gift of the artist"
              className="font-serif"
            />
          </div>
        ) : null}
      </div>

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <Label htmlFor="imageDimensions">Second dimensions (image, sheet, plate or frame)</Label>
          <select
            aria-label="What the second dimensions measure"
            value={props.imageDimensionsLabel}
            onChange={(e) => props.onChange({ imageDimensionsLabel: e.target.value })}
            className="border-input bg-background rounded-md border px-2 py-1 font-serif text-sm"
          >
            {IMAGE_DIMENSION_LABELS.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <DimensionsInput
          id="imageDimensions"
          value={props.imageDimensions}
          onChange={(imageDimensions) => props.onChange({ imageDimensions })}
          inputClassName="font-serif"
        />
        <p className="text-ink/60 font-serif text-xs">
          Optional. For works on paper, e.g. the sheet size when the object is framed.
        </p>
      </div>
    </>
  );
}

type AccessionItem = { title: string; accessionNumber: string };

/**
 * One accession number per work, with a "Suggest" button that follows the
 * institution's numbering settings (YEAR.ARTIST.PIECE[.SERIES] by default).
 * Other formats are allowed with a warning; numbers already used by this
 * institution are flagged.
 */
export function AccessionNumbersField(props: {
  items: AccessionItem[];
  galleryProfileId: string | null;
  artistName: string;
  artistProfileId?: string | null;
  creationYear: number | null;
  settings: AccessionSettings;
  onChange: (index: number, value: string) => void;
}) {
  const format = accessionFormatOf(props.settings);
  const suggests = props.settings.scheme === 'year_artist_piece';
  const [pending, startTransition] = useTransition();
  const [inSeries, setInSeries] = useState(false);
  const [duplicates, setDuplicates] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  function suggestAll() {
    setError(null);
    startTransition(async () => {
      const reserved: string[] = props.items.map((i) => i.accessionNumber).filter(Boolean);
      for (let i = 0; i < props.items.length; i++) {
        if (props.items[i]!.accessionNumber.trim()) continue;
        const res = await suggestAccessionNumberAction({
          galleryProfileId: props.galleryProfileId,
          artistName: props.artistName,
          artistProfileId: props.artistProfileId ?? null,
          year: props.creationYear,
          series: inSeries ? i + 1 : null,
          reserved,
        });
        if (res.error || !res.suggestion) {
          setError(res.error ?? 'Could not suggest a number.');
          return;
        }
        reserved.push(res.suggestion);
        props.onChange(i, res.suggestion);
      }
    });
  }

  async function checkDuplicate(index: number, value: string) {
    if (!value.trim()) {
      setDuplicates((d) => ({ ...d, [index]: false }));
      return;
    }
    const res = await checkAccessionNumberAction({
      galleryProfileId: props.galleryProfileId,
      accessionNumber: value,
    });
    const inBatch = props.items.some(
      (it, j) => j !== index && it.accessionNumber.trim().toLowerCase() === value.trim().toLowerCase(),
    );
    setDuplicates((d) => ({ ...d, [index]: res.status === 'duplicate' || inBatch }));
  }

  if (props.items.length === 0) return null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Label>Accession number{props.items.length > 1 ? 's' : ''}</Label>
          {suggests ? (
            <p className="text-ink/60 font-serif text-xs">
              Format: year, artist number, piece, e.g. {accessionExample(format)}. Add{' '}
              {props.settings.separator}3 for a work in a series, or a-c for an object in parts.
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {suggests && props.items.length > 1 ? (
            <label className="flex items-center gap-2 font-serif text-xs">
              <Switch checked={inSeries} onCheckedChange={setInSeries} />
              Works are a series
            </label>
          ) : null}
          {suggests ? (
            <Button type="button" variant="outline" size="sm" onClick={suggestAll} disabled={pending}>
              {pending ? 'Suggesting…' : 'Suggest'}
            </Button>
          ) : null}
        </div>
      </div>
      {props.items.map((item, i) => {
        const status = suggests ? validateAccessionNumber(item.accessionNumber, [], format) : 'ok';
        return (
          <div key={i} className="space-y-1">
            {props.items.length > 1 ? (
              <p className="text-ink/70 truncate font-serif text-xs">{item.title || `Work ${i + 1}`}</p>
            ) : null}
            <Input
              value={item.accessionNumber}
              onChange={(e) => props.onChange(i, e.target.value)}
              onBlur={(e) => void checkDuplicate(i, e.target.value)}
              placeholder={suggests ? accessionExample(format, accessionYear(props.settings, props.creationYear)) : ''}
              className="font-serif tabular-nums"
              aria-invalid={duplicates[i] || undefined}
            />
            {duplicates[i] ? (
              <p className="text-destructive font-serif text-xs">This accession number is already used.</p>
            ) : status === 'nonstandard' ? (
              <p className="font-serif text-xs text-amber-700">
                Doesn&apos;t follow your numbering format. That&apos;s fine for older numbers.
              </p>
            ) : null}
          </div>
        );
      })}
      {error ? <p className="text-destructive font-serif text-xs">{error}</p> : null}
    </div>
  );
}

/**
 * "Also issue a Certificate of …" toggle. For an artist's COA without a saved
 * signature, shows the signature pad so the certificate is signed on creation.
 */
export function CertificateOptionField(props: {
  certificate: 'show' | 'authenticity';
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Ask for a signature (the artist themself is issuing the COA). */
  collectSignature: boolean;
}) {
  const [signature, setSignature] = useState<{ url: string | null; loaded: boolean; hasArtistProfile: boolean }>({
    url: null,
    loaded: false,
    hasArtistProfile: true,
  });
  const needsSig = props.checked && props.collectSignature;

  useEffect(() => {
    if (!needsSig || signature.loaded) return;
    void getMySignature().then((s) =>
      setSignature({ url: s.url, loaded: true, hasArtistProfile: s.hasArtistProfile }),
    );
  }, [needsSig, signature.loaded]);

  const label =
    props.certificate === 'show' ? 'Also issue a Certificate of Show' : 'Also issue a Certificate of Authenticity';

  return (
    <div className="border-wine/20 bg-parchment/50 space-y-3 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-3">
        <div className="space-y-0.5">
          <Label htmlFor="withCertificate" className="font-serif text-sm">
            {label}
          </Label>
          <p className="text-ink/60 font-serif text-xs">
            A provenance record is always created. You can add the certificate now or later from the
            record.
          </p>
        </div>
        <Switch id="withCertificate" checked={props.checked} onCheckedChange={props.onCheckedChange} />
      </div>
      {needsSig && signature.loaded ? (
        signature.url ? (
          <div className="flex items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={signature.url} alt="Your signature" className="h-10 w-auto rounded bg-white" />
            <p className="text-ink/60 font-serif text-xs">Your saved signature will be added to the certificate.</p>
          </div>
        ) : signature.hasArtistProfile ? (
          <div className="space-y-2">
            <p className="font-serif text-sm">Sign your Certificate of Authenticity</p>
            <SignaturePad onSaved={(url) => setSignature((s) => ({ ...s, url }))} />
          </div>
        ) : (
          <p className="text-ink/60 font-serif text-xs">
            Create an artist profile to sign certificates. This one will be issued unsigned; you can sign it
            later.
          </p>
        )
      ) : null}
    </div>
  );
}
