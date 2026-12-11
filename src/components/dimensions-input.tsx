'use client';

import { useEffect, useRef, useState } from 'react';
import { Input } from '@kit/ui/input';
import { cn } from '@kit/ui/utils';
import {
  applyDimensionUnit,
  formatDimensions,
  parseDimensions,
  splitDimensionsForEditing,
  type DimensionUnit,
} from '~/lib/dimensions';

const UNIT_PREF_KEY = 'provenance.dimensionUnit';

export function loadUnitPref(): DimensionUnit {
  if (typeof window === 'undefined') return 'in';
  try {
    return window.localStorage.getItem(UNIT_PREF_KEY) === 'cm' ? 'cm' : 'in';
  } catch {
    return 'in';
  }
}

function saveUnitPref(unit: DimensionUnit) {
  try {
    window.localStorage.setItem(UNIT_PREF_KEY, unit);
  } catch {
    // private mode etc. — the toggle still works for this field
  }
}

interface DimensionsInputProps {
  id?: string;
  /** Stored value, e.g. "30 × 40 in". */
  value: string;
  /** Called with the canonical stored value ("30 × 40 in"), or raw text we could not read. */
  onChange: (value: string) => void;
  className?: string;
  inputClassName?: string;
  'aria-label'?: string;
  /** Hide the "Shows as …" line, for tight layouts like table rows. */
  compact?: boolean;
  /** Add feet to the preview, e.g. for sizes read from a photo. */
  showFeet?: boolean;
}

/**
 * Dimensions field with an in / cm toggle. People type the numbers ("30 x 40",
 * "60 × 80 × 4, framed"); the toggle supplies the unit, and the preview shows how
 * it will read on the certificate in both units.
 */
export function DimensionsInput({
  id,
  value,
  onChange,
  className,
  inputClassName,
  compact,
  showFeet,
  ...rest
}: DimensionsInputProps) {
  const initial = splitDimensionsForEditing(value);
  const [text, setText] = useState(initial.text);
  const [unit, setUnit] = useState<DimensionUnit>(initial.unit ?? 'in');
  const lastEmitted = useRef(value);

  // Fall back to the person's last-used unit once mounted (localStorage is client-only).
  useEffect(() => {
    if (!initial.unit) setUnit(loadUnitPref());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pick up value changes made outside the field (form reset, AI fill, etc.).
  useEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    const next = splitDimensionsForEditing(value);
    setText(next.text);
    if (next.unit) setUnit(next.unit);
  }, [value]);

  const emit = (nextText: string, nextUnit: DimensionUnit) => {
    const stored = applyDimensionUnit(nextText, nextUnit);
    lastEmitted.current = stored;
    onChange(stored);
  };

  const handleText = (next: string) => {
    setText(next);
    // A unit typed into the text drives the toggle.
    const own = parseDimensions(next);
    const nextUnit = own?.unit ?? unit;
    if (own && own.unit !== unit) setUnit(own.unit);
    emit(next, nextUnit);
  };

  const handleUnit = (next: DimensionUnit) => {
    setUnit(next);
    saveUnitPref(next);
    // If the text spells out the old unit, swap it for the new one so the toggle wins.
    const own = parseDimensions(text);
    const nextText = own ? splitDimensionsForEditing(text).text : text;
    if (nextText !== text) setText(nextText);
    emit(nextText, next);
  };

  const handleBlur = () => {
    // Show the tidied numbers once they leave the field.
    const tidy = splitDimensionsForEditing(applyDimensionUnit(text, unit));
    if (tidy.unit && tidy.text !== text) setText(tidy.text);
  };

  const preview = text.trim() ? formatDimensions(applyDimensionUnit(text, unit), { feet: showFeet }) : '';
  const readable = Boolean(parseDimensions(applyDimensionUnit(text, unit)));

  return (
    <div className={cn('space-y-1', className)}>
      <div className="flex items-stretch gap-2">
        <Input
          id={id}
          value={text}
          onChange={(e) => handleText(e.target.value)}
          onBlur={handleBlur}
          placeholder={unit === 'in' ? 'e.g., 24 × 36' : 'e.g., 60 × 90'}
          inputMode="text"
          className={cn('flex-1', inputClassName)}
          aria-label={rest['aria-label']}
        />
        <div
          role="radiogroup"
          aria-label="Dimension unit"
          className="inline-flex shrink-0 overflow-hidden rounded-md border border-input text-sm font-serif"
        >
          {(['in', 'cm'] as const).map((u) => (
            <button
              key={u}
              type="button"
              role="radio"
              aria-checked={unit === u}
              onClick={() => handleUnit(u)}
              className={cn(
                'px-3 transition-colors',
                unit === u ? 'bg-ink text-parchment' : 'bg-transparent text-ink/70 hover:bg-ink/5',
              )}
            >
              {u}
            </button>
          ))}
        </div>
      </div>
      {!compact && preview && (
        <p className="text-xs font-serif text-ink/60" aria-live="polite">
          {readable ? <>Shows as {preview}</> : <>Shown as typed (add numbers like 24 × 36 to convert)</>}
        </p>
      )}
    </div>
  );
}
