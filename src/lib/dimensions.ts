/**
 * Artwork dimensions: one parser and formatter shared by every form, certificate,
 * label and listing, so a work entered in inches or centimeters reads the same way
 * everywhere and always shows both units.
 *
 * Storage stays the free-text `artworks.dimensions` column. We save a canonical
 * string in the unit the user entered ("30 × 40 in", "76.2 × 101.6 × 3 cm") and
 * compute the other unit at display time, so the two can never drift apart.
 * Strings we cannot read (no unit, prose, "variable") are shown exactly as typed.
 */

export type DimensionUnit = 'in' | 'cm';

export interface ParsedDimensions {
  /** Height, width, depth (as many as were given, 1–3), in `unit`. */
  values: number[];
  unit: DimensionUnit;
  /** Anything after the measurements that we keep verbatim, e.g. "framed". */
  note: string;
}

export const CM_PER_INCH = 2.54;

const NUM = String.raw`\d*[¼½¾⅛⅜⅝⅞]|\d+(?:[.,]\d+)?(?:\s+\d+\/\d+)?|\d+\/\d+`;
const SEP = String.raw`\s*(?:x|×|\*|by)\s*`;
const IN_UNIT = String.raw`(?:inches|inchs|inch|in\.?(?![a-z])|["”″]|'')`;
const FT_UNIT = String.raw`(?:feet|foot|ft\.?(?![a-z])|['’′](?!'))`;
const CM_UNIT = String.raw`(?:centimeters|centimetres|centimeter|centimetre|cm\.?(?![a-z]))`;
const MM_UNIT = String.raw`(?:millimeters|millimetres|mm\.?(?![a-z]))`;
const UNIT = `(${IN_UNIT}|${FT_UNIT}|${CM_UNIT}|${MM_UNIT})`;

// A number may carry its own unit ("30in x 40in") — accept it, and require the
// group to end with a unit so "30 x 40" alone stays unparsed (ambiguous).
const NUM_WITH_UNIT = `(${NUM})\\s*(?:${UNIT})?`;
const GROUP = new RegExp(
  `^\\s*${NUM_WITH_UNIT}(?:${SEP}${NUM_WITH_UNIT})?(?:${SEP}${NUM_WITH_UNIT})?`,
  'i',
);

const VULGAR: Record<string, number> = { '¼': 0.25, '½': 0.5, '¾': 0.75, '⅛': 0.125, '⅜': 0.375, '⅝': 0.625, '⅞': 0.875 };

function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  const vulgar = s.match(/^(\d*)([¼½¾⅛⅜⅝⅞])$/);
  if (vulgar) return (vulgar[1] ? parseInt(vulgar[1], 10) : 0) + VULGAR[vulgar[2]!]!;
  const mixed = s.match(/^(\d+(?:\.\d+)?)\s+(\d+)\/(\d+)$/);
  if (mixed) return parseFloat(mixed[1]!) + parseInt(mixed[2]!, 10) / parseInt(mixed[3]!, 10);
  const frac = s.match(/^(\d+)\/(\d+)$/);
  if (frac) return parseInt(frac[1]!, 10) / parseInt(frac[2]!, 10);
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
}

type RawUnit = DimensionUnit | 'mm' | 'ft';

function unitOf(raw: string | undefined): RawUnit | null {
  if (!raw) return null;
  if (new RegExp(`^${IN_UNIT}$`, 'i').test(raw)) return 'in';
  if (new RegExp(`^${FT_UNIT}$`, 'i').test(raw)) return 'ft';
  if (new RegExp(`^${CM_UNIT}$`, 'i').test(raw)) return 'cm';
  if (new RegExp(`^${MM_UNIT}$`, 'i').test(raw)) return 'mm';
  return null;
}

/**
 * Read a dimensions string. Returns null when there is no clear unit or the text
 * does not start with measurements — callers should then show the raw text.
 */
