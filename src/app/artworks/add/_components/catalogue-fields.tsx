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
import {
  accessionExample,
  accessionFieldValues,
  composeAccessionNumber,
} from '~/lib/accession-number';
import { ACQUISITION_METHODS, acquisitionMethodLabel, suggestCreditLine } from '~/lib/acquisition';
import { accessionFormatOf, accessionYear, type AccessionSettings } from '~/lib/accession-settings';
import {
  RIGHTS_STATUSES,
  copyrightNotice,
  rightsStatusDescription,
  rightsStatusLabel,
  yearFromCreationDate,
} from '~/lib/rights';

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

export type AcquisitionValues = {
  acquisitionMethod: string;
  acquisitionDate: string;
  acquisitionSource: string;
  acquisitionSourceIsPublic: boolean;
};

/**
 * How and when the work joined the collection, and from whom. Offers the
 * matching credit line ("Gift of Jane Doe") when it differs from the current one.
 */
export function AcquisitionFields(props: AcquisitionValues & {
  creditLine: string;
  onChange: (patch: Partial<AcquisitionValues & { creditLine: string }>) => void;
}) {
  const suggestedCredit = suggestCreditLine(props.acquisitionMethod, props.acquisitionSource);
  return (
    <div className="space-y-4">
      <div className="grid gap-6 md:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="acquisitionMethod">How it was acquired</Label>
          <select
            id="acquisitionMethod"
            value={props.acquisitionMethod}
            onChange={(e) => props.onChange({ acquisitionMethod: e.target.value })}
            className="border-input bg-background w-full rounded-md border px-3 py-2 font-serif text-sm"
          >
            <option value="">Not recorded</option>
            {ACQUISITION_METHODS.map((m) => (
              <option key={m} value={m}>
                {acquisitionMethodLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-2">
          <Label htmlFor="acquisitionDate">Date acquired</Label>
          <Input
            id="acquisitionDate"
            type="date"
            value={props.acquisitionDate}
            onChange={(e) => props.onChange({ acquisitionDate: e.target.value })}
            className="font-serif"
          />
        </div>
      </div>
      <div className="space-y-2">
        <Label htmlFor="acquisitionSource">Acquired from</Label>
        <Input
          id="acquisitionSource"
          value={props.acquisitionSource}
          onChange={(e) => props.onChange({ acquisitionSource: e.target.value })}
          placeholder="Donor, seller or estate"
          className="font-serif"
        />
        <label className="flex items-center gap-2 font-serif text-xs text-ink/70">
          <Switch
            checked={props.acquisitionSourceIsPublic}
            onCheckedChange={(acquisitionSourceIsPublic) => props.onChange({ acquisitionSourceIsPublic })}
          />
          Show who it came from on the public record
        </label>
      </div>
      {suggestedCredit && suggestedCredit !== props.creditLine.trim() ? (
        <button
          type="button"
          onClick={() => props.onChange({ creditLine: suggestedCredit })}
          className="text-wine font-serif text-xs underline underline-offset-4"
        >
          Use &ldquo;{suggestedCredit}&rdquo; as the credit line
        </button>
      ) : null}
    </div>
  );
}

export type RightsValues = {
  copyrightHolder: string;
  copyrightYear: string;
  rightsStatus: string;
  aiTrainingOptOut: boolean;
};

export const DEFAULT_RIGHTS_VALUES: RightsValues = {
  copyrightHolder: '',
  copyrightYear: '',
  rightsStatus: '', // blank = all rights reserved
  aiTrainingOptOut: true,
};

/**
 * Who holds copyright and what others may do with images of the work. The
 * defaults protect the artist: they hold copyright, all rights are reserved
 * and AI training is opted out.
 */
export function RightsFields(props: RightsValues & {
  artistName?: string;
  creationDate?: string;
  labelClassName?: string;
  inputClassName?: string;
  onChange: (patch: Partial<RightsValues>) => void;
}) {
  const notice = copyrightNotice({
    holder: props.copyrightHolder,
    year: props.copyrightYear ? Number(props.copyrightYear) : null,
    artistName: props.artistName,
    creationDate: props.creationDate,
    rightsStatus: props.rightsStatus,
  });
  const creationYear = yearFromCreationDate(props.creationDate);
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="rightsStatus" className={props.labelClassName}>Reproduction rights</Label>
        <select
          id="rightsStatus"
          value={props.rightsStatus || 'in_copyright'}
          onChange={(e) => props.onChange({ rightsStatus: e.target.value })}
          className="border-input bg-background w-full rounded-md border px-3 py-2 font-serif text-sm"
        >
          {RIGHTS_STATUSES.map((s) => (
            <option key={s} value={s}>
              {rightsStatusLabel(s)}
            </option>
          ))}
        </select>
        <p className="font-serif text-xs text-ink/60">{rightsStatusDescription(props.rightsStatus)}</p>
      </div>
      <div className="grid gap-6 md:grid-cols-[1fr_8rem]">
        <div className="space-y-2">
          <Label htmlFor="copyrightHolder" className={props.labelClassName}>Copyright holder</Label>
          <Input
            id="copyrightHolder"
            value={props.copyrightHolder}
            onChange={(e) => props.onChange({ copyrightHolder: e.target.value })}
            placeholder={props.artistName?.trim() || 'The artist'}
            className={props.inputClassName ?? 'font-serif'}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="copyrightYear" className={props.labelClassName}>Year</Label>
          <Input
            id="copyrightYear"
            inputMode="numeric"
            maxLength={4}
            value={props.copyrightYear}
            onChange={(e) => props.onChange({ copyrightYear: e.target.value.replace(/\D/g, '').slice(0, 4) })}
            placeholder={creationYear ? String(creationYear) : 'YYYY'}
            className={props.inputClassName ?? 'font-serif'}
          />
        </div>
      </div>
      <p className="font-serif text-xs text-ink/60">
        Leave the holder blank if the artist holds copyright. Change it only if the rights were assigned in
        writing, such as to an estate or foundation.
        {notice ? (
          <>
            {' '}Shows as <span className="text-ink">{notice}</span>.
          </>
        ) : null}
      </p>
      <label className="flex items-start gap-2 font-serif text-xs text-ink/70">
        <Switch
          checked={props.aiTrainingOptOut}
          onCheckedChange={(aiTrainingOptOut) => props.onChange({ aiTrainingOptOut })}
          className="mt-0.5"
        />
        <span>Ask AI companies not to train on images of this work</span>
      </label>
    </div>
  );
}

type AccessionItem = { title: string; accessionNumber: string };
type AccessionRow = { piece: string; series: string; pieceTouched: boolean };

const digitsOnly = (v: string, max: number) => v.replace(/\D/g, '').slice(0, max);

/**
 * The accession number, built live from its fields as they are typed:
 *
 *   [year acquired] . [artist #] . [piece #] [. number in series]
 *
 * Year and artist number are shared by every work in the form; piece and
 * series are per work. When `required` (galleries and institutions) the
 * artist and piece numbers fill themselves in from the institution's earlier
 * numbers; otherwise "Suggest" does it on request. Numbers in another format
 * (older numbers, objects in parts) can be typed as-is.
 */
export function AccessionNumbersField(props: {
  items: AccessionItem[];
  galleryProfileId: string | null;
  artistName: string;
  artistProfileId?: string | null;
  creationYear: number | null;
  /** Year from the acquisition date, which leads the number by default. */
  acquiredYear?: number | null;
  settings: AccessionSettings;
  /** Galleries and institutions must give every work a number. */
  required?: boolean;
  /** The work being edited, so its own number isn't reported as a duplicate. */
  excludeArtworkId?: string | null;
  labelClassName?: string;
  inputClassName?: string;
  onChange: (index: number, value: string) => void;
}) {
  const format = accessionFormatOf(props.settings);
  const freeTextOnly = props.settings.scheme === 'none';
  const multi = props.items.length > 1;
  const inputClass = props.inputClassName ?? 'font-serif';

  // Seed from the first stored number that follows the format.
  const seed = props.items.map((i) => accessionFieldValues(i.accessionNumber, format));
  const firstSeed = seed.find((v) => v !== null) ?? null;
  const hasOtherFormat = props.items.some((i, j) => i.accessionNumber.trim() && seed[j] === null);

  const defaultYear = (): string => {
    if (props.settings.yearSource === 'creation') {
      return String(accessionYear(props.settings, props.creationYear));
    }
    return String(props.acquiredYear && props.acquiredYear > 999 ? props.acquiredYear : new Date().getFullYear());
  };

  const [custom, setCustom] = useState(freeTextOnly || hasOtherFormat);
  const [year, setYear] = useState(firstSeed?.year ?? defaultYear());
  const [yearTouched, setYearTouched] = useState(firstSeed !== null);
  const [artist, setArtist] = useState(firstSeed?.artist ?? '');
  const [artistTouched, setArtistTouched] = useState(firstSeed !== null);
  const [rows, setRows] = useState<AccessionRow[]>(() =>
    props.items.map((_, j) => ({
      piece: seed[j]?.piece ?? '',
      series: seed[j]?.series ?? '',
      pieceTouched: seed[j] !== null,
    })),
  );
  const [pending, startTransition] = useTransition();
  const [duplicates, setDuplicates] = useState<Record<number, boolean>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (freeTextOnly) setCustom(true);
  }, [freeTextOnly]);

  // Follow the acquisition / creation year until the person types a year.
  useEffect(() => {
    if (!yearTouched) setYear(defaultYear());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- defaultYear reads these props
  }, [props.acquiredYear, props.creationYear, props.settings.yearSource, yearTouched]);

  // One row per work as works are added or removed.
  useEffect(() => {
    setRows((prev) =>
      prev.length === props.items.length
        ? prev
        : props.items.map((_, j) => prev[j] ?? { piece: '', series: '', pieceTouched: false }),
    );
  }, [props.items.length]);

  // Push the built numbers up whenever a field changes.
  const composed = rows.map((r) => composeAccessionNumber({ year, artist, piece: r.piece, series: r.series }, format));
  const composedKey = composed.join('|');
  useEffect(() => {
    if (custom) return;
    composed.forEach((value, j) => {
      if (j < props.items.length && props.items[j]!.accessionNumber !== value) props.onChange(j, value);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- composedKey stands for composed
  }, [composedKey, custom]);

  /** Fills the artist number (unless typed) and every piece number not typed by hand. */
  function suggest(opts: { onlyUntouched: boolean }) {
    setError(null);
    startTransition(async () => {
      const yearNum = /^\d{4}$/.test(year) ? Number(year) : null;
      const typedArtist = artistTouched && /^\d+$/.test(artist) ? Number(artist) : null;
      const reserved: string[] = composed.filter(Boolean);
      let nextArtist = artist;
      const nextRows = [...rows];
      for (let j = 0; j < nextRows.length; j++) {
        const row = nextRows[j]!;
        if (opts.onlyUntouched && row.pieceTouched) continue;
        if (!opts.onlyUntouched && row.piece.trim()) continue;
        const res = await suggestAccessionNumberAction({
          galleryProfileId: props.galleryProfileId,
          artistName: props.artistName,
          artistProfileId: props.artistProfileId ?? null,
          year: props.creationYear,
          accessionYear: yearNum,
          artistNumber: typedArtist,
          reserved,
        });
        if (res.error || !res.suggestion) {
          setError(res.error ?? 'Could not suggest a number.');
          return;
        }
        const parts = accessionFieldValues(res.suggestion, format);
        if (!parts) continue;
        reserved.push(res.suggestion);
        if (!artistTouched) nextArtist = parts.artist;
        nextRows[j] = { ...row, piece: parts.piece };
      }
      setArtist(nextArtist);
      setRows(nextRows);
    });
  }

  // Galleries and institutions: fill numbers in as the artist and year are entered.
  const artistKey = `${props.artistProfileId ?? ''}|${props.artistName.trim().toLowerCase()}`;
  const needsFill = rows.some((r) => !r.pieceTouched) || !artistTouched;
  useEffect(() => {
    if (!props.required || custom || !needsFill) return;
    if (!props.artistName.trim() && !props.artistProfileId) return;
    if (!/^\d{4}$/.test(year)) return;
    const t = setTimeout(() => suggest({ onlyUntouched: true }), 600);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- re-suggest only when what the number depends on changes
  }, [props.required, custom, artistKey, year, artistTouched ? artist : '', props.items.length, props.galleryProfileId]);

  // Flag numbers this institution (or this form) already uses.
  const values = props.items.map((i) => i.accessionNumber);
  const valuesKey = values.join('|');
  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(async () => {
      const next: Record<number, boolean> = {};
      for (let j = 0; j < values.length; j++) {
        const v = values[j]!.trim();
        if (!v) continue;
        const inForm = values.some((o, k) => k !== j && o.trim().toLowerCase() === v.toLowerCase());
        const res = await checkAccessionNumberAction({
          galleryProfileId: props.galleryProfileId,
          accessionNumber: v,
          excludeArtworkId: props.excludeArtworkId ?? null,
        });
        next[j] = inForm || res.status === 'duplicate';
      }
      if (!cancelled) setDuplicates(next);
    }, 500);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- valuesKey stands for values
  }, [valuesKey, props.galleryProfileId, props.excludeArtworkId]);

  if (props.items.length === 0) return null;

  const sep = props.settings.separator;
  const label = (
    <Label className={props.labelClassName}>
      Accession number{multi ? 's' : ''}
      {props.required ? <span className="text-wine"> *</span> : null}
      {!props.required ? <span className="text-ink/50 font-serif text-xs font-normal"> (optional)</span> : null}
    </Label>
  );

  if (custom) {
    return (
      <div className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="space-y-1">
            {label}
            <p className="text-ink/60 font-serif text-xs">
              {freeTextOnly
                ? 'Your institution uses its own numbering, so type each number as it appears in your records.'
                : 'Type the number exactly as it appears in your records.'}
            </p>
          </div>
          {!freeTextOnly ? (
            <button
              type="button"
              onClick={() => {
                props.items.forEach((_, j) => props.onChange(j, ''));
                setCustom(false);
              }}
              className="text-wine font-serif text-xs underline underline-offset-4"
            >
              Build from year, artist and piece
            </button>
          ) : null}
        </div>
        {props.items.map((item, j) => (
          <div key={j} className="space-y-1">
            {multi ? <p className="text-ink/70 truncate font-serif text-xs">{item.title || `Work ${j + 1}`}</p> : null}
            <Input
              value={item.accessionNumber}
              onChange={(e) => props.onChange(j, e.target.value)}
              className={`${inputClass} tabular-nums`}
              aria-invalid={duplicates[j] || (props.required && !item.accessionNumber.trim()) || undefined}
            />
            {duplicates[j] ? (
              <p className="text-destructive font-serif text-xs">This accession number is already used.</p>
            ) : null}
          </div>
        ))}
        {error ? <p className="text-destructive font-serif text-xs">{error}</p> : null}
      </div>
    );
  }

  const setRow = (j: number, patch: Partial<AccessionRow>) =>
    setRows((prev) => prev.map((r, k) => (k === j ? { ...r, ...patch } : r)));
  const smallLabel = 'text-ink/60 font-serif text-[11px] uppercase tracking-[0.1em]';

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          {label}
          <p className="text-ink/60 font-serif text-xs">
            Year acquired {sep} artist number {sep} piece number, with the number in a series if it has one,
            e.g. {accessionExample(format)}{sep}3.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => suggest({ onlyUntouched: false })}
          disabled={pending || (!props.artistName.trim() && !props.artistProfileId)}
          title={!props.artistName.trim() ? 'Enter the artist first' : undefined}
        >
          {pending ? 'Numbering…' : 'Suggest'}
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:max-w-sm">
        <div className="space-y-1">
          <Label htmlFor="accessionYear" className={smallLabel}>Year acquired</Label>
          <Input
            id="accessionYear"
            inputMode="numeric"
            maxLength={4}
            value={year}
            onChange={(e) => {
              setYearTouched(true);
              setYear(digitsOnly(e.target.value, 4));
            }}
            placeholder="YYYY"
            className={`${inputClass} tabular-nums`}
            aria-invalid={(props.required && !/^\d{4}$/.test(year)) || undefined}
          />
        </div>
        <div className="space-y-1">
          <Label htmlFor="accessionArtist" className={smallLabel}>Artist #</Label>
          <Input
            id="accessionArtist"
            inputMode="numeric"
            maxLength={6}
            value={artist}
            onChange={(e) => {
              setArtistTouched(true);
              setArtist(digitsOnly(e.target.value, 6));
            }}
            placeholder={'0'.repeat(Math.max(0, format.artistDigits - 1)) + '1'}
            className={`${inputClass} tabular-nums`}
            aria-invalid={(props.required && !artist) || undefined}
          />
        </div>
      </div>

      {rows.slice(0, props.items.length).map((row, j) => {
        const value = composed[j] ?? '';
        return (
          <div key={j} className="space-y-1">
            {multi ? (
              <p className="text-ink/70 truncate font-serif text-xs">{props.items[j]!.title || `Work ${j + 1}`}</p>
            ) : null}
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-24 space-y-1">
                <Label htmlFor={`accessionPiece-${j}`} className={smallLabel}>Piece #</Label>
                <Input
                  id={`accessionPiece-${j}`}
                  inputMode="numeric"
                  maxLength={6}
                  value={row.piece}
                  onChange={(e) => setRow(j, { piece: digitsOnly(e.target.value, 6), pieceTouched: true })}
                  placeholder={'0'.repeat(Math.max(0, format.pieceDigits - 1)) + '1'}
                  className={`${inputClass} tabular-nums`}
                  aria-invalid={(props.required && !row.piece) || undefined}
                />
              </div>
              <div className="w-24 space-y-1">
                <Label htmlFor={`accessionSeries-${j}`} className={smallLabel}>In series</Label>
                <Input
                  id={`accessionSeries-${j}`}
                  inputMode="numeric"
                  maxLength={4}
                  value={row.series}
                  onChange={(e) => setRow(j, { series: digitsOnly(e.target.value, 4) })}
                  placeholder="—"
                  className={`${inputClass} tabular-nums`}
                />
              </div>
              <div className="min-w-[9rem] flex-1 space-y-1">
                <p className={smallLabel}>Accession number</p>
                <p
                  className={`border-wine/20 bg-parchment/50 rounded-md border px-3 py-2 font-serif text-base tabular-nums ${
                    value ? 'text-ink' : 'text-ink/40'
                  }`}
                  aria-live="polite"
                >
                  {value ||
                    [year || 'YYYY', artist || '##', row.piece || '##'].join(sep) + (row.series ? `${sep}${row.series}` : '')}
                </p>
              </div>
            </div>
            {duplicates[j] ? (
              <p className="text-destructive font-serif text-xs">This accession number is already used.</p>
            ) : null}
          </div>
        );
      })}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {error ? <p className="text-destructive font-serif text-xs">{error}</p> : <span />}
        <button
          type="button"
          onClick={() => setCustom(true)}
          className="text-ink/60 font-serif text-xs underline underline-offset-4"
        >
          Use a number in another format
        </button>
      </div>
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
