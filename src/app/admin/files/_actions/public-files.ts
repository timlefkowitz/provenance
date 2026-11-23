'use server';

import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';

import { requireAdminUser } from '~/lib/admin';

/** Public bucket for files anyone with the link can download (print shops, press kits). */
const BUCKET = 'public-files';

import { PUBLIC_FILE_MAX_BYTES, type PublicFile } from '../_helpers/public-file-limits';


/** "Sight Unseen — Catalog.pdf" → "sight-unseen-catalog.pdf" */
function slugifyFileName(fileName: string): string {
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot + 1).toLowerCase().replace(/[^a-z0-9]/g, '') : '';
  const slug =
    base
      .normalize('NFKD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 80) || 'file';
  return ext ? `${slug}.${ext}` : slug;
}

function publicUrl(path: string): string {
  const client = getSupabaseServerAdminClient();
  return client.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

export async function listPublicFiles(): Promise<PublicFile[]> {
  await requireAdminUser();
  const client = getSupabaseServerAdminClient();
  const storage = client.storage.from(BUCKET);

  const { data: root, error } = await storage.list('', { limit: 1000, sortBy: { column: 'created_at', order: 'desc' } });
  if (error) throw new Error(error.message);

  const files: PublicFile[] = [];
  const folders: string[] = [];

  for (const item of root ?? []) {
    // Folders come back without an id.
    if (!item.id) {
      folders.push(item.name);
      continue;
    }
    files.push(toPublicFile(item.name, item));
  }

  for (const folder of folders) {
    const { data } = await storage.list(folder, { limit: 1000 });
    for (const item of data ?? []) {
      if (item.id) files.push(toPublicFile(`${folder}/${item.name}`, item));
    }
  }

  return files.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

function toPublicFile(
  path: string,
  item: { name: string; created_at?: string | null; metadata?: Record<string, unknown> | null },
): PublicFile {
  return {
    path,
    name: item.name,
    size: Number(item.metadata?.size ?? 0),
    createdAt: item.created_at ?? null,
    url: publicUrl(path),
  };
}

/**
 * Hands the browser a one-time signed upload URL so the file goes straight to
 * storage — big PDFs would blow past Vercel's 4.5 MB server-action body limit.
 */
export async function createPublicFileUpload(input: {
  fileName: string;
  size: number;
}): Promise<{ path: string; token: string; url: string }> {
  await requireAdminUser();

  if (input.size > PUBLIC_FILE_MAX_BYTES) {
    throw new Error('File is over the 50 MB limit.');
  }

  const client = getSupabaseServerAdminClient();
  const storage = client.storage.from(BUCKET);

  // Keep the slug readable; add -2, -3… instead of overwriting an existing file.
  const wanted = slugifyFileName(input.fileName);
  const { data: existing } = await storage.list('', { limit: 1000, search: wanted.replace(/\.[^.]+$/, '') });
  const taken = new Set((existing ?? []).map((f) => f.name));
  let path = wanted;
  for (let n = 2; taken.has(path); n++) {
    path = wanted.replace(/(\.[^.]+)?$/, (ext) => `-${n}${ext}`);
  }

  const { data, error } = await storage.createSignedUploadUrl(path);
  if (error || !data) throw new Error(error?.message ?? 'Could not start upload.');

  return { path, token: data.token, url: publicUrl(path) };
}

export async function deletePublicFile(path: string): Promise<void> {
  await requireAdminUser();
  const client = getSupabaseServerAdminClient();
  const { error } = await client.storage.from(BUCKET).remove([path]);
  if (error) throw new Error(error.message);
}
