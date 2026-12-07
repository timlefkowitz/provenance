/**
 * Institutional accession numbers. The default follows the syntax Ruby City
 * suggested:
 *
 *   YEAR . ARTIST . PIECE [ . SERIES ] [ PARTS ]
 *   2017.01.12      2017.01.12.3      2017.01.12a-c
 *
 * - YEAR:   four-digit year (accession year, or the year the work was made)
 * - ARTIST: the institution's number for the artist, zero-padded
 * - PIECE:  the piece number for that artist in that year, zero-padded
 * - SERIES: optional number within a series
 * - PARTS:  optional letters for a multi-part object: a, a-c, a–c or a,b,d
 *
 * Each institution can change the separator and padding (AccessionFormat).
 * Other formats are allowed (older accession numbers predate this scheme);
 * they are flagged as nonstandard rather than rejected.
 */

export type AccessionSeparator = '.' | '-';

export type AccessionFormat = {
  separator: AccessionSeparator;
  /** Zero-pad the artist number to this many digits (1–4). */
  artistDigits: number;
  /** Zero-pad the piece number to this many digits (1–4). */
  pieceDigits: number;
};

export const DEFAULT_ACCESSION_FORMAT: AccessionFormat = {
  separator: '.',
  artistDigits: 2,
  pieceDigits: 2,
};

export type AccessionParts = {
  year: number;
  artist: number;
  piece: number;
  series: number | null;
  /** Part letters of a multi-part object, normalized: "a", "a-c", "a,b,d". */
  parts?: string | null;
};

const PARTS_RE = '([a-z](?:\\s*[-–]\\s*[a-z]|(?:\\s*,\\s*[a-z])+)?)';

function formatRegex(format: AccessionFormat): RegExp {
  const sep = format.separator === '-' ? '-' : '\\.';
  return new RegExp(
    `^(\\d{4})${sep}(\\d{1,})${sep}(\\d+)(?:${sep}(\\d+))?${PARTS_RE}?$`,
    'i',
  );
}

function normalizeParts(raw: string | undefined): string | null {
  if (!raw) return null;
  return raw.toLowerCase().replace(/\s+/g, '').replace(/–/g, '-');
}

export function normalizeAccessionNumber(input: string | null | undefined): string | null {
  const s = (input ?? '').trim().replace(/\s+/g, ' ');
  return s.length > 0 ? s : null;
}

export function parseAccessionNumber(
  input: string | null | undefined,
  format: AccessionFormat = DEFAULT_ACCESSION_FORMAT,
): AccessionParts | null {
  const s = normalizeAccessionNumber(input);
  if (!s) return null;
  const m = formatRegex(format).exec(s);
  if (!m) return null;
  // The artist number must be at least as wide as the institution pads it.
  if (m[2]!.length < format.artistDigits) return null;
  return {
    year: Number(m[1]),
    artist: Number(m[2]),
    piece: Number(m[3]),
    series: m[4] != null ? Number(m[4]) : null,
    parts: normalizeParts(m[5]),
  };
}

export function formatAccessionNumber(
  parts: AccessionParts,
  format: AccessionFormat = DEFAULT_ACCESSION_FORMAT,
): string {
  const sep = format.separator;
  const base = [
    String(parts.year),
    String(parts.artist).padStart(format.artistDigits, '0'),
    String(parts.piece).padStart(format.pieceDigits, '0'),
  ].join(sep);
  const withSeries = parts.series != null ? `${base}${sep}${parts.series}` : base;
  return parts.parts ? `${withSeries}${parts.parts}` : withSeries;
}

/** A short example of the format, for hints and placeholders. */
export function accessionExample(
  format: AccessionFormat = DEFAULT_ACCESSION_FORMAT,
  year = new Date().getFullYear(),
): string {
  return formatAccessionNumber({ year, artist: 1, piece: 12, series: null }, format);
}

export type AccessionValidation = 'empty' | 'ok' | 'nonstandard' | 'duplicate';

/**
 * Checks a number against the institution's format and its existing numbers
 * (case-insensitive). Nonstandard is a warning, duplicate is an error.
 */
export function validateAccessionNumber(
  input: string | null | undefined,
  existing: readonly string[] = [],
  format: AccessionFormat = DEFAULT_ACCESSION_FORMAT,
): AccessionValidation {
  const s = normalizeAccessionNumber(input);
  if (!s) return 'empty';
  const lower = s.toLowerCase();
  if (existing.some((e) => e.trim().toLowerCase() === lower)) return 'duplicate';
  return parseAccessionNumber(s, format) ? 'ok' : 'nonstandard';
}

