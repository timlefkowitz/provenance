import type { ExhibitionWithDetails } from '../_actions/get-exhibitions';
import { parseDateOnly } from '~/lib/parse-date-only';
import type { PosterText } from './poster-text';
import { formatPrintPrice } from '~/lib/print-price';
import { formatAllDimensions, formatDimensions } from '~/lib/dimensions';

// ── Helpers ───────────────────────────────────────────────────────────────────

type PrintArtwork = ExhibitionWithDetails['artworks'][number];

function esc(str: string | null | undefined): string {
  return (str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getYear(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = parseDateOnly(iso);
  return isNaN(d.getTime()) ? iso.slice(0, 4) : String(d.getFullYear());
}

function formatRange(start: string, end: string | null): string {
  const opts: Intl.DateTimeFormatOptions = { month: 'long', day: 'numeric', year: 'numeric' };
  const s = parseDateOnly(start);
  if (!end) return s.toLocaleDateString('en-US', opts);
  const e = parseDateOnly(end);
  const startStr =
    s.getFullYear() === e.getFullYear()
      ? s.toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
      : s.toLocaleDateString('en-US', opts);
  return `${startStr} – ${e.toLocaleDateString('en-US', opts)}`;
}

const AUTO_PRINT = `<script>window.onload = function () { setTimeout(function () { window.print(); }, 150); window.onafterprint = function () { window.close(); }; };</script>`;

// ── Wall label options ────────────────────────────────────────────────────────

export type WallLabelOptions = {
  year: boolean;
  medium: boolean;
  dimensions: boolean;
  edition: boolean;
  price: boolean;
  /** Prefix prices with "$"; off prints e.g. "12,000". */
  priceSymbol: boolean;
  creditLine: boolean;
  description: boolean;
  artistBio: boolean;
  qrCode: boolean;
  size: 'standard' | 'large';
  /**
   * compact: each label is only as tall as its text, packed in columns to fit
   * the most on a page. institutional: every label the same height in a grid,
   * text shrunk slightly if a label runs long.
   */
  layout: 'compact' | 'institutional';
  /** Where the QR codes sit on each label. */
  qrPosition: 'top' | 'bottom';
  /** Typeface for the label text (see LABEL_FONTS). */
  font: LabelFontKey;
  /** Scales every line of label text (see LABEL_TEXT_SIZES). */
  textSize: LabelTextSizeKey;
  /** sheet: labels laid out on US Letter. roll: one label per sticker on a label printer. */
  paper: 'sheet' | 'roll';
  /** Sticker size on a label printer (see LABEL_ROLLS). */
  rollSize: LabelRollKey;
  /** Sticker size for rollSize 'custom', in inches. */
  rollWidthIn: number;
  rollHeightIn: number;
  /** Print the sticker turned a quarter turn (tall instead of wide). */
  rollPortrait: boolean;
  /** Per-line size, bold and italic; a line left out uses LABEL_LINES' default. */
  lineStyles: Partial<Record<LabelLineKey, LabelLineStyle>>;
};

/**
 * Each line of a wall label with its normal size (pt, standard and large
 * labels) and weight/slant. lineStyles changes any of them per line.
 */
export const LABEL_LINES = {
  artist: { name: 'Artist', pt: 10, largePt: 12, bold: true, italic: false },
  title: { name: 'Title & year', pt: 9.5, largePt: 11, bold: false, italic: true },
  medium: { name: 'Medium', pt: 9, largePt: 10, bold: false, italic: false },
  dimensions: { name: 'Dimensions', pt: 9, largePt: 10, bold: false, italic: false },
  edition: { name: 'Edition', pt: 9, largePt: 10, bold: false, italic: false },
  price: { name: 'Price', pt: 9, largePt: 10, bold: false, italic: false },
  creditLine: { name: 'Credit line', pt: 8, largePt: 9, bold: false, italic: false },
  description: { name: 'Description', pt: 7.5, largePt: 9, bold: false, italic: false },
  artistBio: { name: 'Artist bio', pt: 7, largePt: 8.5, bold: false, italic: false },
} as const;

export type LabelLineKey = keyof typeof LABEL_LINES;

/** size multiplies the line's normal size (1 = normal), on top of textSize. */
export type LabelLineStyle = { size: number; bold: boolean; italic: boolean };

/** Size steps offered per line. */
export const LABEL_LINE_SIZE_STEPS = [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.25, 1.4, 1.6, 1.8, 2] as const;

/** A printed line's defaults, for resolveLineStyle and the line styles editor. */
export type LineStyleDefault = { bold: boolean; italic: boolean; /** CSS weight when bold (700). */ boldWeight?: number };

/** A line's style: its saved choice, else its default. */
export function resolveLineStyle(def: LineStyleDefault, saved: LabelLineStyle | undefined): LabelLineStyle {
  return { size: 1, bold: def.bold, italic: def.italic, ...saved };
}

/** True when a saved style differs from the line's default. */
export function lineStyleChanged(def: LineStyleDefault, saved: LabelLineStyle | undefined): boolean {
  const s = resolveLineStyle(def, saved);
  return s.size !== 1 || s.bold !== def.bold || s.italic !== def.italic;
}

/** CSS font-weight/font-style for a resolved style. */
export function lineFontCss(def: LineStyleDefault, style: LabelLineStyle): { weight: number; italic: boolean } {
  return { weight: style.bold ? def.boldWeight ?? 700 : 400, italic: style.italic };
}

/** Keeps stored line styles to known lines and sane values. */
function sanitizeLineStyles<K extends string>(keys: Record<K, unknown>, raw: unknown): Partial<Record<K, LabelLineStyle>> {
  const clean: Partial<Record<K, LabelLineStyle>> = {};
  if (!raw || typeof raw !== 'object') return clean;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!(key in keys) || !value || typeof value !== 'object') continue;
    const v = value as Partial<LabelLineStyle>;
    if (typeof v.size !== 'number' || !Number.isFinite(v.size) || typeof v.bold !== 'boolean' || typeof v.italic !== 'boolean') {
      continue;
    }
    clean[key as K] = { size: Math.min(2, Math.max(0.6, v.size)), bold: v.bold, italic: v.italic };
  }
  return clean;
}

