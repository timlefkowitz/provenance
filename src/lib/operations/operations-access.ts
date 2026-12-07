/**
 * Gallery-team access for the Operations module.
 *
 * Operations records (loans, consignments, condition reports, …) belong to an
 * account: `account_id`. For a gallery or institution that is the owner
 * account (the artwork's `account_id` / `exhibitions.gallery_id`), so every
 * team member (row in `gallery_members`) works on the same records. A member's
 * own collection stays under their own account.
 *
 * The SQL side mirrors this with `is_gallery_member_for_exhibition(account_id)`
 * policies (migration 20261207200000_operations_team_access.sql).
 */
import { asUntyped } from '~/lib/supabase-untyped';
import {
  canManageExhibition,
  getTeamGalleriesForUser,
} from '~/app/profiles/_actions/gallery-members';

/** True when the user is `accountId` or on its gallery / institution team. */
export async function canActForAccount(userId: string, accountId: string | null | undefined): Promise<boolean> {
  if (!accountId) return false;
  if (accountId === userId) return true;
  return canManageExhibition(userId, accountId);
}

/** The user's own account plus every gallery / institution account they are on the team of. */
export async function getOperationsAccountIds(userId: string): Promise<string[]> {
  const teams = await getTeamGalleriesForUser(userId);
  const ids = new Set<string>([userId]);
  for (const t of teams) ids.add(t.accountId);
  return [...ids];
}

/**
 * The account an operations record about this artwork is filed under: the
 * artwork's holder, when the user is that holder or on their team. Null when
 * the user may not run operations on it.
 */
export async function resolveArtworkOperationsAccount(
  client: unknown,
  userId: string,
  artworkId: string,
): Promise<string | null> {
  const { data, error } = await asUntyped(client)
    .from('artworks')
    .select('id, account_id')
    .eq('id', artworkId)
    .maybeSingle();
  if (error) {
    console.error('[Operations/access] artwork lookup failed', { artworkId, message: error.message });
    return null;
  }
  const accountId = (data as { account_id?: string } | null)?.account_id ?? null;
  return (await canActForAccount(userId, accountId)) ? accountId : null;
}

/**
 * The account an existing operations record belongs to, when the user may act
 * for it (owner or team member). Null when missing or not allowed.
 */
export async function resolveRecordOperationsAccount(
  client: unknown,
  userId: string,
  table: string,
  id: string,
): Promise<string | null> {
  const { data, error } = await asUntyped(client)
    .from(table)
    .select('account_id')
    .eq('id', id)
    .maybeSingle();
  if (error) {
    console.error('[Operations/access] record lookup failed', { table, id, message: error.message });
    return null;
  }
  const accountId = (data as { account_id?: string } | null)?.account_id ?? null;
  return (await canActForAccount(userId, accountId)) ? accountId : null;
}

/**
 * For records with no artwork (vendors, invoices without a work): the account
 * the caller asked for when they may act for it, otherwise their own.
 */
export async function resolveRequestedOperationsAccount(
  userId: string,
  requested: string | null | undefined,
): Promise<string | null> {
  if (!requested || requested === userId) return userId;
  return (await canActForAccount(userId, requested)) ? requested : null;
}
