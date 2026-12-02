import { describe, expect, it } from 'vitest';
import { accessionYear, DEFAULT_ACCESSION_SETTINGS, readAccessionSettings } from './accession-settings';

describe('readAccessionSettings', () => {
  it('falls back to defaults', () => {
    expect(readAccessionSettings(null)).toEqual(DEFAULT_ACCESSION_SETTINGS);
    expect(readAccessionSettings({ artistDigits: 9, separator: '/', scheme: 'x' })).toEqual(
      DEFAULT_ACCESSION_SETTINGS,
    );
  });

  it('keeps valid choices', () => {
    const s = readAccessionSettings({
      scheme: 'none',
      separator: '-',
      artistDigits: 3,
      pieceDigits: '1',
      yearSource: 'creation',
      defaultCreditLine: '  Museum purchase ',
      continueAfter: ' 2025.41.03 ',
    });
    expect(s).toMatchObject({
      scheme: 'none',
      separator: '-',
      artistDigits: 3,
      pieceDigits: 1,
      yearSource: 'creation',
      defaultCreditLine: 'Museum purchase',
      continueAfter: '2025.41.03',
    });
  });
});

describe('accessionYear', () => {
  const now = new Date('2026-12-02T12:00:00Z');
  it('uses the accession year unless the institution numbers by the year made', () => {
    expect(accessionYear(DEFAULT_ACCESSION_SETTINGS, 1998, now)).toBe(2026);
    expect(accessionYear({ ...DEFAULT_ACCESSION_SETTINGS, yearSource: 'creation' }, 1998, now)).toBe(1998);
    expect(accessionYear({ ...DEFAULT_ACCESSION_SETTINGS, yearSource: 'creation' }, null, now)).toBe(2026);
  });
});
