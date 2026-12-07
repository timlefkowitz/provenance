/**
 * The price a work was given when it went into a show, for prefilling its
 * Value in Collection Management when the work has no value of its own.
 * Checklist/upload prices sit on the work as `metadata.exhibition_list_price`
 * (as written, e.g. "$4,500"); prices set in a show's sales panel sit on the
 * work's link into the show as `sale_price_cents`. Pure — no database.
 */
export function exhibitionPriceFallback(input: {
  metadata?: unknown;
  salePriceCents?: Array<number | null | undefined>;
}): string | null {
  const meta = (input.metadata ?? {}) as Record<string, unknown>;
  const list = meta.exhibition_list_price;
  if (typeof list === 'string' && list.trim()) return list.trim();
  if (typeof list === 'number' && Number.isFinite(list) && list > 0) return formatUsd(list);

  const cents = (input.salePriceCents ?? []).find((c) => typeof c === 'number' && c > 0);
  return cents ? formatUsd(cents / 100) : null;
}

function formatUsd(amount: number): string {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(amount);
}
