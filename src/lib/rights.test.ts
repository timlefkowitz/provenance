import { describe, expect, it } from 'vitest';
import {
  acceptsReproductionRequests,
  aiTrainingRobots,
  copyrightNotice,
  effectiveRightsStatus,
  formatReproductionRequest,
  readCopyrightYear,
  readRightsStatus,
  rightsLicenseUrl,
  rightsStatusLabel,
  yearFromCreationDate,
} from './rights';

describe('rights status', () => {
  it('defaults to all rights reserved', () => {
    expect(effectiveRightsStatus(null)).toBe('in_copyright');
    expect(effectiveRightsStatus('bogus')).toBe('in_copyright');
    expect(rightsStatusLabel(undefined)).toBe('All rights reserved');
  });

  it('reads known statuses only', () => {
    expect(readRightsStatus(' CC_BY_NC ')).toBe('cc_by_nc');
    expect(readRightsStatus('cc0')).toBeNull();
    expect(readRightsStatus(42)).toBeNull();
  });

  it('links licenses and gates requests', () => {
    expect(rightsLicenseUrl('cc_by')).toContain('/by/4.0/');
    expect(rightsLicenseUrl('in_copyright')).toBeNull();
    expect(acceptsReproductionRequests(null)).toBe(true);
    expect(acceptsReproductionRequests('cc_by_nc')).toBe(true);
    expect(acceptsReproductionRequests('public_domain')).toBe(false);
  });
});

describe('copyright year', () => {
  it('reads 4-digit years', () => {
    expect(readCopyrightYear('2019')).toBe(2019);
    expect(readCopyrightYear(1968)).toBe(1968);
    expect(readCopyrightYear('')).toBeNull();
    expect(readCopyrightYear('19')).toBeNull();
    expect(readCopyrightYear('2019.5')).toBeNull();
  });

  it('pulls the year out of a creation date', () => {
    expect(yearFromCreationDate('2019-05-01')).toBe(2019);
    expect(yearFromCreationDate('c. 1968')).toBe(1968);
    expect(yearFromCreationDate('2019–2021')).toBe(2019);
    expect(yearFromCreationDate(null)).toBeNull();
  });
});

describe('copyrightNotice', () => {
  it('falls back to the artist and creation year', () => {
    expect(copyrightNotice({ artistName: 'Jane Doe', creationDate: '2019-05-01' })).toBe('© 2019 Jane Doe');
  });

  it('prefers an explicit holder and year', () => {
    expect(
      copyrightNotice({ holder: 'Estate of Jane Doe', year: 2024, artistName: 'Jane Doe', creationDate: '2019' }),
    ).toBe('© 2024 Estate of Jane Doe');
  });

  it('works without a year', () => {
    expect(copyrightNotice({ artistName: 'Jane Doe' })).toBe('© Jane Doe');
  });

  it('is empty for public domain or no holder', () => {
    expect(copyrightNotice({ artistName: 'Jane Doe', rightsStatus: 'public_domain' })).toBe('');
    expect(copyrightNotice({ creationDate: '2019' })).toBe('');
  });
});

describe('aiTrainingRobots', () => {
  it('opts out unless explicitly allowed', () => {
    expect(aiTrainingRobots(true)).toBe('noai, noimageai');
    expect(aiTrainingRobots(null)).toBe('noai, noimageai');
    expect(aiTrainingRobots(false)).toBeUndefined();
  });
});

describe('formatReproductionRequest', () => {
  it('lists the terms, then the note', () => {
    expect(
      formatReproductionRequest({
        use: 'book',
        organization: ' Acme Press ',
        quantity: '2,000 copies',
        timeframe: '',
        message: 'For the cover.',
      }),
    ).toBe('Intended use: Book or catalogue\nOrganization: Acme Press\nPrint run or audience: 2,000 copies\n\nFor the cover.');
  });

  it('drops unknown uses', () => {
    expect(formatReproductionRequest({ use: 'nft', message: 'hi' })).toBe('hi');
  });
});