export function parseDimensions(input: string | null | undefined): ParsedDimensions | null {
  if (!input) return null;
  const text = input.trim();
  const m = text.match(GROUP);
  if (!m) return null;

  const values: number[] = [];
  const units: RawUnit[] = [];
  for (let i = 1; i < m.length; i += 2) {
    if (m[i] === undefined) continue;
    const n = parseNumber(m[i]!);
    if (n === null || n <= 0) return null;
    values.push(n);
    const u = unitOf(m[i + 1]);
    if (m[i + 1] && !u) return null;
    if (u) units.push(u);
  }
  if (units.length === 0) return null;
  // Mixed units within one group ("30 in x 76 cm") is not something we can trust.
  if (units.some((u) => u !== units[0])) return null;

  // Fold mm into cm and feet into inches so every value is one of the two display units.
  const raw = units[0]!;
  const unit: DimensionUnit = raw === 'mm' || raw === 'cm' ? 'cm' : 'in';
  const out = raw === 'mm' ? values.map((v) => v / 10) : raw === 'ft' ? values.map((v) => v * 12) : values;

  let rest = text.slice(m[0].length).trim();
  // A stored value that already carries the other unit in parentheses — drop it,
  // we recompute it so it always matches.
  rest = rest
    .replace(new RegExp(`^\\((?:\\s*(?:${NUM})\\s*(?:${UNIT})?(?:${SEP})?)+\\)`, 'i'), '')
    .replace(new RegExp(`^[/;|]\\s*(?:(?:${NUM})\\s*(?:${UNIT})?(?:${SEP})?)+`, 'i'), '')
    .trim()
    .replace(/^[,;·\-–—]\s*/, '')
    .trim();

  return { values: out, unit, note: rest };
}

