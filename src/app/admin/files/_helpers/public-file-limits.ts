/** Supabase's project-wide upload cap; the public-files bucket can't go above it. */
export const PUBLIC_FILE_MAX_BYTES = 50 * 1024 * 1024;

export type PublicFile = {
  path: string;
  name: string;
  size: number;
  createdAt: string | null;
  url: string;
};

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
