import {
  DEFAULT_ACCESSION_FORMAT,
  normalizeAccessionNumber,
  type AccessionFormat,
} from './accession-number';

/**
 * An institution's or gallery's numbering choices, stored on
 * user_profiles.accession_settings and asked for during institution setup.
 */
export type AccessionSettings = AccessionFormat & {
  /** 'year_artist_piece' suggests numbers; 'none' leaves the field free text. */
  scheme: 'year_artist_piece' | 'none';
  /** Which year leads the number: the year it was accessioned or the year it was made. */
  yearSource: 'accession' | 'creation';
  /** Pre-filled on new works, e.g. "Museum purchase". */
  defaultCreditLine: string;
  /** Pre-filled on new works, e.g. "work on paper". */
  defaultClassification: string;
  /** Last number used before Provenance, so suggestions continue after it. */
  continueAfter: string;
};

export const DEFAULT_ACCESSION_SETTINGS: AccessionSettings = {
  ...DEFAULT_ACCESSION_FORMAT,
  scheme: 'year_artist_piece',
  yearSource: 'accession',
  defaultCreditLine: '',
  defaultClassification: '',
  continueAfter: '',
};

const MAX_TEXT = 200;

function clampDigits(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isInteger(n) && n >= 1 && n <= 4 ? n : fallback;
}

function text(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, MAX_TEXT) : '';
}

/** Reads stored (or submitted) settings, falling back to the defaults field by field. */
export function readAccessionSettings(raw: unknown): AccessionSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_ACCESSION_SETTINGS;
  return {
    scheme: r.scheme === 'none' ? 'none' : 'year_artist_piece',
    separator: r.separator === '-' ? '-' : '.',
    artistDigits: clampDigits(r.artistDigits, d.artistDigits),
    pieceDigits: clampDigits(r.pieceDigits, d.pieceDigits),
    yearSource: r.yearSource === 'creation' ? 'creation' : 'accession',
    defaultCreditLine: text(r.defaultCreditLine),
    defaultClassification: text(r.defaultClassification),
    continueAfter: normalizeAccessionNumber(text(r.continueAfter)) ?? '',
  };
}

export function accessionFormatOf(s: AccessionSettings): AccessionFormat {
  return { separator: s.separator, artistDigits: s.artistDigits, pieceDigits: s.pieceDigits };
}

/** The year a suggestion leads with. */
export function accessionYear(s: AccessionSettings, creationYear: number | null | undefined, now = new Date()): number {
  if (s.yearSource === 'creation' && creationYear && creationYear > 999) return creationYear;
  return now.getFullYear();
}
