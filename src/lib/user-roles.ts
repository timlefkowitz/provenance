/**
 * User role definitions
 * These roles are used throughout the application to categorize users
 */
export const USER_ROLES = {
  COLLECTOR: 'collector',
  ARTIST: 'artist',
  GALLERY: 'gallery',
  INSTITUTION: 'institution',
} as const;

export type UserRole = typeof USER_ROLES[keyof typeof USER_ROLES];

/**
 * All valid user roles as an array
 */
export const ALL_USER_ROLES: UserRole[] = [
  USER_ROLES.COLLECTOR,
  USER_ROLES.ARTIST,
  USER_ROLES.GALLERY,
  USER_ROLES.INSTITUTION,
];

/**
 * Check if a role is valid
 */
export function isValidRole(role: string | undefined | null): role is UserRole {
  if (!role) return false;
  return Object.values(USER_ROLES).includes(role as UserRole);
}

/**
 * Get role display label
 */
export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    [USER_ROLES.COLLECTOR]: 'Collector',
    [USER_ROLES.ARTIST]: 'Artist',
    [USER_ROLES.GALLERY]: 'Gallery',
    [USER_ROLES.INSTITUTION]: 'Institution',
  };
  return labels[role] || role;
}

/** Profile roles that have a team (gallery_members: owner / admin / member). */
export const TEAM_PROFILE_ROLES = [USER_ROLES.GALLERY, USER_ROLES.INSTITUTION] as const;

export type TeamProfileRole = (typeof TEAM_PROFILE_ROLES)[number];

export function isTeamProfileRole(role: string | null | undefined): role is TeamProfileRole {
  return (TEAM_PROFILE_ROLES as readonly string[]).includes(role ?? '');
}

/**
 * Get role from account public_data
 */
export function getUserRole(publicData: Record<string, unknown> | null | undefined): UserRole | null {
  if (!publicData?.role) return null;
  const role = publicData.role as string;
  return isValidRole(role) ? role : null;
}

/**
 * Certificate type by poster role:
 * Gallery → Certificate of Show; Collector → Certificate of Ownership; Artist → Certificate of Authenticity.
 * After artist claims and owner approves, type becomes authenticity.
 */
export const CERTIFICATE_TYPES = {
  AUTHENTICITY: 'authenticity',
  SHOW: 'show',
  OWNERSHIP: 'ownership',
  /** A provenance record with no certificate issued yet (artist, gallery or institution). */
  RECORD: 'record',
} as const;

export type CertificateType = typeof CERTIFICATE_TYPES[keyof typeof CERTIFICATE_TYPES];

/**
 * Certificate types a verified, public artwork may use for a gallery profile's /registry thumbnail
 * (COS, COO, or COA when tied to that profile via gallery_profile_id).
 */
export const GALLERY_REGISTRY_THUMBNAIL_CERT_TYPES: readonly CertificateType[] = [
  CERTIFICATE_TYPES.SHOW,
  CERTIFICATE_TYPES.RECORD,
  CERTIFICATE_TYPES.OWNERSHIP,
  CERTIFICATE_TYPES.AUTHENTICITY,
];

/** Max certificates a gallery may pin for /registry directory thumbnails */
export const GALLERY_REGISTRY_THUMBNAIL_MAX = 5;

/** Max artworks an artist or gallery may pin for the artworks feed panel */
export const FEED_PANEL_ARTWORK_MAX = 3;

/**
 * Whether Collection / gallery profile UI may offer pinning this artwork for /registry (artist → COA only).
 */
export function certificateEligibleForRegistryPhoto(
  mode: typeof USER_ROLES.ARTIST | typeof USER_ROLES.GALLERY,
  certificateType: string | null | undefined,
): boolean {
  if (!certificateType) return false;
  if (mode === USER_ROLES.GALLERY) {
    return (GALLERY_REGISTRY_THUMBNAIL_CERT_TYPES as readonly string[]).includes(certificateType);
  }
  return (
    certificateType === CERTIFICATE_TYPES.AUTHENTICITY ||
    certificateType === CERTIFICATE_TYPES.RECORD
  );
}

/**
 * The certificate this role issues: COS for galleries/institutions, COO for
 * collectors, COA for artists. Artists, galleries and institutions now create a
 * provenance record first and issue this certificate only when they choose to
 * (see getNewArtworkCertificateType / getOptionalCertificateFor).
 */
