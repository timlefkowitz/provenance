/**
 * Common stretcher, panel and paper sizes, and the known-size objects people can
 * put in a photo for scale. Used to round a measured or estimated size to the
 * size the work most likely is ("24.3 × 29.6" → "24 × 30").
 */
import { CM_PER_INCH, type DimensionUnit } from '~/lib/dimensions';

interface StandardSize {
  /** Short side, long side, in `unit`. */
  sides: [number, number];
  unit: DimensionUnit;
  label?: string;
}

const INCH_SIZES: [number, number, string?][] = [
  [5, 7], [8, 10], [8.5, 11, 'letter'], [9, 12], [11, 14], [11, 17], [12, 12], [12, 16], [12, 24],
  [14, 18], [16, 16], [16, 20], [18, 18], [18, 24], [20, 20], [20, 24], [22, 30, 'full sheet'], [22, 28],
  [24, 24], [24, 30], [24, 36], [24, 48], [30, 30], [30, 40], [30, 48], [36, 36], [36, 48], [36, 60],
  [40, 60], [48, 48], [48, 60], [48, 72], [60, 72], [60, 84], [72, 72],
];

const CM_SIZES: [number, number, string?][] = [
  [21, 29.7, 'A4'], [29.7, 42, 'A3'], [42, 59.4, 'A2'], [59.4, 84.1, 'A1'], [84.1, 118.9, 'A0'],
  [20, 20], [20, 25], [24, 30], [30, 30], [30, 40], [35, 50], [40, 40], [40, 50], [40, 60], [50, 50],
  [50, 60], [50, 70], [60, 60], [60, 80], [60, 90], [70, 70], [70, 100], [80, 80], [80, 100], [80, 120],
  [90, 120], [100, 100], [100, 120], [100, 150], [120, 120], [120, 160], [150, 200],
];

const STANDARD_SIZES: StandardSize[] = [
  ...INCH_SIZES.map(([a, b, label]) => ({ sides: [a, b] as [number, number], unit: 'in' as const, label })),
  ...CM_SIZES.map(([a, b, label]) => ({ sides: [a, b] as [number, number], unit: 'cm' as const, label })),
];

export interface SnappedSize {
  height: number;
  width: number;
  unit: DimensionUnit;
  label?: string;
  /** Largest relative difference between a measured side and the snapped side. */
  error: number;
}

/**
 * Nearest standard size in the same unit, keeping orientation, if every side is
 * within `tolerance` (relative). Returns null when nothing is close enough.
 */
export function snapToStandard(
  height: number,
  width: number,
  unit: DimensionUnit,
  tolerance = 0.06,
): SnappedSize | null {
  if (!(height > 0) || !(width > 0)) return null;
  const portrait = height >= width;
  const short = Math.min(height, width);
  const long = Math.max(height, width);
  let best: SnappedSize | null = null;
  for (const s of STANDARD_SIZES) {
    if (s.unit !== unit) continue;
    const [ss, sl] = s.sides;
    const error = Math.max(Math.abs(short - ss) / ss, Math.abs(long - sl) / sl);
    if (error > tolerance || (best && error >= best.error)) continue;
    best = {
      height: portrait ? sl : ss,
      width: portrait ? ss : sl,
      unit,
      label: s.label,
      error,
    };
  }
  return best;
}

/** Round a measured length the way people write it: ¼ in, or 0.5 cm. */
export function roundMeasurement(value: number, unit: DimensionUnit): number {
  const step = unit === 'in' ? 0.25 : 0.5;
  return Math.round(value / step) * step;
}

export type ReferenceObjectKind = 'credit_card' | 'us_letter' | 'a4' | 'us_dollar';

/** Real sizes of reference objects, in inches (ISO/IEC 7810 ID-1, ANSI letter, ISO 216 A4, US banknote). */
export const REFERENCE_OBJECTS: Record<ReferenceObjectKind, { label: string; inches: [number, number] }> = {
  credit_card: { label: 'credit or ID card', inches: [3.370, 2.125] },
  us_letter: { label: 'letter-size paper', inches: [11, 8.5] },
  a4: { label: 'A4 paper', inches: [297 / 10 / CM_PER_INCH, 210 / 10 / CM_PER_INCH] },
  us_dollar: { label: 'US dollar bill', inches: [6.14, 2.61] },
};

export function isReferenceObjectKind(v: unknown): v is ReferenceObjectKind {
  return typeof v === 'string' && v in REFERENCE_OBJECTS;
}
