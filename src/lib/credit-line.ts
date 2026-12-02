/**
 * Credit line for labels and catalogues: the museum credit line when set,
 * otherwise the owner (only when shown publicly, if that flag is known),
 * followed by the accession number.
 */
export function formatCreditLine(opts: {
  creditLine?: string | null;
  ownedBy?: string | null;
  ownedByIsPublic?: boolean | null;
  accessionNumber?: string | null;
}): string | null {
  const credit =
    opts.creditLine?.trim() ||
    (opts.ownedByIsPublic === false ? '' : opts.ownedBy?.trim() || '');
  const accession = opts.accessionNumber?.trim() || '';
  if (credit && accession) return `${credit}, ${accession}`;
  return credit || accession || null;
}
