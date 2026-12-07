/**
 * Acquisition details stored on the work (artworks.acquisition_*): the public
 * catalogue facts of how a work joined a collection. Prices, legal status and
 * fund sources stay private in Operations (public.acquisitions).
 */

export const ACQUISITION_METHODS = [
  'purchase',
  'gift',
  'bequest',
  'exchange',
  'transfer',
  'commission',
  'other',
] as const;

export type AcquisitionMethod = (typeof ACQUISITION_METHODS)[number];

const LABELS: Record<AcquisitionMethod, string> = {
  purchase: 'Purchase',
  gift: 'Gift',
  bequest: 'Bequest',
  exchange: 'Exchange',
  transfer: 'Transfer',
  commission: 'Commission',
  other: 'Other',
};

export function isAcquisitionMethod(v: unknown): v is AcquisitionMethod {
  return typeof v === 'string' && (ACQUISITION_METHODS as readonly string[]).includes(v);
}

/** Normalizes a submitted method; anything unknown becomes null. */
export function readAcquisitionMethod(v: unknown): AcquisitionMethod | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return isAcquisitionMethod(s) ? s : null;
}

export function acquisitionMethodLabel(method: string | null | undefined): string {
  return isAcquisitionMethod(method) ? LABELS[method] : '';
}

/**
 * A credit line that follows from how the work was acquired, e.g. "Gift of
 * Jane Doe". Null when nothing sensible follows (a purchase is credited with
 * the institution's own wording, such as its default credit line).
 */
export function suggestCreditLine(
  method: string | null | undefined,
  source: string | null | undefined,
): string | null {
  const from = source?.trim();
  if (!from) return null;
  switch (method) {
    case 'gift':
      return `Gift of ${from}`;
    case 'bequest':
      return `Bequest of ${from}`;
    case 'transfer':
      return `Transfer from ${from}`;
    case 'exchange':
      return `Exchange with ${from}`;
    default:
      return null;
  }
}

/**
 * One line for the public record: "Gift, March 4, 2017 · Jane Doe".
 * The source only appears when it is marked public.
 */
export function formatAcquisition(opts: {
  method?: string | null;
  date?: string | null;
  source?: string | null;
  sourceIsPublic?: boolean | null;
}): string {
  const parts: string[] = [];
  const label = acquisitionMethodLabel(opts.method);
  const date = opts.date ? formatAcquisitionDate(opts.date) : '';
  const head = [label, date].filter(Boolean).join(', ');
  if (head) parts.push(head);
  const source = opts.sourceIsPublic ? opts.source?.trim() : '';
  if (source) parts.push(source);
  return parts.join(' · ');
}

/** "2017-03-04" → "March 4, 2017", read as a calendar date (no time zone shift). */
export function formatAcquisitionDate(date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  if (!m) return date;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
}
