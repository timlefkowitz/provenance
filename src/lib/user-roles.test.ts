import { describe, expect, it } from 'vitest';

import {
  CERTIFICATE_TYPES,
  USER_ROLES,
  getCertificateTypeForRole,
  getCertificateTypeLabel,
  getCollectionCertificateTypesForRole,
  getCreateCertificateButtonLabel,
  getNewArtworkCertificateType,
  getOptionalCertificateFor,
  getInitialCertificateStatus,
  posterRequiresArtistClaim,
} from './user-roles';

describe('getInitialCertificateStatus', () => {
  it('waits for the artist to claim gallery and institution posts', () => {
    expect(getInitialCertificateStatus(USER_ROLES.GALLERY)).toBe('pending_artist_claim');
    expect(getInitialCertificateStatus(USER_ROLES.INSTITUTION)).toBe('pending_artist_claim');
  });

  it('verifies artist and collector posts immediately', () => {
    expect(getInitialCertificateStatus(USER_ROLES.ARTIST)).toBe('verified');
    expect(getInitialCertificateStatus(USER_ROLES.COLLECTOR)).toBe('verified');
  });

  it('verifies posts from accounts with no role, matching the artist default', () => {
    expect(getInitialCertificateStatus(null)).toBe('verified');
  });
});

describe('posterRequiresArtistClaim', () => {
  it('matches the roles that issue a Certificate of Show', () => {
    for (const role of [USER_ROLES.GALLERY, USER_ROLES.INSTITUTION]) {
      expect(getCertificateTypeForRole(role)).toBe(CERTIFICATE_TYPES.SHOW);
      expect(posterRequiresArtistClaim(role)).toBe(true);
    }
    for (const role of [USER_ROLES.ARTIST, USER_ROLES.COLLECTOR]) {
      expect(getCertificateTypeForRole(role)).not.toBe(CERTIFICATE_TYPES.SHOW);
      expect(posterRequiresArtistClaim(role)).toBe(false);
    }
  });
});

describe('provenance records', () => {
  it('creates a record unless a certificate is asked for', () => {
    expect(getNewArtworkCertificateType(USER_ROLES.ARTIST, false)).toBe(CERTIFICATE_TYPES.RECORD);
    expect(getNewArtworkCertificateType(USER_ROLES.ARTIST, true)).toBe(CERTIFICATE_TYPES.AUTHENTICITY);
    for (const role of [USER_ROLES.GALLERY, USER_ROLES.INSTITUTION]) {
      expect(getNewArtworkCertificateType(role, false)).toBe(CERTIFICATE_TYPES.RECORD);
      expect(getNewArtworkCertificateType(role, true)).toBe(CERTIFICATE_TYPES.SHOW);
    }
  });

  it('always issues collectors a Certificate of Ownership', () => {
    expect(getOptionalCertificateFor(USER_ROLES.COLLECTOR)).toBeNull();
    expect(getNewArtworkCertificateType(USER_ROLES.COLLECTOR, false)).toBe(CERTIFICATE_TYPES.OWNERSHIP);
  });

  it('labels records and button text', () => {
    expect(getCertificateTypeLabel('record')).toBe('Provenance Record');
    expect(getCreateCertificateButtonLabel(USER_ROLES.INSTITUTION, 1)).toBe('Create 1 provenance record');
    expect(getCreateCertificateButtonLabel(USER_ROLES.INSTITUTION, 3, true)).toBe(
      'Create 3 provenance records with Certificates of Show',
    );
    expect(getCreateCertificateButtonLabel(USER_ROLES.COLLECTOR, 2)).toBe('Create 2 Certificates of Ownership');
  });

  it('shows records in artist and team collections', () => {
    expect(getCollectionCertificateTypesForRole(USER_ROLES.ARTIST)).toEqual([
      CERTIFICATE_TYPES.AUTHENTICITY,
      CERTIFICATE_TYPES.RECORD,
    ]);
    expect(getCollectionCertificateTypesForRole(USER_ROLES.COLLECTOR)).toEqual([CERTIFICATE_TYPES.OWNERSHIP]);
  });
});