const ARTIST_BOLD = { boldWeight: 800 } as const;

/** The artist name keeps its heavier bold. */
function labelLineDefault(key: LabelLineKey): LineStyleDefault {
  return key === 'artist' ? { ...LABEL_LINES[key], ...ARTIST_BOLD } : LABEL_LINES[key];
}

/** A wall label line's style: its saved choice, else the default. */
export function labelLineStyle(options: Pick<WallLabelOptions, 'lineStyles'>, key: LabelLineKey): LabelLineStyle {
  return resolveLineStyle(labelLineDefault(key), options.lineStyles?.[key]);
}

/** CSS font-weight/font-style for a wall label line. */
export function labelLineFontCss(key: LabelLineKey, style: LabelLineStyle): { weight: number; italic: boolean } {
  return lineFontCss(labelLineDefault(key), style);
}

/**
 * Sticker sizes for label printers, as printed (wider than tall; rollPortrait
 * turns them). One wall label per sticker.
 *
 * feedTall: the printer's driver lists this paper narrow side first (the
 * roll's width across the print head, then its length), e.g. a Brother QL's
 * "62 mm × 100 mm" is 62 mm wide. The printed page must have that shape or
 * the driver shrinks, crops or splits it, so a wide label on such paper is
 * printed turned a quarter turn (see stickerPage).
 */
export const LABEL_ROLLS = {
  shipping: { name: '4 × 6 in', hint: 'Shipping labels: Rollo, Zebra, DYMO 4XL, MUNBYN', widthIn: 6, heightIn: 4, feedTall: true },
  dymoLarge: { name: '4 × 2⅓ in', hint: 'DYMO 30256 shipping', widthIn: 4, heightIn: 2.31, feedTall: true },
  brother62: { name: '62 × 100 mm', hint: 'Brother QL, DK-11202 or 62 mm roll', widthIn: 3.94, heightIn: 2.44, feedTall: true },
  fourByThree: { name: '4 × 3 in', hint: 'Zebra, Rollo', widthIn: 4, heightIn: 3, feedTall: false },
  address: { name: '3½ × 1⅛ in', hint: 'DYMO 30252 address: artist and title only fit well', widthIn: 3.5, heightIn: 1.125, feedTall: true },
  custom: { name: 'Custom', hint: 'Your sticker size', widthIn: 0, heightIn: 0, feedTall: false },
} as const;

export type LabelRollKey = keyof typeof LABEL_ROLLS;

/**
 * How much a sticker scales the standard label's type: by area (geometric
 * mean of the two sides), so a long thin sticker keeps readable text and
 * fitWallLabels shrinks whatever then doesn't fit.
 */
export function labelStickerScale(sticker: { widthIn: number; heightIn: number }): number {
  const g = LABEL_GEOMETRY.standard;
  const byArea = Math.sqrt((sticker.widthIn / g.widthIn) * (sticker.heightIn / g.heightIn));
  return Math.min(1.6, Math.max(0.6, byArea));
}

/** Smallest and largest custom sticker sides, in inches. */
export const ROLL_LIMITS_IN = { min: 1, max: 12 } as const;

/** The sticker size to print, in inches, after the custom size and turning. */
export function rollDimensions(options: Pick<WallLabelOptions, 'rollSize' | 'rollWidthIn' | 'rollHeightIn' | 'rollPortrait'>): {
  widthIn: number;
  heightIn: number;
} {
  const preset = LABEL_ROLLS[options.rollSize] ?? LABEL_ROLLS.shipping;
  const clamp = (n: number, fallback: number) =>
    Number.isFinite(n) && n > 0 ? Math.min(ROLL_LIMITS_IN.max, Math.max(ROLL_LIMITS_IN.min, n)) : fallback;
  const w = options.rollSize === 'custom' ? clamp(options.rollWidthIn, 4) : preset.widthIn;
  const h = options.rollSize === 'custom' ? clamp(options.rollHeightIn, 2) : preset.heightIn;
  const wide = { widthIn: Math.max(w, h), heightIn: Math.min(w, h) };
  return options.rollPortrait ? { widthIn: wide.heightIn, heightIn: wide.widthIn } : wide;
}

/**
 * The page sent to the printer for one sticker: the shape the printer's driver
 * expects (see LABEL_ROLLS feedTall), and whether the label is turned a
 * quarter turn to sit on it. A custom size prints exactly as entered.
 */
export function stickerPage(
  options: Pick<WallLabelOptions, 'rollSize' | 'rollWidthIn' | 'rollHeightIn' | 'rollPortrait'>,
): { widthIn: number; heightIn: number; rotated: boolean } {
  const sticker = rollDimensions(options);
  const preset = LABEL_ROLLS[options.rollSize] ?? LABEL_ROLLS.shipping;
  const labelWide = sticker.widthIn > sticker.heightIn;
  const rotated = preset.feedTall && labelWide;
  return rotated
    ? { widthIn: sticker.heightIn, heightIn: sticker.widthIn, rotated }
    : { ...sticker, rotated };
}