export function getCertificateTypeForRole(role: UserRole | null): CertificateType {
  if (role === USER_ROLES.GALLERY) return CERTIFICATE_TYPES.SHOW;
  if (role === USER_ROLES.INSTITUTION) return CERTIFICATE_TYPES.SHOW;
  if (role === USER_ROLES.COLLECTOR) return CERTIFICATE_TYPES.OWNERSHIP;
  return CERTIFICATE_TYPES.AUTHENTICITY;
}

/**
 * The certificate a role may optionally add to a provenance record, or null when
 * the role always issues its certificate (collectors → Certificate of Ownership).
 */
export function getOptionalCertificateFor(
  role: UserRole | null,
): typeof CERTIFICATE_TYPES.AUTHENTICITY | typeof CERTIFICATE_TYPES.SHOW | null {
  if (role === USER_ROLES.COLLECTOR) return null;
  if (role === USER_ROLES.GALLERY || role === USER_ROLES.INSTITUTION) return CERTIFICATE_TYPES.SHOW;
  return CERTIFICATE_TYPES.AUTHENTICITY;
}

/** `certificate_type` for a newly created artwork: a provenance record unless a certificate was asked for. */
export function getNewArtworkCertificateType(
  role: UserRole | null,
  withCertificate: boolean,
): CertificateType {
  const optional = getOptionalCertificateFor(role);
  if (!optional) return getCertificateTypeForRole(role);
  return withCertificate ? optional : CERTIFICATE_TYPES.RECORD;
}

/** Certificate types shown in a role's collection: its own certificate plus provenance records. */
export function getCollectionCertificateTypesForRole(role: UserRole | null): CertificateType[] {
  const own = getCertificateTypeForRole(role);
  return getOptionalCertificateFor(role) ? [own, CERTIFICATE_TYPES.RECORD] : [own];
}

export function isProvenanceRecord(type: string | null | undefined): boolean {
  return type === CERTIFICATE_TYPES.RECORD;
}

/**
 * Whether a certificate posted in this role must be claimed by the artist before it is verified.
 * Galleries and institutions post Certificates of Show on the artist's behalf, so the artist confirms them.
 */
export function posterRequiresArtistClaim(
  role: UserRole | null,
): role is typeof USER_ROLES.GALLERY | typeof USER_ROLES.INSTITUTION {
  return role === USER_ROLES.GALLERY || role === USER_ROLES.INSTITUTION;
}

/** Initial `artworks.certificate_status` for a new certificate posted in this role. */
export function getInitialCertificateStatus(
  role: UserRole | null,
): 'pending_artist_claim' | 'verified' {
  return posterRequiresArtistClaim(role) ? 'pending_artist_claim' : 'verified';
}

export function getCertificateTypeLabel(type: CertificateType | string): string {
  const labels: Record<string, string> = {
    [CERTIFICATE_TYPES.AUTHENTICITY]: 'Certificate of Authenticity',
    [CERTIFICATE_TYPES.SHOW]: 'Certificate of Show',
    [CERTIFICATE_TYPES.OWNERSHIP]: 'Certificate of Ownership',
    [CERTIFICATE_TYPES.RECORD]: 'Provenance Record',
    collection: 'Certificate of Ownership', // legacy value
  };
  return labels[type] || labels[CERTIFICATE_TYPES.AUTHENTICITY];
}

/**
 * Submit label for the add-artwork form: "Create provenance record",
 * "Create 3 provenance records with Certificates of Show", "Create 2 Certificates of Ownership".
 */
export function getCreateCertificateButtonLabel(
  role: UserRole | null,
  count: number,
  withCertificate = false,
): string {
  const plural = count !== 1;
  const prefix = count > 0 ? `Create ${count} ` : 'Create ';
  const optional = getOptionalCertificateFor(role);
  if (!optional) {
    const suffix = getCertificateTypeLabel(getCertificateTypeForRole(role)).replace(/^Certificate of /i, '');
    return `${prefix}${plural ? 'Certificates' : 'Certificate'} of ${suffix}`;
  }
  const base = `${prefix}provenance ${plural ? 'records' : 'record'}`;
  if (!withCertificate) return base;
  const suffix = getCertificateTypeLabel(optional).replace(/^Certificate of /i, '');
  return `${base} with ${plural ? 'Certificates' : 'Certificate'} of ${suffix}`;
}
