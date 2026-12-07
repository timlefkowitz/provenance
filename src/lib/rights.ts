/**
 * Rights & reproduction on a work (artworks.copyright_holder, copyright_year,
 * rights_status, ai_training_opt_out). Every default protects the artist:
 * no holder means the artist, no status means all rights reserved.
 */

export const RIGHTS_STATUSES = [
  'in_copyright',
  'cc_by',
  'cc_by_nc',
  'cc_by_nc_nd',
  'public_domain',
  'not_evaluated',
] as const;

export type RightsStatus = (typeof RIGHTS_STATUSES)[number];

export const DEFAULT_RIGHTS_STATUS: RightsStatus = 'in_copyright';

const LABELS: Record<RightsStatus, string> = {
  in_copyright: 'All rights reserved',
  cc_by: 'Creative Commons Attribution (CC BY 4.0)',
  cc_by_nc: 'Creative Commons Attribution-NonCommercial (CC BY-NC 4.0)',
  cc_by_nc_nd: 'Creative Commons Attribution-NonCommercial-NoDerivatives (CC BY-NC-ND 4.0)',
  public_domain: 'Public domain',
  not_evaluated: 'Copyright not evaluated',
};

const DESCRIPTIONS: Record<RightsStatus, string> = {
  in_copyright: 'No one may reproduce this work without written permission from the copyright holder.',
  cc_by: 'Anyone may share and adapt images of this work, including commercially, with credit.',
  cc_by_nc: 'Anyone may share and adapt images of this work for non-commercial use, with credit.',
  cc_by_nc_nd: 'Anyone may share unaltered images of this work for non-commercial use, with credit.',
  public_domain: 'The work is free of known copyright restrictions.',
  not_evaluated: 'The copyright status has not been researched. Ask before reproducing.',
};

const LICENSE_URLS: Partial<Record<RightsStatus, string>> = {
  cc_by: 'https://creativecommons.org/licenses/by/4.0/',
  cc_by_nc: 'https://creativecommons.org/licenses/by-nc/4.0/',
  cc_by_nc_nd: 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
  public_domain: 'https://creativecommons.org/publicdomain/mark/1.0/',
};

/**
 * The clause that goes on every certificate, bill of sale and invoice. Buyers
 * most often assume that owning a work lets them reproduce it; this says it doesn't.
 */
export const OWNERSHIP_NOT_COPYRIGHT_CLAUSE =
  'Ownership of the physical work does not transfer its copyright. Copyright and all reproduction rights remain with the copyright holder unless assigned or licensed in a signed writing.';

export function isRightsStatus(v: unknown): v is RightsStatus {
  return typeof v === 'string' && (RIGHTS_STATUSES as readonly string[]).includes(v);
}

/** Normalizes a submitted status; anything unknown becomes null (= the default). */
export function readRightsStatus(v: unknown): RightsStatus | null {
  const s = typeof v === 'string' ? v.trim().toLowerCase() : '';
  return isRightsStatus(s) ? s : null;
}

export function effectiveRightsStatus(v: string | null | undefined): RightsStatus {
  return isRightsStatus(v) ? v : DEFAULT_RIGHTS_STATUS;
}

export function rightsStatusLabel(v: string | null | undefined): string {
  return LABELS[effectiveRightsStatus(v)];
}

export function rightsStatusDescription(v: string | null | undefined): string {
  return DESCRIPTIONS[effectiveRightsStatus(v)];
}

export function rightsLicenseUrl(v: string | null | undefined): string | null {
  return LICENSE_URLS[effectiveRightsStatus(v)] ?? null;
}

/** Whether visitors can ask the holder for permission (everything but public domain). */
export function acceptsReproductionRequests(v: string | null | undefined): boolean {
  return effectiveRightsStatus(v) !== 'public_domain';
}

/** Normalizes a submitted year: a 4-digit year or null. */
export function readCopyrightYear(v: unknown): number | null {
  const n = typeof v === 'number' ? v : Number(String(v ?? '').trim());
  return Number.isInteger(n) && n >= 1000 && n <= 2999 ? n : null;
}

/** The first 4-digit year in a creation date ("2019-05-01", "c. 1968", "2019–2021"). */
export function yearFromCreationDate(date: string | null | undefined): number | null {
  const m = /\b(\d{4})\b/.exec(date ?? '');
  return m ? readCopyrightYear(m[1]) : null;
}

/**
 * The copyright notice for a work: "© 2019 Jane Doe". The holder falls back to
 * the artist and the year to the creation year. Empty for public-domain works
 * and when no holder is known.
 */
export function copyrightNotice(opts: {
  holder?: string | null;
  year?: number | null;
  artistName?: string | null;
  creationDate?: string | null;
  rightsStatus?: string | null;
}): string {
  if (effectiveRightsStatus(opts.rightsStatus) === 'public_domain') return '';
  const holder = opts.holder?.trim() || opts.artistName?.trim();
  if (!holder) return '';
  const year = readCopyrightYear(opts.year) ?? yearFromCreationDate(opts.creationDate);
  return ['©', year, holder].filter(Boolean).join(' ');
}

/**
 * Value for an extra <meta name="robots"> asking crawlers not to train AI on
 * the page or its images. Undefined when the work allows it.
 */
export function aiTrainingRobots(optOut: boolean | null | undefined): string | undefined {
  return optOut === false ? undefined : 'noai, noimageai';
}

/** What a requester wants to reproduce a work for. */
export const REPRODUCTION_USES = [
  'book',
  'editorial',
  'exhibition',
  'merchandise',
  'digital',
  'advertising',
  'other',
] as const;

export type ReproductionUse = (typeof REPRODUCTION_USES)[number];

const USE_LABELS: Record<ReproductionUse, string> = {
  book: 'Book or catalogue',
  editorial: 'Editorial or press',
  exhibition: 'Exhibition or museum material',
  merchandise: 'Prints or merchandise',
  digital: 'Website or social media',
  advertising: 'Advertising',
  other: 'Other',
};

export function reproductionUseLabel(v: string | null | undefined): string {
  return (REPRODUCTION_USES as readonly string[]).includes(v ?? '') ? USE_LABELS[v as ReproductionUse] : '';
}

/**
 * A reproduction request as the inquiry message the holder reads: the terms a
 * license needs (use, who, how many, when), then the requester's own note.
 */
export function formatReproductionRequest(opts: {
  use?: string | null;
  organization?: string | null;
  quantity?: string | null;
  timeframe?: string | null;
  message?: string | null;
}): string {
  const clip = (v: string | null | undefined) => v?.trim().slice(0, 500) ?? '';
  const lines = [
    ['Intended use', reproductionUseLabel(opts.use)],
    ['Organization', clip(opts.organization)],
    ['Print run or audience', clip(opts.quantity)],
    ['When', clip(opts.timeframe)],
  ]
    .filter(([, v]) => v)
    .map(([k, v]) => `${k}: ${v}`);
  const note = opts.message?.trim().slice(0, 4000);
  return [lines.join('\n'), note].filter(Boolean).join('\n\n');
}
