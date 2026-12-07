/**
 * Turns what a vision model saw in an artwork photo into dimension suggestions.
 * Pure (no server or client imports) so it is shared by the server action, the
 * form UI and the tests.
 *
 * Trust order, best first: a measurement (iOS LiDAR/ARKit), a known-size object
 * on the wall, then the model's own guess. The perspective-corrected aspect
 * ratio from the corners is better than the model's numbers, so it also shapes
 * the guess.
 */
import { convert, formatNumber, type DimensionUnit } from '~/lib/dimensions';
import {
  isUsableQuad,
  measureWithReference,
  quadToPixels,
  rectifiedAspectRatio,
  type ImageSize,
  type Point,
  type Quad,
} from './geometry';
import {
  isReferenceObjectKind,
  REFERENCE_OBJECTS,
  roundMeasurement,
  snapToStandard,
  type ReferenceObjectKind,
} from './standard-sizes';

export type DimensionsSource = 'manual' | 'lidar' | 'reference' | 'ai_estimate';

export const DIMENSIONS_SOURCES: readonly DimensionsSource[] = ['manual', 'lidar', 'reference', 'ai_estimate'];

export function isDimensionsSource(v: unknown): v is DimensionsSource {
  return typeof v === 'string' && (DIMENSIONS_SOURCES as readonly string[]).includes(v);
}

export interface DimensionSuggestion {
  /** How the size was obtained. */
  source: Exclude<DimensionsSource, 'manual'>;
  /** Height and width in `unit`. */
  height: number;
  width: number;
  unit: DimensionUnit;
  /** Plausible range for an estimate, same unit. */
  range?: { height: [number, number]; width: [number, number] };
  confidence: 'low' | 'medium' | 'high';
  /** Short reasons the user can read ("standard outlet beside it"). */
  cues?: string[];
  /** Something the user should know before trusting it. */
  warning?: string;
}

export interface PhotoDimensionAnalysis {
  /** True width / height of the artwork, when its corners were found. */
  aspectRatio: number | null;
  /** Best suggestion first. Empty when nothing usable was found. */
  suggestions: DimensionSuggestion[];
  hasFrame: boolean;
  /** Set when a reference object was seen, even if it couldn't be used. */
  referenceObject: ReferenceObjectKind | null;
}

export const DIMENSIONS_PHOTO_PROMPT = `
You look at a photo of an artwork (painting, print, drawing, photograph, textile, relief) and help estimate its physical size.
Return one JSON object with exactly these keys:
- artwork_found: boolean (false if there is no single flat artwork as the main subject)
- has_frame: boolean
- artwork_corners: the four corners of the artwork itself (canvas edge, or the paper/image edge inside any mat), as
  {"tl":[x,y],"tr":[x,y],"br":[x,y],"bl":[x,y]} with x and y as fractions of image width and height (0 = left/top, 1 = right/bottom).
  Name corners by their position on the artwork (tl = artwork's top-left) even when photographed at an angle. Be precise: these
  corners are used to correct perspective. null if the corners are not all visible.
- reference_object: null, or {"kind": "credit_card" | "us_letter" | "a4" | "us_dollar", "corners": same format as above,
  "flat_on_wall": boolean} when one of those objects is clearly visible. flat_on_wall is true only if it lies flat in the same plane as the
  artwork (taped to the wall, resting flat on the canvas), not held in a hand or standing on a shelf in front.
- estimate: your best guess of the artwork's size (without frame) from scale cues in the scene: outlets (~4.5 in / 11.4 cm tall plates),
  light switches, door frames (~80 in / 203 cm), skirting boards, furniture, people, hands, easels, floor tiles, stretcher depth, brushwork and
  canvas weave. {"height": number, "width": number, "unit": "in" | "cm", "height_range": [low, high], "width_range": [low, high],
  "confidence": "low" | "medium" | "high", "cues": string[] (max 3, a few words each, name the objects you used)}.
  Use "low" confidence and wide ranges when the photo is cropped tight with nothing for scale. null if artwork_found is false.
Respond with JSON only.
`.trim();

