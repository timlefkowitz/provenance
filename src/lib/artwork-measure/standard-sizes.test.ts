import { describe, expect, it } from 'vitest';
import { REFERENCE_OBJECTS, roundMeasurement, snapToStandard } from './standard-sizes';

describe('snapToStandard', () => {
  it('rounds a near-standard canvas and keeps orientation', () => {
    expect(snapToStandard(30.6, 23.7, 'in')).toMatchObject({ height: 30, width: 24, unit: 'in' });
    expect(snapToStandard(23.7, 30.6, 'in')).toMatchObject({ height: 24, width: 30 });
  });

  it('uses metric sizes for cm', () => {
    expect(snapToStandard(81, 59, 'cm')).toMatchObject({ height: 80, width: 60, unit: 'cm' });
    expect(snapToStandard(29.5, 21.2, 'cm')).toMatchObject({ label: 'A4' });
  });

  it('returns null when nothing is close', () => {
    expect(snapToStandard(27, 13, 'in')).toBeNull();
    expect(snapToStandard(0, 13, 'in')).toBeNull();
  });

  it('respects the tolerance', () => {
    expect(snapToStandard(31.5, 24, 'in', 0.02)).toBeNull();
  });
});

describe('roundMeasurement', () => {
  it('rounds inches to a quarter and cm to a half', () => {
    expect(roundMeasurement(23.88, 'in')).toBe(24);
    expect(roundMeasurement(23.6, 'in')).toBe(23.5);
    expect(roundMeasurement(61.3, 'cm')).toBe(61.5);
  });
});

describe('REFERENCE_OBJECTS', () => {
  it('has A4 at 210 × 297 mm', () => {
    const [long, short] = REFERENCE_OBJECTS.a4.inches;
    expect(long * 25.4).toBeCloseTo(297, 1);
    expect(short * 25.4).toBeCloseTo(210, 1);
  });
});