/**
 * Typefaces for wall labels. Print windows can't wait for web fonts, so these
 * are fonts already on Macs and iPhones, each falling back to a close match on
 * Windows. `stroke` thickens faces that have no medium weight.
 */
export const LABEL_FONTS = {
  georgia: { name: 'Georgia', stack: "Georgia, 'Times New Roman', serif", stroke: true },
  baskerville: { name: 'Baskerville', stack: "Baskerville, 'Baskerville Old Face', 'Libre Baskerville', Georgia, serif", stroke: false },
  palatino: { name: 'Palatino', stack: "Palatino, 'Palatino Linotype', 'Book Antiqua', Georgia, serif", stroke: false },
  didot: { name: 'Didot', stack: "Didot, 'Bodoni 72', 'Bodoni MT', Georgia, serif", stroke: false },
  helvetica: { name: 'Helvetica', stack: "'Helvetica Neue', Helvetica, Arial, sans-serif", stroke: false },
  arial: { name: 'Arial', stack: "Arial, 'Helvetica Neue', Helvetica, sans-serif", stroke: false },
  avenir: { name: 'Avenir', stack: "'Avenir Next', Avenir, 'Segoe UI', 'Century Gothic', sans-serif", stroke: false },
  futura: { name: 'Futura', stack: "Futura, 'Century Gothic', 'Trebuchet MS', sans-serif", stroke: false },
  gill: { name: 'Gill Sans', stack: "'Gill Sans', 'Gill Sans MT', Calibri, sans-serif", stroke: false },
} as const;

export type LabelFontKey = keyof typeof LABEL_FONTS;

/** Text size steps, as a multiple of the label size's normal text. */
export const LABEL_TEXT_SIZES = {
  small: { name: 'Small', scale: 0.85 },
  medium: { name: 'Medium', scale: 1 },
  large: { name: 'Large', scale: 1.15 },
  xlarge: { name: 'Extra large', scale: 1.3 },
} as const;

export type LabelTextSizeKey = keyof typeof LABEL_TEXT_SIZES;

/** Label sizes on US Letter. Widths are chosen so two labels fill a row. */
export const LABEL_GEOMETRY = {
  standard: { orientation: 'portrait', widthIn: 3.8, heightIn: 2.45, colGapIn: 0.2, rowGapIn: 0.15, cols: 2, rows: 4 },
  large: { orientation: 'landscape', widthIn: 5, heightIn: 3.6, colGapIn: 0.3, rowGapIn: 0.2, cols: 2, rows: 2 },
} as const;

/** Page margin for wall labels (all sides). */
const LABEL_PAGE_MARGIN_IN = 0.35;

export const DEFAULT_LABEL_OPTIONS: WallLabelOptions = {
  year: true,
  medium: true,
  dimensions: true,
  edition: true,
  price: false,
  priceSymbol: true,
  creditLine: true,
  description: false,
  artistBio: false,
  qrCode: true,
  size: 'standard',
  layout: 'institutional',
  qrPosition: 'top',
  font: 'georgia',
  textSize: 'medium',
  paper: 'sheet',
  rollSize: 'shipping',
  rollWidthIn: 4,
  rollHeightIn: 2,
  rollPortrait: false,
  lineStyles: {},
};

/** Keeps a font or text size read from storage to one that exists. */
export function sanitizeLabelStyle<T extends Partial<WallLabelOptions>>(options: T): T {
  const out = { ...options };
  if (typeof out.font !== 'string' || !(out.font in LABEL_FONTS)) delete out.font;
  if (typeof out.textSize !== 'string' || !(out.textSize in LABEL_TEXT_SIZES)) delete out.textSize;
  if (out.paper !== 'sheet' && out.paper !== 'roll') delete out.paper;
  if (typeof out.rollSize !== 'string' || !(out.rollSize in LABEL_ROLLS)) delete out.rollSize;
  if (typeof out.rollWidthIn !== 'number' || !Number.isFinite(out.rollWidthIn)) delete out.rollWidthIn;
  if (typeof out.rollHeightIn !== 'number' || !Number.isFinite(out.rollHeightIn)) delete out.rollHeightIn;
  if (typeof out.rollPortrait !== 'boolean') delete out.rollPortrait;
  if (out.lineStyles !== undefined) out.lineStyles = sanitizeLineStyles(LABEL_LINES, out.lineStyles);
  return out;
}

/** Smallest text scale fitWallLabels uses before letting a label grow taller. */
const MIN_FIT_SCALE = 0.8;
/** A sticker can't grow, so its text may shrink further to stay on it. */
const MIN_STICKER_SCALE = 0.4;

/**
 * Called by openPrintWindow after the HTML is written (the site's CSP keeps
 * inline scripts in the print window from running). On institutional labels,
 * shrinks the text of any label taller than its slot, down to MIN_FIT_SCALE;
 * a label that still doesn't fit keeps its full text and grows its row. A
 * sticker can't grow, so its text shrinks as far as MIN_STICKER_SCALE.
 */
