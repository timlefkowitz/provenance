import { describe, expect, it } from 'vitest';
import {
  accessionArtistKey,
  formatAccessionNumber,
  parseAccessionNumber,
  suggestAccessionNumber,
  validateAccessionNumber,
} from './accession-number';

describe('parseAccessionNumber', () => {
  it('parses YEAR.ARTIST.PIECE', () => {
    expect(parseAccessionNumber('2017.01.12')).toEqual({ year: 2017, artist: 1, piece: 12, series: null });
  });
  it('parses a series suffix', () => {
    expect(parseAccessionNumber(' 2017.01.12.3 ')).toEqual({ year: 2017, artist: 1, piece: 12, series: 3 });
  });
  it('allows three-digit artist numbers', () => {
    expect(parseAccessionNumber('2020.104.2')?.artist).toBe(104);
  });
  it('rejects other formats', () => {
    for (const s of ['17.01.12', '2017-01-12', '2017.1.12', 'TL2017.01', '2017.01', '', null]) {
      expect(parseAccessionNumber(s)).toBeNull();
    }
  });
});

describe('formatAccessionNumber', () => {
  it('zero-pads artist and piece', () => {
    expect(formatAccessionNumber({ year: 2026, artist: 3, piece: 7, series: null })).toBe('2026.03.07');
    expect(formatAccessionNumber({ year: 2026, artist: 3, piece: 7, series: 2 })).toBe('2026.03.07.2');
  });
});

describe('validateAccessionNumber', () => {
  it('classifies input', () => {
    expect(validateAccessionNumber('  ')).toBe('empty');
    expect(validateAccessionNumber('2017.01.12')).toBe('ok');
    expect(validateAccessionNumber('TL.1998.4')).toBe('nonstandard');
    expect(validateAccessionNumber('tl.1998.4', ['TL.1998.4'])).toBe('duplicate');
  });
});

describe('suggestAccessionNumber', () => {
  const a = accessionArtistKey(null, 'Ana Fernández');
  const b = accessionArtistKey('profile-b', 'Someone');

  it('starts at 01.01 for an empty institution', () => {
    expect(suggestAccessionNumber({ year: 2026, artistKey: a, history: [] })).toBe('2026.01.01');
  });

  it('reuses the artist number and continues pieces', () => {
    const history = [
      { accessionNumber: '2026.01.01', artistKey: a },
      { accessionNumber: '2026.01.02', artistKey: a },
      { accessionNumber: '2025.01.09', artistKey: a },
      { accessionNumber: '2026.02.01', artistKey: b },
    ];
    expect(suggestAccessionNumber({ year: 2026, artistKey: a, history })).toBe('2026.01.03');
    expect(suggestAccessionNumber({ year: 2027, artistKey: a, history })).toBe('2027.01.01');
  });

  it('gives a new artist the next unused number and ignores nonstandard rows', () => {
    const history = [
      { accessionNumber: '2026.01.01', artistKey: a },
      { accessionNumber: '2026.02.01', artistKey: b },
      { accessionNumber: 'OLD-77', artistKey: null },
    ];
    expect(suggestAccessionNumber({ year: 2026, artistKey: 'name:new', history })).toBe('2026.03.01');
  });

  it('skips numbers reserved earlier in the same batch and adds a series', () => {
    expect(
      suggestAccessionNumber({ year: 2026, artistKey: a, history: [], reserved: ['2026.01.01'], series: 4 }),
    ).toBe('2026.01.02.4');
  });
});