function toPoint(v: unknown): Point | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const x = Number(v[0]);
  const y = Number(v[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  // Allow slight overshoot past the edge but reject nonsense.
  if (x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return null;
  return { x, y };
}

export function parseQuad(v: unknown): Quad | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  const tl = toPoint(o.tl);
  const tr = toPoint(o.tr);
  const br = toPoint(o.br);
  const bl = toPoint(o.bl);
  if (!tl || !tr || !br || !bl) return null;
  return { tl, tr, br, bl };
}

function positive(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function range(v: unknown): [number, number] | null {
  if (!Array.isArray(v) || v.length < 2) return null;
  const a = positive(v[0]);
  const b = positive(v[1]);
  if (!a || !b) return null;
  return a <= b ? [a, b] : [b, a];
}

function confidence(v: unknown): DimensionSuggestion['confidence'] {
  return v === 'high' || v === 'medium' ? v : 'low';
}

/** How far a reference object's two sides may disagree on scale before we stop trusting it. */
const MAX_REFERENCE_DISAGREEMENT = 0.12;

/**
 * Build suggestions from the model's raw JSON. `size` is the pixel size of the
 * image the model saw; `focalPx` comes from EXIF when the photo kept it.
 */
export function analyzeModelOutput(
  raw: unknown,
  size: ImageSize,
  focalPx?: number | null,
): PhotoDimensionAnalysis {
  const empty: PhotoDimensionAnalysis = { aspectRatio: null, suggestions: [], hasFrame: false, referenceObject: null };
  if (!raw || typeof raw !== 'object') return empty;
  const o = raw as Record<string, unknown>;
  if (o.artwork_found === false) return empty;

  const hasFrame = o.has_frame === true;
  const normQuad = parseQuad(o.artwork_corners);
  const quad = normQuad ? quadToPixels(normQuad, size) : null;
  const usable = quad && isUsableQuad(quad) ? quad : null;
  const aspectRatio = usable ? rectifiedAspectRatio(usable, size, focalPx).ratio : null;

  const suggestions: DimensionSuggestion[] = [];

  // Known-size object on the wall.
  let referenceObject: ReferenceObjectKind | null = null;
  const ref = o.reference_object as Record<string, unknown> | null | undefined;
  if (ref && typeof ref === 'object' && isReferenceObjectKind(ref.kind)) {
    referenceObject = ref.kind;
    const refQuadNorm = parseQuad(ref.corners);
    const label = REFERENCE_OBJECTS[ref.kind].label;
    if (usable && refQuadNorm) {
      const m = measureWithReference(usable, quadToPixels(refQuadNorm, size), REFERENCE_OBJECTS[ref.kind].inches, size, focalPx);
      if (m) {
        const onWall = ref.flat_on_wall !== false && m.disagreement <= MAX_REFERENCE_DISAGREEMENT;
        suggestions.push({
          source: onWall ? 'reference' : 'ai_estimate',
          height: m.height,
          width: m.width,
          unit: 'in',
          confidence: onWall ? (m.disagreement < 0.05 ? 'high' : 'medium') : 'low',
          cues: [`scaled from the ${label}`],
          warning: onWall
            ? undefined
            : `The ${label} doesn't look flat against the wall, so this is only a rough size. Tape it to the wall beside the work and retake.`,
        });
      }
    }
  }

  // The model's own guess, reshaped to the measured aspect ratio when we have one.
  const est = o.estimate as Record<string, unknown> | null | undefined;
  if (est && typeof est === 'object') {
    let h = positive(est.height);
    let w = positive(est.width);
    const unit: DimensionUnit = est.unit === 'cm' ? 'cm' : 'in';
    if (h && w) {
      let hr = range(est.height_range) ?? [h * 0.75, h * 1.25];
      let wr = range(est.width_range) ?? [w * 0.75, w * 1.25];
      if (aspectRatio) {
        // Keep the guessed area, take the shape from the corners.
        const area = h * w;
        const nh = Math.sqrt(area / aspectRatio);
        const nw = nh * aspectRatio;
        const kh = nh / h;
        const kw = nw / w;
        hr = [hr[0] * kh, hr[1] * kh];
        wr = [wr[0] * kw, wr[1] * kw];
        h = nh;
        w = nw;
      }
      const cues = Array.isArray(est.cues)
        ? est.cues.filter((c): c is string => typeof c === 'string' && c.trim().length > 0).slice(0, 3)
        : [];
      suggestions.push({
        source: 'ai_estimate',
        height: h,
        width: w,
        unit,
        range: { height: hr, width: wr },
        confidence: confidence(est.confidence),
        cues,
      });
    }
  }

  return { aspectRatio, suggestions, hasFrame, referenceObject };
}

/** A suggestion's height × width in another unit (ranges included). */
export function suggestionInUnit(s: DimensionSuggestion, unit: DimensionUnit): DimensionSuggestion {
  if (s.unit === unit) return s;
  const [height, width] = convert([s.height, s.width], s.unit, unit) as [number, number];
  const range = s.range && {
    height: convert(s.range.height, s.unit, unit) as [number, number],
    width: convert(s.range.width, s.unit, unit) as [number, number],
  };
  return { ...s, height, width, unit, range };
}

/**
 * The value to put in the field when someone accepts a suggestion: a standard
 * size when one is close (tighter for measurements than for guesses), otherwise
 * rounded to ¼ in / 0.5 cm. Returned as numbers for the "h × w" text.
 */
export function acceptedValues(s: DimensionSuggestion): { height: number; width: number; standard?: string } {
  const tolerance = s.source === 'ai_estimate' ? 0.08 : s.source === 'reference' ? 0.03 : 0.015;
  const snapped = snapToStandard(s.height, s.width, s.unit, tolerance);
  if (snapped) {
    return {
      height: snapped.height,
      width: snapped.width,
      standard: snapped.label ?? `${formatNumber(snapped.height)} × ${formatNumber(snapped.width)}`,
    };
  }
  return { height: roundMeasurement(s.height, s.unit), width: roundMeasurement(s.width, s.unit) };
}

/**
 * Given one side someone typed and the photo's aspect ratio, the other side.
 * `known` is which side they typed.
 */
export function otherSideFromRatio(value: number, known: 'height' | 'width', aspectRatio: number): number {
  return known === 'height' ? value * aspectRatio : value / aspectRatio;
}

/** Shown wherever dimensions read from a photo appear, until someone measures or confirms them. */
export const PROVENANCE_GUESS_LABEL = 'Provenance guess';

/** True when the stored dimensions came from a photo (scaled or estimated), not a measurement. */
export function isPhotoDerivedDimensions(source: unknown): source is 'reference' | 'ai_estimate' {
  return source === 'reference' || source === 'ai_estimate';
}

/** One-line explanation for the "Provenance guess" label. */
export function photoDimensionsNote(source: unknown): string | null {
  if (source === 'reference') return 'Scaled from a known object in the photo. Not measured.';
  if (source === 'ai_estimate') return 'Estimated from the photo. Not measured.';
  return null;
}
