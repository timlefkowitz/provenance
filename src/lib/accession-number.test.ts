import { describe, expect, it } from 'vitest';
import {
  accessionArtistKey,
  accessionFieldValues,
  composeAccessionNumber,
  formatAccessionNumber,
  parseAccessionNumber,
  suggestAccessionNumber,
  validateAccessionNumber,
} from './accession-number';

describe('parseAccessionNumber', () => {
  it('parses YEAR.ARTIST.PIECE', () => {
    expect(parseAccessionNumber('2017.01.12')).toEqual({ year: 2017, artist: 1, piece: 12, series: null, parts: null });
  });
  it('parses a series suffix', () => {
    expect(parseAccessionNumber(' 2017.01.12.3 ')).toEqual({ year: 2017, artist: 1, piece: 12, series: 3, parts: null });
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

describe('multi-part objects', () => {
  it('accepts part letters', () => {
    expect(parseAccessionNumber('2017.01.12a')?.parts).toBe('a');
    expect(parseAccessionNumber('2017.01.12a-c')?.parts).toBe('a-c');
    expect(parseAccessionNumber('2017.01.12 a–c')).toBeNull();
    expect(parseAccessionNumber('2017.01.12a–c')?.parts).toBe('a-c');
    expect(parseAccessionNumber('2017.01.12.3a,b,d')).toMatchObject({ series: 3, parts: 'a,b,d' });
    expect(validateAccessionNumber('2017.01.12a-c')).toBe('ok');
  });
});

describe('institution formats', () => {
  const dash3 = { separator: '-' as const, artistDigits: 3, pieceDigits: 3 };

  it('formats and parses with the institution separator and padding', () => {
    expect(formatAccessionNumber({ year: 2026, artist: 4, piece: 7, series: null }, dash3)).toBe('2026-004-007');
    expect(parseAccessionNumber('2026-004-007', dash3)).toMatchObject({ artist: 4, piece: 7 });
    expect(validateAccessionNumber('2026.04.07', [], dash3)).toBe('nonstandard');
    expect(validateAccessionNumber('2026-04-007', [], dash3)).toBe('nonstandard');
  });

  it('suggests in the institution format', () => {
    expect(suggestAccessionNumber({ year: 2026, artistKey: 'name:x', history: [], format: dash3 })).toBe(
      '2026-001-001',
    );
  });

  it('continues after a number from before Provenance', () => {
    expect(
      suggestAccessionNumber({ year: 2026, artistKey: 'name:new', history: [], continueAfter: '2025.41.03' }),
    ).toBe('2026.42.01');
  });
});

describe('composeAccessionNumber', () => {
  it('builds year.artist.piece with padding', () => {
    expect(composeAccessionNumber({ year: '2017', artist: '1', piece: '12', series: '' })).toBe('2017.01.12');
  });
  it('appends the number in a series', () => {
    expect(composeAccessionNumber({ year: '2017', artist: '01', piece: '12', series: '3' })).toBe('2017.01.12.3');
  });
  it('follows the separator and padding', () => {
    expect(
      composeAccessionNumber(
        { year: '2024', artist: '7', piece: '3', series: '' },
        { separator: '-', artistDigits: 3, pieceDigits: 1 },
      ),
    ).toBe('2024-007-3');
  });
  it('is empty until year, artist and piece are complete', () => {
    expect(composeAccessionNumber({ year: '202', artist: '1', piece: '1', series: '' })).toBe('');
    expect(composeAccessionNumber({ year: '2024', artist: '', piece: '1', series: '' })).toBe('');
    expect(composeAccessionNumber({ year: '2024', artist: '1', piece: '0', series: '' })).toBe('');
  });
});

describe('accessionFieldValues', () => {
  it('splits a stored number into its fields', () => {
    expect(accessionFieldValues('2017.01.12.3')).toEqual({ year: '2017', artist: '1', piece: '12', series: '3' });
  });
  it('returns null for other formats and objects in parts', () => {
    expect(accessionFieldValues('L.1998.4')).toBeNull();
    expect(accessionFieldValues('2017.01.12a-c')).toBeNull();
  });
});

describe('suggestAccessionNumber with a typed artist number', () => {
  it('uses that artist number and continues its pieces', () => {
    expect(
      suggestAccessionNumber({
        year: 2024,
        artistKey: 'name:someone new',
        history: [{ accessionNumber: '2024.05.02', artistKey: 'name:other' }],
        artistNumber: 5,
      }),
    ).toBe('2024.05.03');
  });
});
