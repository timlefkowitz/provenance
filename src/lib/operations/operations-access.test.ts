import { beforeEach, describe, expect, it, vi } from 'vitest';

const canManageExhibition = vi.fn();
const getTeamGalleriesForUser = vi.fn();

vi.mock('~/app/profiles/_actions/gallery-members', () => ({
  canManageExhibition: (...args: unknown[]) => canManageExhibition(...args),
  getTeamGalleriesForUser: (...args: unknown[]) => getTeamGalleriesForUser(...args),
}));

import {
  getOperationsAccountIds,
  resolveArtworkOperationsAccount,
  resolveRecordOperationsAccount,
  resolveRequestedOperationsAccount,
} from './operations-access';

const OWNER = 'gallery-owner';
const MEMBER = 'team-member';
const OUTSIDER = 'outsider';

/** Minimal Supabase stub: from(table).select().eq().maybeSingle() → row. */
function clientReturning(row: Record<string, unknown> | null) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    maybeSingle: async () => ({ data: row, error: null }),
  };
  return { from: vi.fn(() => chain) };
}

beforeEach(() => {
  canManageExhibition.mockReset();
  getTeamGalleriesForUser.mockReset();
  canManageExhibition.mockImplementation(async (userId: string, accountId: string) =>
    accountId === OWNER && userId === MEMBER,
  );
});

describe('resolveArtworkOperationsAccount', () => {
  it('files a team member’s record under the gallery owner account', async () => {
    const client = clientReturning({ id: 'a1', account_id: OWNER });
    await expect(resolveArtworkOperationsAccount(client, MEMBER, 'a1')).resolves.toBe(OWNER);
  });

  it('lets the holder act without a team lookup', async () => {
    const client = clientReturning({ id: 'a1', account_id: OWNER });
    await expect(resolveArtworkOperationsAccount(client, OWNER, 'a1')).resolves.toBe(OWNER);
    expect(canManageExhibition).not.toHaveBeenCalled();
  });

  it('denies a non-member', async () => {
    const client = clientReturning({ id: 'a1', account_id: OWNER });
    await expect(resolveArtworkOperationsAccount(client, OUTSIDER, 'a1')).resolves.toBeNull();
  });

  it('denies a missing artwork', async () => {
    await expect(resolveArtworkOperationsAccount(clientReturning(null), MEMBER, 'a1')).resolves.toBeNull();
  });
});

describe('resolveRecordOperationsAccount', () => {
  it('returns the record’s account for a team member and null for an outsider', async () => {
    const client = clientReturning({ account_id: OWNER });
    await expect(resolveRecordOperationsAccount(client, MEMBER, 'consignments', 'c1')).resolves.toBe(OWNER);
    await expect(resolveRecordOperationsAccount(client, OUTSIDER, 'consignments', 'c1')).resolves.toBeNull();
  });
});

describe('resolveRequestedOperationsAccount', () => {
  it('defaults to the caller and checks team membership for another account', async () => {
    await expect(resolveRequestedOperationsAccount(MEMBER, null)).resolves.toBe(MEMBER);
    await expect(resolveRequestedOperationsAccount(MEMBER, OWNER)).resolves.toBe(OWNER);
    await expect(resolveRequestedOperationsAccount(OUTSIDER, OWNER)).resolves.toBeNull();
  });
});

describe('getOperationsAccountIds', () => {
  it('includes the user and each team account once', async () => {
    getTeamGalleriesForUser.mockResolvedValue([
      { accountId: OWNER, name: 'fl!ght', isAdmin: false },
      { accountId: OWNER, name: 'fl!ght', isAdmin: true },
    ]);
    await expect(getOperationsAccountIds(MEMBER)).resolves.toEqual([MEMBER, OWNER]);
  });
});