export function fitWallLabels(win: Window): void {
  const doc = win.document;
  if (!doc.body?.hasAttribute('data-fit-labels')) return;
  let done = false;
  const run = () => {
    if (done || win.closed) return;
    done = true;
    // Measure each label at its own height, not its row's.
    doc.body.classList.add('measuring');
    let shrunk = 0;
    let grown = 0;
    let squeezed = 0;
    // Stickers: shrink until the label fits its sticker (it can't grow onto the next one).
    doc.querySelectorAll<HTMLElement>('.sticker .label').forEach((el) => {
      let k = 1;
      while (el.scrollHeight > el.clientHeight + 1 && k - 0.04 >= MIN_STICKER_SCALE - 0.001) {
        k -= 0.04;
        el.style.setProperty('--k', k.toFixed(2));
      }
      if (k < 1) shrunk++;
      if (el.scrollHeight > el.clientHeight + 1) squeezed++;
    });
    doc.querySelectorAll<HTMLElement>('.sheet .label').forEach((el) => {
      const slot = parseFloat(win.getComputedStyle(el).minHeight);
      if (!slot) return;
      let k = 1;
      while (el.offsetHeight > slot + 1 && k - 0.04 >= MIN_FIT_SCALE - 0.001) {
        k -= 0.04;
        el.style.setProperty('--k', k.toFixed(2));
      }
      if (k < 1) shrunk++;
      if (el.offsetHeight > slot + 1) grown++;
    });
    doc.body.classList.remove('measuring');
    console.log('[Print] Wall labels fitted', { shrunk, grown, squeezed });
  };
  const ready = () => {
    const fonts = doc.fonts?.ready ?? Promise.resolve();
    fonts.then(() => setTimeout(run, 50), run);
  };
  if (doc.readyState === 'complete') ready();
  else win.addEventListener('load', ready);
  setTimeout(run, 5000);
}

// ── HTML builders ─────────────────────────────────────────────────────────────

/** The flyer's lines before any edits (see poster-text.ts). */
export function posterDefaults(
  exhibition: ExhibitionWithDetails,
  ownerName: string | null,
  url: string,
): PosterText {
  const count = exhibition.artworks.length;
  return {
    owner: ownerName ?? '',
    title: exhibition.title,
    dates: formatRange(exhibition.start_date, exhibition.end_date ?? null),
    location: exhibition.location ?? '',
    cta: 'Scan for the list of works',
    sub: `${count > 0 ? `${count} ${count === 1 ? 'work' : 'works'} · ` : ''}titles, details and certificates`,
    url,
    brand: 'Provenance',
  };
}

/** Escapes a line and keeps the line breaks typed into it. */
function lines(str: string): string {
  return esc(str).replace(/\n/g, '<br />');
}

