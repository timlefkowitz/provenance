'use client';

import { useRef, useState, useTransition } from 'react';
import { Check, Copy, ExternalLink, Trash2, Upload } from 'lucide-react';

import { useSupabase } from '@kit/supabase/hooks/use-supabase';
import { toast } from '@kit/ui/sonner';

import { adminButtonPrimary, adminMonoLabel, adminPanel } from '../../_components/admin-dash-tokens';
import { createPublicFileUpload, deletePublicFile, listPublicFiles } from '../_actions/public-files';
import { formatBytes, PUBLIC_FILE_MAX_BYTES, type PublicFile } from '../_helpers/public-file-limits';

export function AdminPublicFiles({ initialFiles }: { initialFiles: PublicFile[] }) {
  const supabase = useSupabase();
  const inputRef = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(initialFiles);
  const [uploading, setUploading] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  async function refresh() {
    setFiles(await listPublicFiles());
  }

  async function upload(list: FileList | null) {
    const picked = Array.from(list ?? []);
    for (const file of picked) {
      if (file.size > PUBLIC_FILE_MAX_BYTES) {
        toast.error(`${file.name} is ${formatBytes(file.size)} — over the 50 MB limit. Compress it first.`);
        continue;
      }
      setUploading(file.name);
      try {
        const { path, token } = await createPublicFileUpload({ fileName: file.name, size: file.size });
        const { error } = await supabase.storage
          .from('public-files')
          .uploadToSignedUrl(path, token, file, { contentType: file.type || undefined, cacheControl: '3600' });
        if (error) throw error;
        toast.success(`Uploaded ${path}`);
      } catch (e) {
        toast.error(`${file.name}: ${e instanceof Error ? e.message : 'upload failed'}`);
      }
    }
    setUploading(null);
    if (inputRef.current) inputRef.current.value = '';
    await refresh();
  }

  async function copy(url: string) {
    await navigator.clipboard.writeText(url);
    setCopied(url);
    setTimeout(() => setCopied((c) => (c === url ? null : c)), 1500);
  }

  function remove(file: PublicFile) {
    if (!confirm(`Delete ${file.path}? Anyone with the link will lose access.`)) return;
    startTransition(async () => {
      try {
        await deletePublicFile(file.path);
        await refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : 'Delete failed');
      }
    });
  }

  return (
    <div className="space-y-6">
      <label
        className={`${adminPanel} flex cursor-pointer flex-col items-center gap-2 border-dashed px-6 py-10 text-center hover:bg-[#161c26]`}
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          void upload(e.dataTransfer.files);
        }}
      >
        <Upload className="h-5 w-5 text-[#67d4ff]" />
        <span className="font-mono text-sm text-slate-300">
          {uploading ? `uploading ${uploading}…` : 'drop files here or click to choose'}
        </span>
        <span className="font-mono text-[11px] text-slate-500">up to 50 MB each · anyone with the link can download</span>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="sr-only"
          disabled={!!uploading}
          onChange={(e) => void upload(e.target.files)}
        />
      </label>

      <section className={adminPanel}>
        <div className="border-b border-[#1793d1]/20 px-4 py-3">
          <span className={adminMonoLabel}>public files · {files.length}</span>
        </div>
        {files.length === 0 ? (
          <p className="px-4 py-6 font-mono text-sm text-slate-500">Nothing uploaded yet.</p>
        ) : (
          <ul className="divide-y divide-[#1793d1]/10">
            {files.map((f) => (
              <li key={f.path} className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-sm text-slate-200">{f.path}</p>
                  <p className="truncate font-mono text-[11px] text-slate-500">
                    {formatBytes(f.size)}
                    {f.createdAt ? ` · ${new Date(f.createdAt).toLocaleDateString()}` : ''}
                  </p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <button type="button" onClick={() => void copy(f.url)} className={`${adminButtonPrimary} flex items-center gap-1.5 px-3 py-1.5`}>
                    {copied === f.url ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                    {copied === f.url ? 'copied' : 'copy link'}
                  </button>
                  <a href={f.url} target="_blank" rel="noreferrer" className={`${adminButtonPrimary} flex items-center gap-1.5 px-3 py-1.5`}>
                    <ExternalLink className="h-3.5 w-3.5" /> open
                  </a>
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => remove(f)}
                    aria-label={`Delete ${f.path}`}
                    className="rounded-sm border border-red-500/30 px-2 py-1.5 text-red-400 hover:bg-red-500/10 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
