import { readAcquisitionMethod } from '~/lib/acquisition';
import { normalizeAccessionNumber } from '~/lib/accession-number';

type AcquisitionFacts = {
  acquisition_type?: string | null;
  acquisition_date?: string | null;
  seller_name?: string | null;
  accession_number?: string | null;
};

/**
 * Copies an Operations acquisition's catalogue facts onto the work: method,
 * date, source and accession number. Only fills fields the work doesn't have
 * yet, so edits made on the work itself win. Best effort: never throws.
 */
export async function syncAcquisitionToArtwork(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  client: any,
  artworkId: string,
  facts: AcquisitionFacts,
): Promise<void> {
  try {
    const { data: art } = await client
      .from('artworks')
      .select('id, acquisition_method, acquisition_date, acquisition_source, accession_number')
      .eq('id', artworkId)
      .maybeSingle();
    if (!art) return;

    const patch: Record<string, unknown> = {};
    const method = readAcquisitionMethod(facts.acquisition_type);
    if (!art.acquisition_method && method) patch.acquisition_method = method;
    if (!art.acquisition_date && facts.acquisition_date) patch.acquisition_date = facts.acquisition_date;
    const source = facts.seller_name?.trim();
    if (!art.acquisition_source && source) patch.acquisition_source = source;
    if (Object.keys(patch).length > 0) {
      const { error } = await client.from('artworks').update(patch).eq('id', artworkId);
      if (error) console.error('[Operations/acquisitions] sync to artwork failed', error);
    }

    // Separately, so a taken accession number doesn't block the other fields.
    const accession = normalizeAccessionNumber(facts.accession_number);
    if (!art.accession_number && accession) {
      const { error } = await client
        .from('artworks')
        .update({ accession_number: accession })
        .eq('id', artworkId);
      if (error) {
        console.warn('[Operations/acquisitions] accession number not copied to artwork', {
          artworkId,
          code: error.code,
        });
      }
    }
    console.log('[Operations/acquisitions] synced to artwork', { artworkId, fields: Object.keys(patch) });
  } catch (err) {
    console.error('[Operations/acquisitions] sync to artwork threw', err);
  }
}
