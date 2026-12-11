/**
 * One-off apology email to everyone (outside Tim) with a Provenance website:
 * <handle>.provenance.guru addresses didn't load until the 2026-12-10 fix.
 *
 *   tsx sites-fixed.ts list               → prints recipients (writes ./out/sites-fixed.json)
 *   tsx sites-fixed.ts preview            → writes ./out/sites-fixed-<handle>.html for each
 *   tsx sites-fixed.ts test <email>       → sends every variant to <email>
 *   tsx sites-fixed.ts send --confirm     → sends once each (logged to ./out/sent-sites-fixed.log)
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { Resend } from 'resend';
import { buildBulletproofButtonTable, buildEmailHtml, escapeHtml, type EmailTheme } from '../../src/lib/email-layout';
import { mergeEmailSettingsIntoTheme } from '../../src/lib/email-layout-presets';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'out');
const LOG = join(OUT, 'sent-sites-fixed.log');
const SITE = 'https://www.provenance.guru';
const CONTACT = 'dev@provenance.guru';
const SUBJECT = 'Your Provenance website is working now (sorry about that)';
/** Tim's own sites (tim, flight) are left out. */
const EXCLUDE_USER_IDS = new Set<string>();
const EXCLUDE_EMAILS = new Set(['timothy.lefkowitz@gmail.com']);

const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

type Recipient = {
  email: string;
  userId: string;
  firstName: string;
  handle: string;
  published: boolean;
  customDomain: string | null;
  customDomainRegistered: boolean;
};

async function loadTheme(): Promise<EmailTheme> {
  const { data } = await db.from('email_settings').select('layout_preset, masthead_title, masthead_subtitle').limit(1).maybeSingle();
  return mergeEmailSettingsIntoTheme(data ?? {});
}

/** brysonbrooks.com was checked by whois on 2026-12-10: not registered. */
const UNREGISTERED_DOMAINS = new Set(['brysonbrooks.com']);

async function loadRecipients(): Promise<Recipient[]> {
  const { data: sites, error } = await db.from('profile_sites').select('profile_id, handle, published_at, custom_domain');
  if (error) throw error;
  const { data: profiles, error: pErr } = await db.from('user_profiles').select('id, user_id').in('id', sites!.map((s) => s.profile_id));
  if (pErr) throw pErr;
  const userIds = [...new Set(profiles!.map((p) => p.user_id))];
  const { data: accts, error: aErr } = await db.from('accounts').select('id, email, name').in('id', userIds);
  if (aErr) throw aErr;
  const { data: optOut, error: oErr } = await db.from('email_preferences').select('user_id').in('user_id', userIds).eq('digest_opt_out', true);
  if (oErr) throw new Error(`Cannot read opt-outs, refusing to continue: ${oErr.message}`);
  const opted = new Set(optOut!.map((o) => o.user_id));

  const out: Recipient[] = [];
  for (const s of sites!) {
    const p = profiles!.find((x) => x.id === s.profile_id);
    const a = accts!.find((x) => x.id === p?.user_id);
    if (!p || !a?.email) continue;
    if (opted.has(p.user_id) || EXCLUDE_USER_IDS.has(p.user_id) || EXCLUDE_EMAILS.has(a.email.toLowerCase())) continue;
    out.push({
      email: a.email,
      userId: p.user_id,
      firstName: (a.name ?? '').trim().split(/\s+/)[0] || 'there',
      handle: s.handle,
      published: !!s.published_at,
      customDomain: s.custom_domain,
      customDomainRegistered: s.custom_domain ? !UNREGISTERED_DOMAINS.has(s.custom_domain) : false,
    });
  }
  return out;
}