/** An existing accession number plus the artist it belongs to, for suggestions. */
export type AccessionHistoryRow = {
  accessionNumber: string | null;
  artistKey: string | null;
};

/** Stable key for matching an artist across rows: profile id if known, else the lowercased name. */
export function accessionArtistKey(
  artistProfileId: string | null | undefined,
  artistName: string | null | undefined,
): string | null {
  if (artistProfileId) return `id:${artistProfileId}`;
  const n = (artistName ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  return n ? `name:${n}` : null;
}

/**
 * Suggests the next accession number for an artist at an institution.
 * Reuses the artist number already used for this artist; otherwise takes the
 * next unused one. The piece number follows the highest for that year+artist.
 * With `series`, appends that series number to the new piece.
 * `continueAfter` (an institution's last number from before Provenance) counts
 * as already used, so new artists and pieces start after it.
 */
export function suggestAccessionNumber(opts: {
  year: number;
  artistKey: string | null;
  history: readonly AccessionHistoryRow[];
  series?: number | null;
  /** Numbers already taken in this batch but not yet saved. */
  reserved?: readonly string[];
  continueAfter?: string | null;
  format?: AccessionFormat;
  /** Use this artist number instead of looking one up (the person typed it). */
  artistNumber?: number | null;
}): string {
  const format = opts.format ?? DEFAULT_ACCESSION_FORMAT;
  const rows: AccessionHistoryRow[] = [...opts.history];
  if (opts.continueAfter) rows.push({ accessionNumber: opts.continueAfter, artistKey: null });

  const parsed = rows
    .map((r) => ({ key: r.artistKey, parts: parseAccessionNumber(r.accessionNumber, format) }))
    .filter((r): r is { key: string | null; parts: AccessionParts } => r.parts !== null);
  const reservedParts = (opts.reserved ?? [])
    .map((n) => parseAccessionNumber(n, format))
    .filter((p): p is AccessionParts => p !== null);

  const forArtist = opts.artistKey ? parsed.filter((r) => r.key === opts.artistKey) : [];
  let artist: number;
  if (opts.artistNumber != null && opts.artistNumber > 0) {
    artist = opts.artistNumber;
  } else if (forArtist.length > 0) {
    // The most common artist number used for this artist (ties: the lowest).
    const counts = new Map<number, number>();
    for (const r of forArtist) counts.set(r.parts.artist, (counts.get(r.parts.artist) ?? 0) + 1);
    artist = [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]![0];
  } else {
    const maxArtist = Math.max(0, ...parsed.map((r) => r.parts.artist));
    artist = maxArtist + 1;
  }

  const samePieces = [...parsed.map((r) => r.parts), ...reservedParts]
    .filter((p) => p.year === opts.year && p.artist === artist)
    .map((p) => p.piece);
  const piece = Math.max(0, ...samePieces) + 1;

  return formatAccessionNumber({ year: opts.year, artist, piece, series: opts.series ?? null }, format);
}

/** The pieces of an accession number as typed into separate fields. */
export type AccessionFieldValues = {
  year: string;
  artist: string;
  piece: string;
  series: string;
};

/**
 * Builds the accession number from its fields, or '' while the year, artist
 * number or piece is still missing or not a number. Series is optional.
 */
export function composeAccessionNumber(
  v: AccessionFieldValues,
  format: AccessionFormat = DEFAULT_ACCESSION_FORMAT,
): string {
  const year = v.year.trim();
  const artist = v.artist.trim();
  const piece = v.piece.trim();
  const series = v.series.trim();
  if (!/^\d{4}$/.test(year) || !/^\d+$/.test(artist) || !/^\d+$/.test(piece)) return '';
  if (series && !/^\d+$/.test(series)) return '';
  if (Number(artist) < 1 || Number(piece) < 1) return '';
  return formatAccessionNumber(
    { year: Number(year), artist: Number(artist), piece: Number(piece), series: series ? Number(series) : null },
    format,
  );
}

/** The fields of a stored number, or null when it doesn't follow the format (keep it as typed). */
export function accessionFieldValues(
  input: string | null | undefined,
  format: AccessionFormat = DEFAULT_ACCESSION_FORMAT,
): AccessionFieldValues | null {
  const p = parseAccessionNumber(input, format);
  if (!p || p.parts) return null;
  return {
    year: String(p.year),
    artist: String(p.artist),
    piece: String(p.piece),
    series: p.series != null ? String(p.series) : '',
  };
}
