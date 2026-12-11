# Creator Websites — Deploy Checklist

Before enabling creator websites in production, complete the following one-time infrastructure steps.

## 1. Creator subdomains (`<handle>.provenance.guru`)

provenance.guru's DNS is at GoDaddy, not Vercel, so Vercel cannot issue a wildcard
certificate. Instead:

1. GoDaddy DNS has one wildcard record: `*` CNAME → the value Vercel shows for the project
   (`vercel domains verify <handle>.provenance.guru` prints it).
2. Publishing a site adds `<handle>.provenance.guru` to the Vercel project
   (`src/lib/sites/vercel-domains.ts`), and Vercel issues a certificate for that host.
   Renaming a live site's handle moves it; deleting the site removes it.
3. Needs `VERCEL_API_TOKEN`, `VERCEL_PROJECT_ID` and `VERCEL_TEAM_ID` in the Vercel env.

The route lives at `src/app/sites/[handle]` (not `_sites`: folders starting with `_` are
private in the App Router and never routed). Middleware rewrites the subdomain to it.

## 2. Run the database migrations

Apply all migrations to your production Supabase project:

- `20260513000000_profile_sites.sql` — base `profile_sites` table & RLS
- `20260514000000_profile_sites_extra.sql` — adds `hero_image_url`, `tagline`, `about_override`, `surface_color`, `artwork_filters`
- `20260515000000_profile_sites_delete_policy.sql` — adds the missing RLS DELETE policy (required for the Transfer / Remove handle actions to work)

```sh
supabase db push --linked
```

Or run the SQL directly in the Supabase SQL editor. The second migration is purely additive (uses `add column if not exists`) and safe to re-run.

## 3. Environment variables

No new env vars are required for v1. The middleware reads `NEXT_PUBLIC_SITE_URL` to derive the main hostname; ensure this is set to `https://provenance.guru` in production.

For **v1.5 (custom domains)**, add:
- `VERCEL_API_TOKEN` — a Vercel personal access token with `projects:write` scope
- `VERCEL_PROJECT_ID` — the Vercel project ID (find in project Settings → General)
- `STRIPE_PRICE_CUSTOM_DOMAIN_MONTHLY` — new Stripe Price ID for the custom-domain add-on
- `STRIPE_PRICE_CUSTOM_DOMAIN_YEARLY` — yearly variant

## 4. (v1.5) Custom domain flow

When a user submits a custom domain:
1. Front-end calls `attachCustomDomainAction(profileId, domain)` (server action)
2. Action calls `POST https://api.vercel.com/v10/projects/{VERCEL_PROJECT_ID}/domains` with `{ name: domain }`
3. Instructions UI shows the CNAME to point at `cname.vercel-dns.com`
4. Background polling action calls `GET /v10/projects/{id}/domains/{name}` until `verified === true`, then sets `custom_domain_verified_at`
5. Middleware already falls through to custom domain lookup after subdomain check