export function buildExhibitionQrHtml(text: PosterText, qrSvg: string): string {
  const line = (cls: string, value: string) => (value ? `<div class="${cls}">${lines(value)}</div>` : '');
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Exhibition QR Code — ${esc(text.title.replace(/\n/g, ' ') || 'Exhibition')}</title>
<style>
  @page { size: letter; margin: 0.75in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #0e0b07; background: #fff; }
  .sheet { min-height: 9.4in; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
  .owner { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 9pt; letter-spacing: 0.24em; text-transform: uppercase; color: #777; margin-bottom: 0.15in; }
  .title { font-size: 34pt; font-weight: bold; line-height: 1.05; letter-spacing: -0.01em; max-width: 6.5in; }
  .dates { font-size: 12pt; font-style: italic; color: #555; margin-top: 0.14in; }
  .location { font-size: 10pt; color: #777; margin-top: 0.04in; }
  .qr { width: 4.25in; height: 4.25in; margin: 0.45in auto 0.3in; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .cta { font-size: 14pt; font-weight: bold; }
  .sub { font-size: 10pt; color: #666; margin-top: 0.06in; max-width: 6in; }
  .url { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 7.5pt; color: #999; margin-top: 0.3in; letter-spacing: 0.03em; word-break: break-all; }
  .brand { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 7pt; letter-spacing: 0.2em; text-transform: uppercase; color: #bbb; margin-top: 0.12in; }
  @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head>
<body><div class="sheet">
  ${line('owner', text.owner)}
  ${line('title', text.title)}
  ${line('dates', text.dates)}
  ${line('location', text.location)}
  <div class="qr">${qrSvg}</div>
  ${line('cta', text.cta)}
  ${line('sub', text.sub)}
  ${line('url', text.url)}
  ${line('brand', text.brand)}
</div>${AUTO_PRINT}</body></html>`;
}

/** One wall label's text, from an exhibition work or a collection work. */
export type WallLabelItem = {
  id: string;
  title: string | null;
  artist_name: string | null;
  creation_date: string | null;
  medium: string | null;
  dimensions: string | null;
  edition: string | null;
  /** Raw price text; formatted with formatPrintPrice. */
  price: string | null;
  credit_line: string | null;
  description: string | null;
  /** Second set of dimensions (image/sheet/plate/frame). */
  image_dimensions?: string | null;
  image_dimensions_label?: string | null;
};

export function exhibitionLabelItems(artworks: PrintArtwork[]): WallLabelItem[] {
  return artworks.map((a) => ({
    id: a.id,
    title: a.title,
    artist_name: a.artist_name,
    creation_date: a.creation_date,
    medium: a.medium,
    dimensions: a.dimensions,
    edition: a.edition,
    price: a.listPriceDisplay ?? null,
    credit_line: a.credit_line ?? null,
    description: a.description ?? null,
    image_dimensions: a.image_dimensions ?? null,
    image_dimensions_label: a.image_dimensions_label ?? null,
  }));
}

/** A QR code printed on a label: SVG or <img> markup, and a short caption. */
export type LabelQr = { html: string; caption: string };

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Wall labels on US Letter, two across, or one per sticker on a label printer
 * (options.paper 'roll'). "compact" packs labels that are only
 * as tall as their text into columns; "institutional" prints a uniform grid
 * (8 standard or 4 large per page); fitWallLabels shrinks the text of a label
 * that runs long, and one that still doesn't fit grows taller rather than
 * losing text.
 */
export function buildWallLabelsHtml(
  /** Shown in the print window's title, e.g. the exhibition or gallery name. */
  docTitle: string,
  items: WallLabelItem[],
  options: WallLabelOptions,
  qrSvgs: Map<string, string>,
  /** Artwork id → artist bio text, used when options.artistBio is on. */
  artistBios: Map<string, string> = new Map(),
  /** Extra QR codes for a work (e.g. the artist's own), after the certificate code. */
  extraQrs: (artworkId: string) => LabelQr[] = () => [],
): string {
  const roll = options.paper === 'roll';
  const large = !roll && options.size === 'large';
  const g = LABEL_GEOMETRY[large ? 'large' : 'standard'];
  const institutional = !roll && options.layout !== 'compact';
  // Stickers scale the standard label's type and QR code to their size.
  const sticker = roll ? rollDimensions(options) : null;
  const page = roll ? stickerPage(options) : null;
  const stickerScale = sticker ? labelStickerScale(sticker) : 1;
  const stickerPadIn = sticker ? Math.max(0.06, +(0.14 * stickerScale).toFixed(3)) : 0;
  const qrBase = sticker
    ? Math.min(0.65 * stickerScale, (sticker.heightIn - 2 * stickerPadIn) * 0.8, sticker.widthIn * 0.4)
    : large
      ? 0.8
      : 0.65;
  const font = LABEL_FONTS[options.font] ?? LABEL_FONTS.georgia;
  const textScale = (LABEL_TEXT_SIZES[options.textSize] ?? LABEL_TEXT_SIZES.medium).scale;

  const label = (a: WallLabelItem) => {
    const year = options.year ? getYear(a.creation_date) : '';
    const title = esc(a.title || 'Untitled');
    const titleLine = year ? `${title}, ${year}` : title;
    const meta: Array<[LabelLineKey, string]> = [];
    if (options.medium && a.medium?.trim()) meta.push(['medium', esc(a.medium.trim())]);
    if (options.dimensions && (a.dimensions?.trim() || a.image_dimensions?.trim())) {
      meta.push(['dimensions', esc(formatAllDimensions(a.dimensions, a.image_dimensions, a.image_dimensions_label))]);
    }
    if (options.edition && a.edition?.trim()) meta.push(['edition', `Edition ${esc(a.edition.trim())}`]);
    if (options.price) {
      const price = formatPrintPrice(a.price, options.priceSymbol);
      if (price) meta.push(['price', esc(price)]);
    }
    const credit = options.creditLine ? esc(a.credit_line?.trim()) : '';
    const description = options.description ? esc(a.description?.trim()) : '';
    const bio = options.artistBio ? esc(artistBios.get(a.id)?.trim()) : '';

    const codes: LabelQr[] = [];
    const cert = options.qrCode ? qrSvgs.get(a.id) ?? '' : '';
    if (cert) codes.push({ html: cert, caption: 'Scan for certificate' });
    codes.push(...extraQrs(a.id).filter((c) => c.html));
    // Smaller codes as more share the column; three or more go two across.
    const n = codes.length;
    const size = n <= 1 ? qrBase : n === 2 ? qrBase * 0.8 : qrBase * 0.68;
    const qrCol = n
      ? `<div class="qr-col${n >= 3 ? ' two' : ''}" style="--qs:${size.toFixed(2)}in">${codes
          .map(
            (c) =>
              `<div class="qr-item"><div class="qr">${c.html}</div>${c.caption ? `<div class="qr-caption">${esc(c.caption)}</div>` : ''}</div>`,
          )
          .join('')}</div>`
      : '';

    return `
      <div class="label">
        <div class="body">
          ${a.artist_name ? `<div class="artist">${esc(a.artist_name)}</div>` : ''}
          <div class="title">${titleLine}</div>
          ${meta.map(([key, m]) => `<div class="meta ${key}">${m}</div>`).join('')}
          ${credit ? `<div class="credit">${credit}</div>` : ''}
          ${description ? `<div class="description">${description}</div>` : ''}
          ${bio ? `<div class="bio">${bio.replace(/\n+/g, '<br />')}</div>` : ''}
        </div>
        ${qrCol}
      </div>`;
  };

  const body = sticker
    ? items
        .map((a) => (page?.rotated ? `<div class="page"><div class="sticker">${label(a)}</div></div>` : `<div class="sticker">${label(a)}</div>`))
        .join('')
    : institutional
    ? chunk(items, g.cols * g.rows)
        .map((page) => `<div class="sheet">${page.map(label).join('')}</div>`)
        .join('')
    : `<div class="flow">${items.map(label).join('')}</div>`;

  const pt = (n: number) => `calc(var(--k, 1) * ${+(n * textScale * stickerScale).toFixed(2)}pt)`;
  /** A line's size, weight and slant from its LABEL_LINES default and lineStyles. */
  const lineCss = (key: LabelLineKey) => {
    const d = LABEL_LINES[key];
    const s = labelLineStyle(options, key);
    const f = labelLineFontCss(key, s);
    return `font-size: ${pt((large ? d.largePt : d.pt) * s.size)}; font-weight: ${f.weight}; font-style: ${f.italic ? 'italic' : 'normal'};`;
  };

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Wall Labels — ${esc(docTitle)}</title>
<style>
  @page { ${page ? `size: ${page.widthIn}in ${page.heightIn}in; margin: 0;` : `size: letter ${g.orientation}; margin: ${LABEL_PAGE_MARGIN_IN}in;`} }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: ${font.stack}; background: #fff; color: #111; }
  ${font.stroke ? '/* No medium weight: a hairline stroke thickens the text a touch. */\n  .body { -webkit-text-stroke: 0.018em currentColor; }' : ''}
  .sheet {
    display: grid;
    grid-template-columns: repeat(${g.cols}, ${g.widthIn}in);
    /* A label that still runs long after fitWallLabels shrinks it grows its row: text is never cut. */
    grid-auto-rows: minmax(${g.heightIn}in, auto);
    column-gap: ${g.colGapIn}in; row-gap: ${g.rowGapIn}in;
    break-after: page; page-break-after: always;
  }
  .sheet:last-child { break-after: auto; page-break-after: auto; }
  .sheet .label { min-height: ${g.heightIn}in; }
  .measuring .sheet .label { align-self: start; }
  .flow { width: ${(g.widthIn * g.cols + g.colGapIn * (g.cols - 1)).toFixed(2)}in; column-count: ${g.cols}; column-gap: ${g.colGapIn}in; column-fill: auto; }
  .flow .label { margin-bottom: 0.12in; }
  ${
    sticker
      ? `/* One label per sticker, filling it; the sticker's edge is the border. */
  html, body { margin: 0; }
  .sticker { width: ${sticker.widthIn}in; height: ${sticker.heightIn}in; overflow: hidden; break-after: page; page-break-after: always; }
  .sticker:last-child { break-after: auto; page-break-after: auto; }
  .sticker .label { width: 100%; height: 100%; overflow: hidden; border: 0; padding: ${stickerPadIn}in ${+(stickerPadIn * 1.15).toFixed(3)}in; gap: ${+(0.14 * stickerScale).toFixed(3)}in; }
  ${
    page?.rotated
      ? `/* The printer's paper is narrow side first: each label is turned a quarter turn onto it. */
  .page { position: relative; width: ${page.widthIn}in; height: ${page.heightIn}in; overflow: hidden; break-after: page; page-break-after: always; }
  .page:last-child { break-after: auto; page-break-after: auto; }
  .page .sticker { position: absolute; top: 0; left: 0; transform-origin: 0 0; transform: translateX(${page.widthIn}in) rotate(90deg); break-after: auto; page-break-after: auto; }
  /* On screen the labels read upright. */
  @media screen { .page { width: auto; height: auto; overflow: visible; } .page .sticker { position: static; transform: none; } }`
      : ''
  }
  @media screen { html { background: #8a8a8a; } body { padding: 0.3in; } .sticker { background: #fff; margin: 0 auto 0.3in; box-shadow: 0 2px 10px rgba(0,0,0,0.3); } }`
      : ''
  }
  .label {
    width: ${g.widthIn}in;
    break-inside: avoid; page-break-inside: avoid;
    border: 0.5pt solid #d0cdc8; padding: ${institutional ? '0.16in 0.18in' : '0.12in 0.14in'};
    display: flex; gap: 0.14in; align-items: stretch;
  }
  .body { flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
  .artist { ${lineCss('artist')} line-height: 1.25; margin-bottom: 5px; }
  .title { ${lineCss('title')} line-height: 1.3; }
  .meta { line-height: 1.4; }
  .meta.medium { ${lineCss('medium')} }
  .meta.dimensions { ${lineCss('dimensions')} }
  .meta.edition { ${lineCss('edition')} }
  .meta.price { ${lineCss('price')} }
  .credit { ${lineCss('creditLine')} color: #333; margin-top: 3px; }
  .description { ${lineCss('description')} line-height: 1.45; color: #1a1a1a; margin-top: 6px; }
  .bio { ${lineCss('artistBio')} line-height: 1.45; color: #333; margin-top: 6px; padding-top: 5px; border-top: 0.5pt solid #e5e0da; }
  .qr-col { flex: none; display: grid; grid-template-columns: var(--qs); gap: 0.06in; align-content: ${options.qrPosition === 'bottom' ? 'end' : 'start'}; }
  .qr-col.two { grid-template-columns: var(--qs) var(--qs); }
  .qr-item { width: var(--qs); text-align: center; }
  .qr svg, .qr img { width: 100%; height: auto; display: block; }
  .qr-caption { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: ${sticker ? +Math.max(4.5, Math.min(8, 5.5 * stickerScale)).toFixed(1) : 5.5}pt; font-weight: 600; line-height: 1.2; color: #555; letter-spacing: 0.02em; margin-top: 2px; overflow-wrap: anywhere; }
  @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head>
<body${institutional || sticker ? ' data-fit-labels' : ''}>${body}</body></html>`;
}

export function buildChecklistHtml(
  exhibition: ExhibitionWithDetails,
  ownerName: string | null,
  qrSvg: string,
  priceSymbol: boolean,
): string {
  const dates = formatRange(exhibition.start_date, exhibition.end_date ?? null);
  const rows = exhibition.artworks
    .map((a, i) => {
      const year = getYear(a.creation_date);
      return `<tr><td class="num">${i + 1}</td><td>${esc(a.artist_name)}</td><td class="t">${esc(a.title || 'Untitled')}${year ? `, ${year}` : ''}</td><td>${esc(a.medium)}</td><td>${esc(formatDimensions(a.dimensions))}</td><td class="price">${esc(formatPrintPrice(a.listPriceDisplay, priceSymbol))}</td></tr>`;
    })
    .join('');
  const hasPrices = exhibition.artworks.some((a) => a.listPriceDisplay);

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Checklist — ${esc(exhibition.title)}</title>
<style>
  @page { size: letter; margin: 0.75in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #0e0b07; background: #fff; line-height: 1.5; }
  .header { border-top: 2pt solid #0e0b07; padding-top: 0.22in; margin-bottom: 0.35in; display: flex; justify-content: space-between; gap: 0.3in; align-items: flex-start; }
  .owner { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 7.5pt; letter-spacing: 0.2em; text-transform: uppercase; color: #999; }
  .title { font-size: 22pt; font-weight: bold; line-height: 1.1; margin-top: 0.06in; }
  .dates { font-size: 9.5pt; font-style: italic; color: #666; margin-top: 0.06in; }
  .qr { width: 0.95in; flex: none; text-align: center; }
  .qr svg { width: 100%; height: auto; display: block; }
  .qr div { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 5.5pt; color: #999; margin-top: 2px; }
  table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
  thead tr { border-bottom: 0.75pt solid #0e0b07; }
  th { font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 7pt; font-weight: 400; letter-spacing: 0.12em; text-transform: uppercase; color: #999; text-align: left; padding: 0 0.08in 0.06in 0; }
  td { padding: 0.07in 0.08in 0.07in 0; vertical-align: top; border-bottom: 0.5pt solid #eae5df; }
  td.num { color: #bbb; font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 7.5pt; width: 0.3in; }
  td.t { font-style: italic; }
  .price { text-align: right; white-space: nowrap; }
  @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head>
<body>
  <div class="header">
    <div>
      ${ownerName ? `<div class="owner">${esc(ownerName)}</div>` : ''}
      <div class="title">${esc(exhibition.title)}</div>
      <div class="dates">${esc(dates)}${exhibition.location ? ` · ${esc(exhibition.location)}` : ''}</div>
    </div>
    <div class="qr">${qrSvg}<div>Scan to view online</div></div>
  </div>
  <table>
    <thead><tr><th>#</th><th>Artist</th><th>Title &amp; Year</th><th>Medium</th><th>Dimensions</th>${hasPrices ? '<th class="price">Price</th>' : '<th></th>'}</tr></thead>
    <tbody>${rows}</tbody>
  </table>
${AUTO_PRINT}</body></html>`;
}


/** One cell of the artwork QR sheet. */
export type QrSheetItem = {
  id: string;
  title: string | null;
  artist_name: string | null;
  certificate_number: string | null;
};

/**
 * One QR code per work, linking to its certificate — 4 across on US Letter,
 * with title, artist and certificate number under each.
 */
export function buildArtworkQrSheetHtml(
  /** Exhibition title or gallery name, printed above the grid. */
  heading: string,
  items: QrSheetItem[],
  qrSvgs: Map<string, string>,
): string {
  const cells = items
    .map((a) => {
      const qr = qrSvgs.get(a.id) ?? '';
      return `
      <div class="cell">
        <div class="qr">${qr}</div>
        <div class="title">${esc(a.title || 'Untitled')}</div>
        ${a.artist_name ? `<div class="artist">${esc(a.artist_name)}</div>` : ''}
        ${a.certificate_number ? `<div class="cert">${esc(a.certificate_number)}</div>` : ''}
      </div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Artwork QR Codes — ${esc(heading)}</title>
<style>
  @page { size: letter; margin: 0.45in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Georgia, 'Times New Roman', serif; background: #fff; color: #1a1209; }
  .head { font-size: 9pt; color: #777; margin-bottom: 0.15in; }
  .head strong { color: #1a1209; font-size: 11pt; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 0.06in; }
  .cell { break-inside: avoid; page-break-inside: avoid; border: 0.4pt solid #d4c9b0; padding: 4pt 4pt 5pt; text-align: center; }
  .qr { width: 1.5in; height: 1.5in; margin: 0 auto; }
  .qr svg { width: 100%; height: 100%; display: block; }
  .title { margin-top: 4pt; font-size: 8pt; font-weight: bold; line-height: 1.25; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .artist { margin-top: 2pt; font-size: 7pt; color: #5a4a30; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .cert { margin-top: 2pt; font-size: 5.5pt; color: #9a8060; font-family: 'Courier New', monospace; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head>
<body>
  <div class="head">${heading ? `<strong>${esc(heading)}</strong> · ` : ''}${items.length} ${items.length === 1 ? 'work' : 'works'} · each code opens the work's certificate</div>
  <div class="grid">${cells}</div>
${AUTO_PRINT}</body></html>`;
}

// ── Wall label (one label for a whole wall) ───────────────────────────────────

export type WallGroupLabelOptions = {
  year: boolean;
  medium: boolean;
  dimensions: boolean;
  price: boolean;
  priceSymbol: boolean;
  /** The exhibition's QR code under the list. */
  qrCode: boolean;
  /** How the works are read, printed above the list, e.g. "Left to right". */
  direction: string;
  /** Optional name for the wall, e.g. "North wall". */
  wallName: string;
  /** Per-line size, bold and italic; a line left out uses GROUP_LABEL_LINES' default. */
  lineStyles: Partial<Record<GroupLabelLineKey, LabelLineStyle>>;
};

/** Each line of a wall group label with its normal size (pt) and weight/slant. */
export const GROUP_LABEL_LINES = {
  kicker: { name: 'Exhibition name', pt: 7, bold: false, italic: false },
  heading: { name: 'Heading', pt: 15, bold: true, italic: false },
  direction: { name: 'Reading order', pt: 9, bold: false, italic: true },
  artist: { name: 'Artist', pt: 10, bold: true, italic: false },
  title: { name: 'Title', pt: 9.5, bold: false, italic: true },
  medium: { name: 'Medium', pt: 8.5, bold: false, italic: false },
  dimensions: { name: 'Dimensions', pt: 8.5, bold: false, italic: false },
  price: { name: 'Price', pt: 8.5, bold: false, italic: false },
  qrCaption: { name: 'QR caption', pt: 7, bold: false, italic: false },
} as const;

export type GroupLabelLineKey = keyof typeof GROUP_LABEL_LINES;

/** A group label line's style: its saved choice, else the default. */
export function groupLabelLineStyle(options: Pick<WallGroupLabelOptions, 'lineStyles'>, key: GroupLabelLineKey): LabelLineStyle {
  return resolveLineStyle(GROUP_LABEL_LINES[key], options.lineStyles?.[key]);
}

/** Keeps group label line styles read from storage to known lines and sane values. */
export function sanitizeGroupLabelLineStyles(raw: unknown): Partial<Record<GroupLabelLineKey, LabelLineStyle>> {
  return sanitizeLineStyles(GROUP_LABEL_LINES, raw);
}

export const DEFAULT_WALL_GROUP_LABEL_OPTIONS: WallGroupLabelOptions = {
  year: true,
  medium: true,
  dimensions: true,
  price: false,
  priceSymbol: true,
  qrCode: false,
  direction: 'Left to right',
  wallName: '',
  lineStyles: {},
};

/**
 * One label for a whole wall, as museums hang beside a group of works: a numbered list in
 * hanging order ("Left to right"), each with artist, title and year, medium, dimensions and
 * optionally price. Long walls (more than 7 works) set in two columns.
 */
export function buildWallGroupLabelHtml(
  exhibitionTitle: string,
  items: WallLabelItem[],
  options: WallGroupLabelOptions,
  qrSvg: string,
): string {
  const twoCols = items.length > 7;
  const entry = (a: WallLabelItem, i: number) => {
    const year = options.year ? getYear(a.creation_date) : '';
    const title = esc(a.title || 'Untitled');
    const meta: Array<[GroupLabelLineKey, string]> = [];
    if (options.medium && a.medium?.trim()) meta.push(['medium', esc(a.medium.trim())]);
    if (options.dimensions && (a.dimensions?.trim() || a.image_dimensions?.trim())) {
      meta.push(['dimensions', esc(formatAllDimensions(a.dimensions, a.image_dimensions, a.image_dimensions_label))]);
    }
    if (options.price) {
      const price = formatPrintPrice(a.price, options.priceSymbol);
      if (price) meta.push(['price', esc(price)]);
    }
    return `
      <li>
        <span class="num">${i + 1}</span>
        <div>
          ${a.artist_name ? `<div class="artist">${esc(a.artist_name)}</div>` : ''}
          <div class="title">${year ? `${title}, <span class="year">${year}</span>` : title}</div>
          ${meta.map(([key, m]) => `<div class="meta ${key}">${m}</div>`).join('')}
        </div>
      </li>`;
  };
  const heading = options.wallName.trim();
  const lineCss = (key: GroupLabelLineKey) => {
    const d = GROUP_LABEL_LINES[key];
    const s = groupLabelLineStyle(options, key);
    const f = lineFontCss(d, s);
    return `font-size: ${+(d.pt * s.size).toFixed(2)}pt; font-weight: ${f.weight}; font-style: ${f.italic ? 'italic' : 'normal'};`;
  };
  const qr = options.qrCode && qrSvg ? `<div class="qr"><div class="code">${qrSvg}</div><div class="cap">Scan for the list of works</div></div>` : '';

  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" />
<title>Wall Label — ${esc(heading || exhibitionTitle)}</title>
<style>
  @page { size: letter portrait; margin: 0.6in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Georgia, 'Times New Roman', serif; color: #111; background: #fff; }
  .label { width: ${twoCols ? '7.3in' : '4.6in'}; border: 0.5pt solid #d0cdc8; padding: 0.32in 0.36in 0.34in; }
  .kicker { font-family: 'Helvetica Neue', Arial, sans-serif; ${lineCss('kicker')} letter-spacing: 0.2em; text-transform: uppercase; color: #888; }
  .heading { ${lineCss('heading')} line-height: 1.15; margin-top: 0.05in; }
  .direction { ${lineCss('direction')} color: #555; margin-top: 0.1in; padding-bottom: 0.12in; border-bottom: 0.5pt solid #e0dbd4; }
  ol { list-style: none; margin-top: 0.16in; ${twoCols ? 'column-count: 2; column-gap: 0.4in;' : ''} }
  li { display: flex; gap: 0.12in; break-inside: avoid; page-break-inside: avoid; margin-bottom: 0.15in; }
  .num { flex: none; width: 0.2in; font-family: 'Helvetica Neue', Arial, sans-serif; font-size: 8pt; color: #999; padding-top: 1.5pt; }
  .artist { ${lineCss('artist')} line-height: 1.3; }
  .title { ${lineCss('title')} line-height: 1.35; }
  .title .year { font-style: normal; }
  .meta { line-height: 1.4; color: #333; }
  .meta.medium { ${lineCss('medium')} }
  .meta.dimensions { ${lineCss('dimensions')} }
  .meta.price { ${lineCss('price')} }
  .qr { display: flex; align-items: center; gap: 0.12in; margin-top: 0.06in; padding-top: 0.14in; border-top: 0.5pt solid #e0dbd4; }
  .qr .code { width: 0.8in; flex: none; }
  .qr svg { width: 100%; height: auto; display: block; }
  .qr .cap { font-family: 'Helvetica Neue', Arial, sans-serif; ${lineCss('qrCaption')} color: #888; letter-spacing: 0.04em; }
  @media print { * { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }
</style></head>
<body>
  <div class="label">
    ${heading ? `<div class="kicker">${esc(exhibitionTitle)}</div><div class="heading">${esc(heading)}</div>` : `<div class="heading">${esc(exhibitionTitle)}</div>`}
    ${options.direction.trim() ? `<div class="direction">${esc(options.direction.trim())}</div>` : ''}
    <ol>${items.map(entry).join('')}</ol>
    ${qr}
  </div>
${AUTO_PRINT}</body></html>`;
}
