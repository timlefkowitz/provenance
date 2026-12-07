import { describe, expect, it } from 'vitest';
import { exhibitionPriceFallback } from './price-fallback';

describe('exhibitionPriceFallback', () => {
  it('uses the checklist price as written', () => {
    expect(exhibitionPriceFallback({ metadata: { exhibition_list_price: ' $4,500 ' } })).toBe('$4,500');
  });

  it('formats a numeric list price', () => {
    expect(exhibitionPriceFallback({ metadata: { exhibition_list_price: 1200 } })).toBe('$1,200');
  });

  it('prefers the list price over a show sale price', () => {
    expect(
      exhibitionPriceFallback({ metadata: { exhibition_list_price: '€900' }, salePriceCents: [500000] }),
    ).toBe('€900');
  });

  it('falls back to the first positive show sale price', () => {
    expect(exhibitionPriceFallback({ metadata: {}, salePriceCents: [null, 450050] })).toBe('$4,500.50');
  });

  it('returns null when the show gave no price', () => {
    expect(exhibitionPriceFallback({ metadata: null, salePriceCents: [null] })).toBeNull();
  });
});
