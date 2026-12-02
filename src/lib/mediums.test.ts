import { describe, expect, it } from 'vitest';

import { scoreMedium, suggestMediums } from './mediums';

describe('suggestMediums', () => {
  it('matches word prefixes in any position', () => {
    expect(suggestMediums('oil lin')).toContain('Oil on linen');
    expect(suggestMediums('acr pan')[0]).toBe('Acrylic on panel');
    expect(suggestMediums('gelatin')).toContain('Gelatin silver print');
  });

  it('ranks prefix matches ahead of mid-string matches', () => {
    const results = suggestMediums('wat');
    expect(results[0]).toBe('Watercolor on paper');
  });

  it('ignores accents', () => {
    expect(suggestMediums('giclee')).toContain('Giclée print');
  });

  it('puts extra values first and de-dupes case-insensitively', () => {
    const results = suggestMediums('oil', { extra: ['oil on canvas', 'Oil and sand on burlap'] });
    expect(results[0]).toBe('oil on canvas');
    expect(results.filter((r) => r.toLowerCase() === 'oil on canvas')).toHaveLength(1);
    expect(results).toContain('Oil and sand on burlap');
  });

  it('returns nothing for gibberish', () => {
    expect(suggestMediums('zzqx')).toEqual([]);
    expect(scoreMedium('Bronze', 'zzqx')).toBeNull();
  });
});
