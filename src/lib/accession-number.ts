/**
 * Institutional accession numbers, following the syntax Ruby City suggested:
 *
 *   YEAR . ARTIST . PIECE [ . SERIES ]      e.g. 2017.01.12  or  2017.01.12.3
 *
 * - YEAR:   four-digit accession year
 * - ARTIST: the institution's number for the artist, zero-padded to two digits
 * - PIECE:  the piece number for that artist in that year
 * - SERIES: optional number within a series
 *
 * Other formats are allowed (older accession numbers predate this scheme); they
 * are flagged as nonstandard rather than rejected.
 */

export type AccessionParts = {
  year: number;
  artist: number;
  piece: number;
  series: number | null;
};

const ACCESSION_RE = /^(\d{4})\.(\d{2,})\.(\d+)(?:\.(\d+))?$/;

export function normalizeAccessionNumber(input: string | null | undefined): string | null {
  const s = (input ?? '').trim().replace(/\s+/g, ' ');
  return s.length > 0 ? s : null;
}

export function parseAccessionNumber(input: string | null | undefined): AccessionParts | null {
  const s = normalizeAccessionNumber(input);
  if (!s) return null;
  const m = ACCESSION_RE.exec(s);
  if (!m) return null;
  return {
    year: Number(m[1]),
    artist: Number(m[2]),
    piece: Number(m[3]),
    series: m[4] != null ? Number(m[4]) : null,
  };
}

export function formatAccessionNumber(parts: AccessionParts): string {
  const base = `${parts.year}.${String(parts.artist).padStart(2, '0')}.${String(parts.piece).padStart(2, '0')}`;
  return parts.series != null ? `${base}.${parts.series}` : base;
}

export type AccessionValidation = 'empty' | 'ok' | 'nonstandard' | 'duplicate';

/**
 * Checks a number against the standard syntax and the institution's existing
 * numbers (case-insensitive). Nonstandard is a warning, duplicate is an error.
 */
export function validateAccessionNumber(
  input: string | null | undefined,
  existing: readonly string[] = [],
): AccessionValidation {
  const s = normalizeAccessionNumber(input);
  if (!s) return 'empty';
  const lower = s.toLowerCase();
  if (existing.some((e) => e.trim().toLowerCase() === lower)) return 'duplicate';
  return parseAccessionNumber(s) ? 'ok' : 'nonstandard';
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
 */
export function suggestAccessionNumber(opts: {
  year: number;
  artistKey: string | null;
  history: readonly AccessionHistoryRow[];
  series?: number | null;
  /** Numbers already taken in this batch but not yet saved. */
  reserved?: readonly string[];
}): string {
  const parsed = opts.history
    .map((r) => ({ key: r.artistKey, parts: parseAccessionNumber(r.accessionNumber) }))
    .filter((r): r is { key: string | null; parts: AccessionParts } => r.parts !== null);
  const reservedParts = (opts.reserved ?? [])
    .map((n) => parseAccessionNumber(n))
    .filter((p): p is AccessionParts => p !== null);

  const forArtist = opts.artistKey ? parsed.filter((r) => r.key === opts.artistKey) : [];
  let artist: number;
  if (forArtist.length > 0) {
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

  return formatAccessionNumber({ year: opts.year, artist, piece, series: opts.series ?? null });
}
