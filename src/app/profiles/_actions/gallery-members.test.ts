import { beforeEach, describe, expect, it, vi } from 'vitest';

// Fake DB: team profiles per owning account, and memberships per profile.
const db = vi.hoisted(() => ({
  profilesByAccount: {} as Record<string, string[]>,
  members: [] as Array<{ gallery_profile_id: string; user_id: string }>,
}));

vi.mock('@kit/supabase/server-client', () => ({
  getSupabaseServerClient: () => ({
    from: (table: string) => {
      const filters: Record<string, unknown> = {};
      const chain: Record<string, unknown> = {};
      chain.select = () => chain;
      chain.eq = (col: string, val: unknown) => {
        filters[col] = val;
        return chain;
      };
      chain.in = () => chain;
      if (table === 'user_profiles') {
        chain.then = (resolve: (v: unknown) => void) =>
          resolve({
            data: (db.profilesByAccount[filters.user_id as string] ?? []).map((id) => ({ id })),
            error: null,
          });
      }
      chain.maybeSingle = async () => {
        const hit = db.members.find(
          (m) =>
            m.gallery_profile_id === filters.gallery_profile_id && m.user_id === filters.user_id,
        );
        return { data: hit ? { id: 'm' } : null, error: null };
      };
      return chain;
    },
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: () => {} }));
vi.mock('~/lib/notifications', () => ({ createNotification: async () => {} }));
vi.mock('~/lib/email', () => ({ sendNotificationEmail: async () => {} }));
vi.mock('~/lib/logger', () => ({ logger: { info() {}, warn() {}, error() {} } }));

import { canEditGalleryArtworks, canManageExhibition } from './gallery-members';

describe('gallery team permissions', () => {
  beforeEach(() => {
    db.profilesByAccount = { 'gallery-owner': ['profile-flight'] };
    db.members = [{ gallery_profile_id: 'profile-flight', user_id: 'member' }];
  });

  it('lets a team member manage the gallery account’s exhibitions', async () => {
    expect(await canManageExhibition('member', 'gallery-owner')).toBe(true);
    expect(await canManageExhibition('stranger', 'gallery-owner')).toBe(false);
  });

  it('lets a team member edit a gallery work with no gallery profile tagged', async () => {
    const work = { account_id: 'gallery-owner', gallery_profile_id: null };
    expect(await canEditGalleryArtworks('member', work)).toBe(true);
    expect(await canEditGalleryArtworks('stranger', work)).toBe(false);
  });

  it('checks membership of the tagged profile when one is set', async () => {
    expect(
      await canEditGalleryArtworks('member', {
        account_id: 'someone-else',
        gallery_profile_id: 'profile-flight',
      }),
    ).toBe(true);
    expect(
      await canEditGalleryArtworks('member', {
        account_id: 'gallery-owner',
        gallery_profile_id: 'other-profile',
      }),
    ).toBe(false);
  });

  it('always lets the owner edit', async () => {
    expect(await canEditGalleryArtworks('gallery-owner', { account_id: 'gallery-owner' })).toBe(true);
  });
});
