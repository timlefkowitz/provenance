import { describe, expect, it } from 'vitest';
import { acceptedValues, analyzeModelOutput, otherSideFromRatio, suggestionInUnit } from './suggest';

const SIZE = { width: 2000, height: 1500 };
const n = (x: number, y: number) => [x / SIZE.width, y / SIZE.height];

// A frontal 24 × 30 in canvas filling 600 × 750 px, so 25 px per inch.
const ART = { tl: n(700, 300), tr: n(1300, 300), br: n(1300, 1050), bl: n(700, 1050) };
// A credit card on the wall, landscape, at the same 25 px/in.
const CARD = { tl: n(1400, 600), tr: n(1484.25, 600), br: n(1484.25, 653.125), bl: n(1400, 653.125) };

describe('analyzeModelOutput', () => {
  it('returns nothing when no artwork was found', () => {
    expect(analyzeModelOutput({ artwork_found: false }, SIZE).suggestions).toEqual([]);
    expect(analyzeModelOutput(null, SIZE).aspectRatio).toBeNull();
  });

  it('gets the aspect ratio from the corners', () => {
    const a = analyzeModelOutput({ artwork_found: true, artwork_corners: ART }, SIZE);
    expect(a.aspectRatio).toBeCloseTo(0.8, 3);
  });

  it('measures from a reference card first, then the estimate', () => {
    const a = analyzeModelOutput(
      {
        artwork_found: true,
        artwork_corners: ART,
        reference_object: { kind: 'credit_card', corners: CARD, flat_on_wall: true },
        estimate: { height: 36, width: 24, unit: 'in', confidence: 'low', cues: ['sofa'] },
      },
      SIZE,
    );
    expect(a.referenceObject).toBe('credit_card');
    const [ref, est] = a.suggestions;
    expect(ref).toMatchObject({ source: 'reference', unit: 'in', confidence: 'high' });
    expect(ref!.height).toBeCloseTo(30, 1);
    expect(ref!.width).toBeCloseTo(24, 1);
    // Estimate keeps its area (864 sq in) but takes the 0.8 ratio from the corners.
    expect(est!.source).toBe('ai_estimate');
    expect(est!.width / est!.height).toBeCloseTo(0.8, 3);
    expect(est!.width * est!.height).toBeCloseTo(864, 0);
  });

  it('downgrades a reference object that is not on the wall', () => {
    const a = analyzeModelOutput(
      {
        artwork_found: true,
        artwork_corners: ART,
        reference_object: { kind: 'credit_card', corners: CARD, flat_on_wall: false },
      },
      SIZE,
    );
    expect(a.suggestions[0]).toMatchObject({ source: 'ai_estimate', confidence: 'low' });
    expect(a.suggestions[0]!.warning).toMatch(/flat against the wall/);
  });

  it('ignores malformed corners and fills a missing range', () => {
    const a = analyzeModelOutput(
      {
        artwork_found: true,
        artwork_corners: { tl: [0, 0], tr: 'x' },
        estimate: { height: 40, width: 30, unit: 'cm', confidence: 'medium' },
      },
      SIZE,
    );
    expect(a.aspectRatio).toBeNull();
    expect(a.suggestions[0]).toMatchObject({ height: 40, width: 30, unit: 'cm', confidence: 'medium' });
    expect(a.suggestions[0]!.range!.height).toEqual([30, 50]);
  });
});

describe('acceptedValues', () => {
  it('snaps an estimate to a nearby standard size', () => {
    expect(
      acceptedValues({ source: 'ai_estimate', height: 31.2, width: 24.9, unit: 'in', confidence: 'low' }),
    ).toMatchObject({ height: 30, width: 24 });
  });

  it('keeps a measurement unless it is very close to standard', () => {
    expect(
      acceptedValues({ source: 'lidar', height: 31.1, width: 24.2, unit: 'in', confidence: 'high' }),
    ).toEqual({ height: 31, width: 24.25 });
  });
});

describe('suggestionInUnit', () => {
  it('converts values and ranges', () => {
    const s = suggestionInUnit(
      { source: 'ai_estimate', height: 10, width: 20, unit: 'in', confidence: 'low', range: { height: [8, 12], width: [16, 24] } },
      'cm',
    );
    expect(s.height).toBeCloseTo(25.4);
    expect(s.range!.width[1]).toBeCloseTo(60.96);
  });
});

describe('otherSideFromRatio', () => {
  it('computes the missing side', () => {
    expect(otherSideFromRatio(30, 'height', 0.8)).toBe(24);
    expect(otherSideFromRatio(24, 'width', 0.8)).toBe(30);
  });
});
