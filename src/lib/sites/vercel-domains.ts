import 'server-only';

/**
 * Vercel project-domain helpers for creator sites.
 *
 * provenance.guru's DNS lives at GoDaddy, which has a `*` CNAME to
 * cname.vercel-dns.com. Vercel will only issue a *wildcard* certificate when it
 * runs the domain's nameservers, so instead each published site's
 * `<handle>.provenance.guru` is added to the project on its own, and Vercel
 * issues a certificate for that one host.
 *
 * Environment:
 *   VERCEL_API_TOKEN  — token with access to the project's team
 *   VERCEL_PROJECT_ID — the project id
 *   VERCEL_TEAM_ID    — the team that owns the project (required for team projects)
 */

export function getSiteRootDomain(): string {
  const raw = process.env.NEXT_PUBLIC_SITE_URL ?? 'https://provenance.guru';
  const host = new URL(raw).hostname;
  return host.startsWith('www.') ? host.slice(4) : host;
}

export function siteSubdomainFor(handle: string): string {
  return `${handle.toLowerCase()}.${getSiteRootDomain()}`;
}

/** Whether the Vercel domain API can be called from this deployment. */
export function isVercelDomainsConfigured(): boolean {
  return Boolean(process.env.VERCEL_API_TOKEN && process.env.VERCEL_PROJECT_ID);
}

/**
 * Build a Vercel project-domains API URL, scoped to the team when one is set.
 * `path` is appended after `/domains` (e.g. `/example.com`).
 */
export function vercelProjectDomainsUrl(version: 'v9' | 'v10', path = ''): string {
  const projectId = process.env.VERCEL_PROJECT_ID ?? '';
  const url = new URL(
    `https://api.vercel.com/${version}/projects/${encodeURIComponent(projectId)}/domains${path}`,
  );
  const teamId = process.env.VERCEL_TEAM_ID;
  if (teamId) url.searchParams.set('teamId', teamId);
  return url.toString();
}

export function vercelAuthHeaders(): Record<string, string> {
  return { Authorization: `Bearer ${process.env.VERCEL_API_TOKEN ?? ''}` };
}

export type SubdomainResult = { ok: true } | { ok: false; error: string };

/**
 * Add `<handle>.provenance.guru` to the Vercel project. Succeeds if it is
 * already there.
 */
export async function addSiteSubdomain(handle: string): Promise<SubdomainResult> {
  if (!isVercelDomainsConfigured()) {
    console.warn('[Sites] addSiteSubdomain skipped: Vercel API not configured', { handle });
    return { ok: false, error: 'Vercel API not configured' };
  }

  const name = siteSubdomainFor(handle);
  try {
    const res = await fetch(vercelProjectDomainsUrl('v10'), {
      method: 'POST',
      headers: { ...vercelAuthHeaders(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ name }),
    });

    if (res.ok) {
      console.log('[Sites] addSiteSubdomain added', { name });
      return { ok: true };
    }

    // 409: the domain already exists somewhere. Fine if it's on this project.
    if (res.status === 409) {
      const existing = await fetch(vercelProjectDomainsUrl('v9', `/${name}`), {
        headers: vercelAuthHeaders(),
      });
      if (existing.ok) {
        return { ok: true };
      }
    }

    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const error = body.error?.message ?? `Vercel responded ${res.status}`;
    console.error('[Sites] addSiteSubdomain failed', { name, status: res.status, error });
    return { ok: false, error };
  } catch (err) {
    console.error('[Sites] addSiteSubdomain error', { name, err });
    return { ok: false, error: 'Could not reach Vercel' };
  }
}

/** Remove `<handle>.provenance.guru` from the Vercel project. A missing domain counts as removed. */
export async function removeSiteSubdomain(handle: string): Promise<SubdomainResult> {
  if (!isVercelDomainsConfigured()) {
    return { ok: false, error: 'Vercel API not configured' };
  }

  const name = siteSubdomainFor(handle);
  try {
    const res = await fetch(vercelProjectDomainsUrl('v9', `/${name}`), {
      method: 'DELETE',
      headers: vercelAuthHeaders(),
    });
    if (res.ok || res.status === 404) {
      console.log('[Sites] removeSiteSubdomain removed', { name });
      return { ok: true };
    }
    const body = (await res.json().catch(() => ({}))) as { error?: { message?: string } };
    const error = body.error?.message ?? `Vercel responded ${res.status}`;
    console.error('[Sites] removeSiteSubdomain failed', { name, status: res.status, error });
    return { ok: false, error };
  } catch (err) {
    console.error('[Sites] removeSiteSubdomain error', { name, err });
    return { ok: false, error: 'Could not reach Vercel' };
  }
}