function render(r: Recipient, t: EmailTheme): string {
  const url = `https://${r.handle}.provenance.guru`;
  const p = (html: string, mb = 16) =>
    `<p style="margin:0 0 ${mb}px;font-family:${t.fontFamily};font-size:16px;line-height:1.7;color:${t.ink};">${html}</p>`;
  const link = (href: string, label: string) =>
    `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer" style="color:${t.wine};text-decoration:none;font-weight:600;">${escapeHtml(label)}</a>`;

  const customDomainNote =
    r.customDomain && !r.customDomainRegistered
      ? p(
          `One more thing: your site is set to use ${escapeHtml(r.customDomain)}, but that domain isn’t registered to anyone yet, so it can’t point to your site. If you’d like to use it, you can buy it from the Website page on Provenance or any domain registrar. Reply here and I’ll help you connect it. Until then, ${link(url, url.replace('https://', ''))} is your site’s address.`,
        )
      : '';

  const body = `
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;font-size:1px;line-height:1px;color:transparent;">${escapeHtml(url.replace('https://', ''))} now loads. Sorry it didn’t before.&#8203;&nbsp;&#8203;&nbsp;</div>
<h2 style="margin:0 0 16px;font-family:${t.fontFamilyHeading};font-size:24px;font-weight:700;color:${t.ink};line-height:1.25;">Hi ${escapeHtml(r.firstName)}</h2>
${p('Thank you for building a website on Provenance. I owe you an apology: because of a bug on our side, your site’s web address wasn’t loading. Anyone who tried to visit it got an error instead of your work.')}
${p(`That’s fixed now. Your site is live at ${link(url, url.replace('https://', ''))}. It’s safe to share it again, and any links you’ve already posted will work.`)}
${r.published ? '' : p('Your site is still a draft, so publish it from the Website page when you’re ready and that address will go live.')}
<div style="margin:8px 0 24px;">${buildBulletproofButtonTable(r.published ? url : `${SITE}/profile/site`, r.published ? 'View my website' : 'Open my website editor', t)}</div>
${customDomainNote}
${p('I’m sorry for the trouble. If anything on your site doesn’t look right, just reply to this email and I’ll take care of it.')}
<p style="margin:0 0 4px;font-family:${t.fontFamily};font-size:16px;line-height:1.7;color:${t.ink};">Best,</p>
<p style="margin:0;font-family:${t.fontFamilyHeading};font-size:17px;font-style:italic;color:${t.ink};">Tim</p>
<p style="margin:2px 0 0;font-family:${t.fontFamily};font-size:13px;color:${t.inkMuted};">Founder, Provenance</p>`;
  return buildEmailHtml(SUBJECT, `<div>${body}</div>`, t);
}

async function main() {
  const [mode, arg1] = process.argv.slice(2);
  mkdirSync(OUT, { recursive: true });
  const recipients = await loadRecipients();

  if (mode === 'list') {
    writeFileSync(join(OUT, 'sites-fixed.json'), JSON.stringify(recipients, null, 2));
    console.table(recipients.map(({ userId, ...r }) => r));
    return;
  }

  const theme = await loadTheme();

  if (mode === 'preview') {
    for (const r of recipients) {
      const f = join(OUT, `sites-fixed-${r.handle}.html`);
      writeFileSync(f, render(r, theme));
      console.log(`Preview: ${f}`);
    }
    return;
  }

  const resend = new Resend(process.env.RESEND_API_KEY);
  const from = process.env.RESEND_FROM || 'Provenance <noreply@provenance.guru>';
  const sendTo = async (to: string, html: string) => {
    const { error } = await resend.emails.send({ from, to, replyTo: CONTACT, subject: SUBJECT, html });
    if (error) throw new Error(`${to}: ${error.message}`);
  };

  if (mode === 'test') {
    if (!arg1) throw new Error('Pass a test address');
    for (const r of recipients) await sendTo(arg1, render(r, theme));
    console.log(`Sent ${recipients.length} variants to ${arg1}`);
    return;
  }

  if (mode === 'send') {
    if (!process.argv.includes('--confirm')) throw new Error('Refusing to send without --confirm');
    const already = new Set(existsSync(LOG) ? readFileSync(LOG, 'utf8').split('\n').filter(Boolean) : []);
    for (const r of recipients) {
      if (already.has(r.email)) {
        console.log(`Skip (already sent): ${r.email}`);
        continue;
      }
      await sendTo(r.email, render(r, theme));
      appendFileSync(LOG, `${r.email}\n`);
      console.log(`Sent to ${r.email} (${r.handle})`);
    }
    return;
  }

  throw new Error('Usage: list | preview | test <email> | send --confirm');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
