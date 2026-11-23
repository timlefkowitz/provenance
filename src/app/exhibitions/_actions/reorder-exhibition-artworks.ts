'use server';

import { revalidatePath } from 'next/cache';
import { requireExhibitionManager } from '../_helpers/require-exhibition-manager';

/**
 * Save the show's order of works (exhibition_artworks.position). `orderedIds`
 * are the ids shown on the exhibition page, first to last. A Certificate of
 * Show folded into its artist's COA follows the COA.
 */
export async function reorderExhibitionArtworks(
  exhibitionId: string,
  orderedIds: string[],
): Promise<{ success: true } | { success: false; error: string }> {
  const guard = await requireExhibitionManager(exhibitionId);
  if (!guard.ok) return { success: false, error: guard.error };
  const { admin } = guard.ctx;

  const index = new Map(orderedIds.map((id, i) => [id, i]));
  const { data: links, error: linksError } = await admin
    .from('exhibition_artworks')
    .select('id, artwork_id, cos_artwork_id')
    .eq('exhibition_id', exhibitionId);
  if (linksError) {
    console.error('[Exhibitions] reorder: links fetch failed', linksError);
    return { success: false, error: 'Could not load the show’s works.' };
  }

  // The COS issued for a COA in this show sits right with it.
  const cosPosition = new Map<string, number>();
  for (const l of links ?? []) {
    const pos = index.get(l.artwork_id);
    if (pos !== undefined && l.cos_artwork_id) cosPosition.set(l.cos_artwork_id, pos);
  }

  const updates = (links ?? []).flatMap((l: { id: string; artwork_id: string }) => {
    const position = index.get(l.artwork_id) ?? cosPosition.get(l.artwork_id);
    return position === undefined ? [] : [{ id: l.id, position }];
  });

  const results = await Promise.all(
    updates.map((u) =>
      admin.from('exhibition_artworks').update({ position: u.position }).eq('id', u.id),
    ),
  );
  const failed = results.find((r) => r.error);
  if (failed?.error) {
    console.error('[Exhibitions] reorder: update failed', failed.error);
    return { success: false, error: 'Could not save the order. Try again.' };
  }

  console.log('[Exhibitions] reorder saved', { exhibitionId, count: updates.length });
  revalidatePath(`/exhibitions/${exhibitionId}`);
  return { success: true };
}
