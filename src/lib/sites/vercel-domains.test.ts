import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  addSiteSubdomain,
  removeSiteSubdomain,
  siteSubdomainFor,
  vercelProjectDomainsUrl,
} from './vercel-domains';

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://www.provenance.guru');
  vi.stubEnv('VERCEL_API_TOKEN', 'test-token');
  vi.stubEnv('VERCEL_PROJECT_ID', 'prj_test');
  vi.stubEnv('VERCEL_TEAM_ID', 'team_test');
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

const json = (status: number, body: unknown = {}) =>
  new Response(JSON.stringify(body), { status });

describe('vercel-domains', () => {
  it('builds the subdomain from the root domain without www', () => {
    expect(siteSubdomainFor('BrysonBrooks')).toBe('brysonbrooks.provenance.guru');
  });

  it('scopes API URLs to the team', () => {
    expect(vercelProjectDomainsUrl('v9', '/a.provenance.guru')).toBe(
      'https://api.vercel.com/v9/projects/prj_test/domains/a.provenance.guru?teamId=team_test',
    );
  });

  it('adds the subdomain to the project', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { name: 'x' }));
    await expect(addSiteSubdomain('jane')).resolves.toEqual({ ok: true });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toContain('/v10/projects/prj_test/domains?teamId=team_test');
    expect(JSON.parse(init.body)).toEqual({ name: 'jane.provenance.guru' });
  });

  it('treats a domain already on this project as success', async () => {
    fetchMock
      .mockResolvedValueOnce(json(409, { error: { message: 'exists' } }))
      .mockResolvedValueOnce(json(200, { name: 'jane.provenance.guru' }));
    await expect(addSiteSubdomain('jane')).resolves.toEqual({ ok: true });
  });

  it('reports a conflict with another project', async () => {
    fetchMock
      .mockResolvedValueOnce(json(409, { error: { message: 'in use elsewhere' } }))
      .mockResolvedValueOnce(json(404));
    await expect(addSiteSubdomain('jane')).resolves.toEqual({ ok: false, error: 'in use elsewhere' });
  });

  it('skips without calling Vercel when not configured', async () => {
    vi.stubEnv('VERCEL_API_TOKEN', '');
    await expect(addSiteSubdomain('jane')).resolves.toMatchObject({ ok: false });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('counts a missing domain as removed', async () => {
    fetchMock.mockResolvedValueOnce(json(404));
    await expect(removeSiteSubdomain('jane')).resolves.toEqual({ ok: true });
  });
});
