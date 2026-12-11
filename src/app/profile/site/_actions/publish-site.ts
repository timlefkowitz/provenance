'use server';

import { asUntyped } from '~/lib/supabase-untyped';
import { isTeamProfileRole } from '~/lib/user-roles';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { canManageGallery } from '~/app/profiles/_actions/gallery-members';
import { addSiteSubdomain, siteSubdomainFor } from '~/lib/sites/vercel-domains';

export type PublishSiteResult =
  | { success: true; url: string }
  | { success: false; error: string };

/**
 * Publish (or unpublish) a creator site.
 * Free users can publish with Provenance branding; paid users get white-label.
 */
export async function publishSiteAction(
  profileId: string,
  published: boolean,
): Promise<PublishSiteResult> {
  console.log('[Sites] publishSiteAction', { profileId, published });

  const client = getSupabaseServerClient();

  const { data: { user }, error: authErr } = await client.auth.getUser();
  if (authErr || !user) {
    return { success: false, error: 'Not authenticated' };
  }

  // Verify ownership OR gallery team management access
  const { data: profile, error: profileErr } = await asUntyped(client)
    .from('user_profiles')
    .select('id, user_id, role')
    .eq('id', profileId)
    .eq('is_active', true)
    .maybeSingle();

  if (profileErr || !profile) {
    return { success: false, error: 'Profile not found' };
  }

  let hasAccess = profile.user_id === user.id;
  if (!hasAccess && isTeamProfileRole(profile.role)) {
    hasAccess = await canManageGallery(user.id, profileId);
  }
  if (!hasAccess) {
    return { success: false, error: 'You do not have permission to publish this site' };
  }

  // Fetch current site row to get handle
  const { data: siteRow, error: siteErr } = await asUntyped(client)
    .from('profile_sites')
    .select('handle, published_at')
    .eq('profile_id', profileId)
    .maybeSingle();

  if (siteErr || !siteRow) {
    return { success: false, error: 'Site not found. Save your site first.' };
  }

  const now = new Date().toISOString();
  const { error: updateErr } = await asUntyped(client)
    .from('profile_sites')
    .update({ published_at: published ? now : null, updated_at: now })
    .eq('profile_id', profileId);

  if (updateErr) {
    console.error('[Sites] publishSiteAction update failed', updateErr);
    return { success: false, error: updateErr.message };
  }

  // Register <handle>.provenance.guru with Vercel so it gets a certificate.
  // Not fatal: the site is published either way, and a re-publish retries.
  if (published) {
    await addSiteSubdomain(siteRow.handle);
  }

  const siteUrl = `https://${siteSubdomainFor(siteRow.handle)}`;

  console.log('[Sites] publishSiteAction succeeded', { handle: siteRow.handle, published });
  return { success: true, url: siteUrl };
}
