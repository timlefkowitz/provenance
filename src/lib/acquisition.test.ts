import { describe, expect, it } from 'vitest';
import {
  acquisitionMethodLabel,
  formatAcquisition,
  formatAcquisitionDate,
  readAcquisitionMethod,
  suggestCreditLine,
} from './acquisition';

describe('readAcquisitionMethod', () => {
  it('accepts known methods only', () => {
    expect(readAcquisitionMethod(' Gift ')).toBe('gift');
    expect(readAcquisitionMethod('loan')).toBeNull();
    expect(readAcquisitionMethod(null)).toBeNull();
    expect(acquisitionMethodLabel('bequest')).toBe('Bequest');
    expect(acquisitionMethodLabel('nope')).toBe('');
  });
});

describe('suggestCreditLine', () => {
  it('follows the method', () => {
    expect(suggestCreditLine('gift', ' Jane Doe ')).toBe('Gift of Jane Doe');
    expect(suggestCreditLine('bequest', 'the Estate of R. Diaz')).toBe('Bequest of the Estate of R. Diaz');
    expect(suggestCreditLine('transfer', 'City Archive')).toBe('Transfer from City Archive');
    expect(suggestCreditLine('purchase', 'Gallery X')).toBeNull();
    expect(suggestCreditLine('gift', '')).toBeNull();
  });
});

describe('formatAcquisition', () => {
  it('keeps a private source off the public line', () => {
    expect(formatAcquisition({ method: 'gift', date: '2017-03-04', source: 'Jane Doe' })).toBe(
      'Gift, March 4, 2017',
    );
    expect(
      formatAcquisition({ method: 'gift', date: '2017-03-04', source: 'Jane Doe', sourceIsPublic: true }),
    ).toBe('Gift, March 4, 2017 · Jane Doe');
    expect(formatAcquisition({ date: '2017-03-04' })).toBe('March 4, 2017');
    expect(formatAcquisition({})).toBe('');
  });

  it('reads dates as calendar dates', () => {
    expect(formatAcquisitionDate('2017-01-01')).toBe('January 1, 2017');
    expect(formatAcquisitionDate('2017-01-01T00:00:00Z')).toBe('January 1, 2017');
  });
});
