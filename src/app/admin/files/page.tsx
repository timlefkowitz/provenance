import Link from 'next/link';

import { requireAdmin } from '~/lib/admin';

import { listPublicFiles } from './_actions/public-files';
import { AdminPublicFiles } from './_components/admin-public-files';

export const metadata = {
  title: 'Public files | Admin | Provenance',
};

export const dynamic = 'force-dynamic';

export default async function AdminFilesPage() {
  await requireAdmin();
  const files = await listPublicFiles();

  return (
    <div className="mx-auto max-w-5xl">
      <header className="mb-8 flex flex-col gap-4 border-b border-[#1793d1]/20 pb-6 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="mb-2 font-mono text-[11px] text-[#1793d1]/70">
            <span className="text-[#67d4ff]">$</span> provenance-admin — tools
          </p>
          <h1 className="font-mono text-2xl font-semibold tracking-tight text-slate-100 sm:text-3xl">
            public files
          </h1>
          <p className="mt-2 max-w-2xl font-mono text-sm leading-relaxed text-slate-500">
            Upload a file and get a public download link — for a print shop, a press kit, anyone
            without an account.
          </p>
        </div>
        <Link
          href="/admin"
          className="shrink-0 self-start rounded-sm border border-[#1793d1]/30 px-3 py-1.5 font-mono text-[12px] text-[#67d4ff] hover:bg-[#1793d1]/10"
        >
          ← overview
        </Link>
      </header>

      <AdminPublicFiles initialFiles={files} />
    </div>
  );
}
