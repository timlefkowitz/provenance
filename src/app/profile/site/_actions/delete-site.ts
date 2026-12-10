'use server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { isTeamProfileRole } from '~/lib/user-roles';
import { canManageGallery } from '~/app/profiles/_actions/gallery-members';
import { removeSiteSubdomain } from '~/lib/sites/vercel-domains';

export type DeleteSiteResult =
  | { success: true }
  | { success: false; error: string };

/**
 * Delete the profile_sites row for a given profile.
 * Caller must own or manage that profile.
 */
export async function deleteSiteAction(profileId: string): Promise<DeleteSiteResult> {
  console.log('[Sites] deleteSiteAction', { profileId });

  const client = getSupabaseServerClient();
  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) {
    return { success: false, error: 'Not authenticated' };
  }

  const sb = client as any;
  const { data: profile } = await sb
    .from('user_profiles')
    .select('id, user_id, role')
    .eq('id', profileId)
    .maybeSingle();

  if (!profile) {
    return { success: false, error: 'Profile not found' };
  }

  let hasAccess = profile.user_id === user.id;
  if (!hasAccess && isTeamProfileRole(profile.role)) {
    hasAccess = await canManageGallery(user.id, profileId);
  }
  if (!hasAccess) {
    return { success: false, error: 'You do not have permission to delete this site' };
  }

  const { data: siteRow } = await sb
    .from('profile_sites')
    .select('handle')
    .eq('profile_id', profileId)
    .maybeSingle();

  const { error: delErr } = await sb
    .from('profile_sites')
    .delete()
    .eq('profile_id', profileId);

  if (delErr) {
    console.error('[Sites] deleteSiteAction failed', delErr);
    return { success: false, error: delErr.message };
  }

  if (siteRow?.handle) {
    await removeSiteSubdomain(siteRow.handle);
  }

  console.log('[Sites] deleteSiteAction succeeded', { profileId });
  return { success: true };
}
