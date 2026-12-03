import { describe, expect, it } from 'vitest';

import { exhibitionOwnerAccountId, type VenueGallery } from './exhibition-venue';

const venue: VenueGallery = { id: 'gallery-profile', name: 'Provenance', role: 'gallery', userId: 'gallery-owner' };

describe('exhibitionOwnerAccountId', () => {
  it('gives a team member’s gallery show to the gallery owner account', () => {
    expect(exhibitionOwnerAccountId('team-member', 'gallery', venue)).toBe('gallery-owner');
    expect(exhibitionOwnerAccountId('team-member', 'institution', { ...venue, role: 'institution' })).toBe(
      'gallery-owner',
    );
  });

  it('keeps the owner’s own show with the owner', () => {
    expect(exhibitionOwnerAccountId('gallery-owner', 'gallery', venue)).toBe('gallery-owner');
  });

  it('keeps shows with no venue, and artist / collector shows, with the poster', () => {
    expect(exhibitionOwnerAccountId('team-member', 'gallery', null)).toBe('team-member');
    expect(exhibitionOwnerAccountId('team-member', 'artist', venue)).toBe('team-member');
    expect(exhibitionOwnerAccountId('team-member', 'collector', venue)).toBe('team-member');
  });
});
