import { describe, expect, it } from 'vitest';
import {
  formatDimensions,
  formatDisplayNumber,
  imageDimensionsHeading,
  largestDimensionInches,
  normalizeDimensionsInput,
  parseDimensions,
} from './dimensions';

describe('parseDimensions', () => {
  it.each([
    ['30 x 40 in', [30, 40], 'in'],
    ['30x40"', [30, 40], 'in'],
    ['24 x 36 inches', [24, 36], 'in'],
    ['30in x 40in', [30, 40], 'in'],
    ['30 1/2 × 40 in', [30.5, 40], 'in'],
    ['30½ x 40 in', [30.5, 40], 'in'],
    ['120 × 90 cm', [120, 90], 'cm'],
    ['60 by 80 cm', [60, 80], 'cm'],
    ['76,2 x 101,6 x 3 cm', [76.2, 101.6, 3], 'cm'],
    ['300 x 400 mm', [30, 40], 'cm'],
    ['24”x 30”', [24, 30], 'in'],
    ['2inch x 2inchs', [2, 2], 'in'],
    ['10 ft x 9ft', [120, 108], 'in'],
    ["12' x 14' x 8'", [144, 168, 96], 'in'],
  ])('%s', (input, values, unit) => {
    const p = parseDimensions(input);
    expect(p?.values).toEqual(values);
    expect(p?.unit).toBe(unit);
  });

  it.each(['30 x 40', 'Variable dimensions', '', '30 in x 76 cm', '30 x 40 ink on paper'])(
    'leaves %j unparsed',
    (input) => expect(parseDimensions(input)).toBeNull(),
  );

  it('keeps a trailing note', () => {
    expect(parseDimensions('24 x 36 in, framed')?.note).toBe('framed');
  });
});

describe('formatDimensions', () => {
  it('shows inches with centimeters', () => {
    expect(formatDimensions('30 x 40 in')).toBe('30 × 40 in (76.2 × 101.6 cm)');
  });
  it('shows centimeters with inches', () => {
    expect(formatDimensions('120 × 90 cm')).toBe('120 × 90 cm (47 1/4 × 35 3/8 in)');
  });
  it('can lead with a chosen unit', () => {
    expect(formatDimensions('30 x 40 in', { primary: 'cm' })).toBe('76.2 × 101.6 cm (30 × 40 in)');
  });
  it('recomputes a stored second unit rather than repeating it', () => {
    expect(formatDimensions('30 x 40 in (76 x 101 cm)')).toBe('30 × 40 in (76.2 × 101.6 cm)');
    expect(formatDimensions('30 x 40 in / 76 x 101 cm')).toBe('30 × 40 in (76.2 × 101.6 cm)');
  });
  it('can add feet as a third unit', () => {
    expect(formatDimensions('30 x 40 in', { feet: true })).toBe('30 × 40 in (76.2 × 101.6 cm; 2.5 × 3.33 ft)');
    expect(formatDimensions('120 × 90 cm', { feet: true })).toBe('120 × 90 cm (47 1/4 × 35 3/8 in; 3.94 × 2.95 ft)');
    expect(formatDimensions('24 x 36 in, framed', { feet: true, both: false })).toBe('24 × 36 in (2 × 3 ft), framed');
  });
  it('keeps notes after both units', () => {
    expect(formatDimensions('24 x 36 in, framed')).toBe('24 × 36 in (60.96 × 91.44 cm), framed');
  });
  it('returns unreadable text as typed', () => {
    expect(formatDimensions('  Variable  ')).toBe('Variable');
    expect(formatDimensions(null)).toBe('');
  });
});

describe('normalizeDimensionsInput', () => {
  it('canonicalises spacing and symbol', () => {
    expect(normalizeDimensionsInput('30x40"')).toBe('30 × 40 in');
    expect(normalizeDimensionsInput('300 x 400 mm')).toBe('30 × 40 cm');
  });
  it('drops a stale second unit', () => {
    expect(normalizeDimensionsInput('30 x 40 in (76 x 101 cm)')).toBe('30 × 40 in');
  });
  it('saves unreadable text as typed', () => {
    expect(normalizeDimensionsInput('approx. 3 feet')).toBe('approx. 3 feet');
  });
});

describe('largestDimensionInches', () => {
  it('converts cm', () => {
    expect(largestDimensionInches('120 x 90 cm')).toBeCloseTo(47.24, 1);
    expect(largestDimensionInches('12 x 9 in')).toBe(12);
    expect(largestDimensionInches('12 x 9')).toBeNull();
  });
});

import { applyDimensionUnit, splitDimensionsForEditing } from './dimensions';

describe('applyDimensionUnit', () => {
  it('applies the chosen unit to bare numbers', () => {
    expect(applyDimensionUnit('30 x 40', 'in')).toBe('30 × 40 in');
    expect(applyDimensionUnit('60x80x4, framed', 'cm')).toBe('60 × 80 × 4 cm, framed');
  });
  it('lets a unit in the text win', () => {
    expect(applyDimensionUnit('30 x 40 in', 'cm')).toBe('30 × 40 in');
  });
  it('keeps prose', () => {
    expect(applyDimensionUnit('Dimensions variable', 'in')).toBe('Dimensions variable');
    expect(applyDimensionUnit('  ', 'in')).toBe('');
  });
});

describe('splitDimensionsForEditing', () => {
  it('round-trips', () => {
    const { text, unit } = splitDimensionsForEditing('24 × 36 in, framed');
    expect(text).toBe('24 × 36, framed');
    expect(unit).toBe('in');
    expect(applyDimensionUnit(text, unit!)).toBe('24 × 36 in, framed');
  });
  it('passes unreadable text through', () => {
    expect(splitDimensionsForEditing('Variable')).toEqual({ text: 'Variable', unit: null });
  });
});

describe('museum display style', () => {
  it('shows inches as eighths and cm to two decimals', () => {
    expect(formatDimensions('21 3/4 x 29 5/8 in')).toBe('21 3/4 × 29 5/8 in (55.25 × 75.25 cm)');
    expect(formatDimensions('19.5 x 27.5 in')).toBe('19 1/2 × 27 1/2 in (49.53 × 69.85 cm)');
  });
  it('formats fractions', () => {
    expect(formatDisplayNumber(0.5, 'in')).toBe('1/2');
    expect(formatDisplayNumber(10.06, 'in')).toBe('10');
    expect(formatDisplayNumber(12.125, 'in')).toBe('12 1/8');
  });
  it('names the second set of dimensions', () => {
    expect(imageDimensionsHeading('sheet')).toBe('Sheet Dimensions');
    expect(imageDimensionsHeading(null)).toBe('Image Dimensions');
  });
});