/** Round to one decimal and drop a trailing ".0". */
export function formatNumber(n: number): string {
  const r = Math.round(n * 10) / 10;
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

export function convert(values: number[], from: DimensionUnit, to: DimensionUnit): number[] {
  if (from === to) return values;
  return from === 'in' ? values.map((v) => v * CM_PER_INCH) : values.map((v) => v / CM_PER_INCH);
}

/**
 * Museum display style: inches as a mixed fraction to the nearest 1/8
 * ("21 3/4"), centimetres to two decimals ("55.25").
 */
export function formatDisplayNumber(n: number, unit: DimensionUnit): string {
  if (unit === 'cm') {
    const r = Math.round((n + 1e-9) * 100) / 100;
    return String(r);
  }
  const eighths = Math.round(n * 8);
  const whole = Math.floor(eighths / 8);
  let num = eighths % 8;
  if (num === 0) return String(whole);
  let den = 8;
  while (num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  return whole > 0 ? `${whole} ${num}/${den}` : `${num}/${den}`;
}

function joinValues(values: number[], unit: DimensionUnit): string {
  return `${values.map(formatNumber).join(' × ')} ${unit}`;
}

function joinDisplayValues(values: number[], unit: DimensionUnit): string {
  return `${values.map((v) => formatDisplayNumber(v, unit)).join(' × ')} ${unit}`;
}

/** Canonical stored form, in the entered unit: "30 × 40 in", "76 × 101.5 cm, framed". */
export function toStoredDimensions(parsed: ParsedDimensions): string {
  const base = joinValues(parsed.values, parsed.unit);
  return parsed.note ? `${base}, ${parsed.note}` : base;
}

export interface FormatOptions {
  /** Which unit leads. Defaults to the unit the dimensions were entered in. */
  primary?: DimensionUnit;
  /** Show the other unit in parentheses. Defaults to true. */
  both?: boolean;
  /** Also show feet, e.g. for sizes read from a photo. Defaults to false. */
  feet?: boolean;
}

/** Inches as decimal feet, to two places: 40 → "3.33". */
export function formatFeet(inches: number): string {
  return String(Math.round((inches / 12 + 1e-9) * 100) / 100);
}

/**
 * Display a dimensions value with both units, e.g. "30 × 40 in (76.2 × 101.6 cm)".
 * Falls back to the trimmed original text when it cannot be parsed.
 */
export function formatDimensions(input: string | null | undefined, opts: FormatOptions = {}): string {
  if (!input) return '';
  const parsed = parseDimensions(input);
  if (!parsed) return input.trim();
  const primary = opts.primary ?? parsed.unit;
  const secondary: DimensionUnit = primary === 'in' ? 'cm' : 'in';
  const main = joinDisplayValues(convert(parsed.values, parsed.unit, primary), primary);
  const both = opts.both ?? true;
  const extras: string[] = [];
  if (both) extras.push(joinDisplayValues(convert(parsed.values, parsed.unit, secondary), secondary));
  if (opts.feet) extras.push(`${convert(parsed.values, parsed.unit, 'in').map(formatFeet).join(' × ')} ft`);
  const pair = extras.length ? `${main} (${extras.join('; ')})` : main;
  return parsed.note ? `${pair}, ${parsed.note}` : pair;
}

/**
 * Tidy what a user typed before saving: canonical spacing and "×", mm folded into cm,
 * any stale second-unit copy dropped. Text we cannot read is saved as typed.
 */
export function normalizeDimensionsInput(input: string | null | undefined): string {
  if (!input) return '';
  const trimmed = input.trim();
  const parsed = parseDimensions(trimmed);
  return parsed ? toStoredDimensions(parsed) : trimmed;
}

/** The largest measurement, in inches — used to pick label sizes. */
export function largestDimensionInches(input: string | null | undefined): number | null {
  const parsed = parseDimensions(input);
  if (!parsed) return null;
  return Math.max(...convert(parsed.values, parsed.unit, 'in'));
}

const BARE_GROUP = new RegExp(`^\\s*(?:${NUM})(?:${SEP}(?:${NUM})){0,2}`, 'i');

/**
 * Build the stored value from what someone typed plus the unit toggle they chose.
 * A unit written in the text wins; otherwise the toggle's unit is applied to the
 * leading numbers ("30 x 40, framed" + in → "30 × 40 in, framed").
 */
export function applyDimensionUnit(text: string, unit: DimensionUnit): string {
  const trimmed = text.trim();
  if (!trimmed) return '';
  const own = parseDimensions(trimmed);
  if (own) return toStoredDimensions(own);
  const m = trimmed.match(BARE_GROUP);
  if (!m) return trimmed;
  const parsed = parseDimensions(`${m[0].trim()} ${unit}${trimmed.slice(m[0].length)}`);
  return parsed ? toStoredDimensions(parsed) : trimmed;
}

/** Split a stored value back into the editable numbers and its unit. */
export function splitDimensionsForEditing(
  value: string | null | undefined,
): { text: string; unit: DimensionUnit | null } {
  const parsed = parseDimensions(value);
  if (!parsed) return { text: value?.trim() ?? '', unit: null };
  const nums = parsed.values.map(formatNumber).join(' × ');
  return { text: parsed.note ? `${nums}, ${parsed.note}` : nums, unit: parsed.unit };
}

export const IMAGE_DIMENSION_LABELS = ['image', 'sheet', 'plate', 'frame'] as const;
export type ImageDimensionLabel = (typeof IMAGE_DIMENSION_LABELS)[number];

/**
 * Object dimensions plus an optional second set for print and labels:
 * "21 3/4 × 29 5/8 in (55.25 × 75.25 cm); sheet: 19 1/2 × 27 1/2 in (49.53 × 69.85 cm)".
 */
export function formatAllDimensions(
  dimensions: string | null | undefined,
  imageDimensions?: string | null,
  imageLabel?: string | null,
): string {
  const main = formatDimensions(dimensions);
  const second = formatDimensions(imageDimensions);
  if (!second) return main;
  const tagged = `${(imageLabel || 'image').trim()}: ${second}`;
  return main ? `${main}; ${tagged}` : tagged;
}

/** Heading for the second set of dimensions: "Image Dimensions", "Sheet Dimensions"… */
export function imageDimensionsHeading(label: string | null | undefined): string {
  const l = (label || 'image').trim();
  return `${l.charAt(0).toUpperCase()}${l.slice(1)} Dimensions`;
}
