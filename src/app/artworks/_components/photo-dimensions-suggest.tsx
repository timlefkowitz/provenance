'use client';

import { useState, useTransition } from 'react';
import { Loader2, Ruler } from 'lucide-react';

import { Button } from '@kit/ui/button';
import { cn } from '@kit/ui/utils';

import { loadUnitPref } from '~/components/dimensions-input';
import {
  acceptedValues,
  photoDimensionsNote,
  PROVENANCE_GUESS_LABEL,
  suggestionInUnit,
  type DimensionSuggestion,
  type DimensionsSource,
  type PhotoDimensionAnalysis,
} from '~/lib/artwork-measure/suggest';
import { formatNumber, type DimensionUnit } from '~/lib/dimensions';

import { analyzeArtworkPhoto } from '../_actions/analyze-artwork-photo';

const SOURCE_LABEL: Record<DimensionSuggestion['source'], string> = {
  lidar: 'Measured (LiDAR)',
  reference: 'Scaled from an object in the photo',
  ai_estimate: 'Estimated from the photo',
};

/**
 * "Suggest size from photo": sends the artwork photo to analyzeArtworkPhoto and
 * lists what it found. Choosing one fills the dimensions field and records how
 * the size was obtained, so photo guesses are labeled "Provenance guess".
 */
export function PhotoDimensionsSuggest({
  file,
  imageUrl,
  onAccept,
  className,
}: {
  /** A photo picked in this form (add form). */
  file?: File | null;
  /** The artwork's stored image (edit form). Used when there is no file. */
  imageUrl?: string | null;
  onAccept: (dimensions: string, source: Exclude<DimensionsSource, 'manual'>) => void;
  className?: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [analysis, setAnalysis] = useState<PhotoDimensionAnalysis | null>(null);
  const [unit, setUnit] = useState<DimensionUnit>('in');

  const hasPhoto = Boolean(file || imageUrl);

  const run = () => {
    setError(null);
    setAnalysis(null);
    setUnit(loadUnitPref());
    const fd = new FormData();
    if (file) fd.append('file', file);
    else if (imageUrl) fd.append('imageUrl', imageUrl);
    startTransition(async () => {
      try {
        const result = await analyzeArtworkPhoto(fd);
        if (!result.success) {
          setError(result.error);
          return;
        }
        const rest: PhotoDimensionAnalysis = {
          aspectRatio: result.aspectRatio,
          suggestions: result.suggestions,
          hasFrame: result.hasFrame,
          referenceObject: result.referenceObject,
        };
        setAnalysis(rest);
        if (rest.suggestions.length === 0) {
          setError('Found the artwork, but not enough to suggest a size. Measure it, or retake with a card or sheet of paper taped beside it.');
        }
      } catch (err) {
        console.error('[PhotoDimensionsSuggest] failed', err);
        setError('Size suggestion failed. Try again.');
      }
    });
  };

  const accept = (s: DimensionSuggestion) => {
    const inUnit = suggestionInUnit(s, unit);
    const v = acceptedValues(inUnit);
    onAccept(`${formatNumber(v.height)} × ${formatNumber(v.width)} ${unit}`, s.source);
    setAnalysis(null);
  };

  if (!hasPhoto) return null;

  return (
    <div className={cn('space-y-2', className)}>
      <Button type="button" variant="outline" size="sm" onClick={run} disabled={pending} className="h-8 gap-1.5 text-xs">
        {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ruler className="h-3.5 w-3.5" />}
        {pending ? 'Reading photo…' : 'Suggest size from photo'}
      </Button>

      {error && <p className="text-xs text-red-700">{error}</p>}

      {analysis && analysis.suggestions.length > 0 && (
        <div className="space-y-2 rounded-md border border-ink/15 bg-white p-3">
          <p className="text-xs text-ink/60">
            Pick one to fill in the size. Sizes read from a photo are marked{' '}
            <span className="font-semibold text-amber-900">{PROVENANCE_GUESS_LABEL}</span> until you measure the work.
          </p>
          <ul className="space-y-2">
            {analysis.suggestions.map((raw, i) => {
              const s = suggestionInUnit(raw, unit);
              const v = acceptedValues(s);
              const note = photoDimensionsNote(s.source);
              return (
                <li key={`${s.source}-${i}`} className="flex flex-wrap items-start justify-between gap-2 border-t border-ink/10 pt-2 first:border-t-0 first:pt-0">
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-sm font-serif text-ink">
                      {formatNumber(v.height)} × {formatNumber(v.width)} {unit}
                      {v.standard && <span className="ml-1.5 text-xs text-ink/50">(standard size)</span>}
                    </p>
                    <p className="text-xs text-ink/60">
                      {SOURCE_LABEL[s.source]} · {s.confidence} confidence
                      {s.range && (
                        <>
                          {' '}· likely {formatNumber(Math.round(s.range.height[0]))}–{formatNumber(Math.round(s.range.height[1]))} ×{' '}
                          {formatNumber(Math.round(s.range.width[0]))}–{formatNumber(Math.round(s.range.width[1]))} {unit}
                        </>
                      )}
                    </p>
                    {s.cues && s.cues.length > 0 && <p className="text-xs text-ink/50">{s.cues.join(' · ')}</p>}
                    {s.warning && <p className="text-xs text-amber-800">{s.warning}</p>}
                    {!s.warning && note && <p className="text-xs italic text-amber-900/80">{note}</p>}
                  </div>
                  <Button type="button" size="sm" variant="secondary" className="h-7 text-xs" onClick={() => accept(raw)}>
                    Use
                  </Button>
                </li>
              );
            })}
          </ul>
          <button type="button" className="text-xs text-ink/50 underline" onClick={() => setAnalysis(null)}>
            Dismiss
          </button>
        </div>
      )}
    </div>
  );
}
