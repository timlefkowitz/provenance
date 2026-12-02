'use server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { assertAllowedFile } from '~/lib/file-signature';
import { asUntyped } from '~/lib/supabase-untyped';
import { logger } from '~/lib/logger';
import {
  getArtistSignatureForUser,
  MAX_SIGNATURE_BYTES,
  SIGNATURES_BUCKET,
  signaturePublicUrl,
} from '~/lib/signatures';

type SignatureState = { url: string | null; name: string | null; hasArtistProfile: boolean };

async function currentUserId(): Promise<string | null> {
  const { data } = await getSupabaseServerClient().auth.getUser();
  return data.user?.id ?? null;
}

/** The signed-in user's saved signature (from their artist profile). */
export async function getMySignature(): Promise<SignatureState> {
  const userId = await currentUserId();
  if (!userId) return { url: null, name: null, hasArtistProfile: false };
  const sig = await getArtistSignatureForUser(userId);
  return {
    url: signaturePublicUrl(sig.signaturePath),
    name: sig.name,
    hasArtistProfile: !!sig.profileId,
  };
}

/**
 * Saves a drawn (PNG) or uploaded (PNG/JPG) signature to the user's artist
 * profile. Each save writes a new file, so COAs already signed keep theirs.
 */
export async function saveMySignature(
  formData: FormData,
): Promise<{ url: string | null; error: string | null }> {
  const userId = await currentUserId();
  if (!userId) return { url: null, error: 'You must be signed in.' };

  const file = formData.get('file');
  if (!(file instanceof File)) return { url: null, error: 'No signature provided.' };
  if (file.size > MAX_SIGNATURE_BYTES) return { url: null, error: 'Signature image must be under 2 MB.' };
  if (file.type !== 'image/png' && file.type !== 'image/jpeg') {
    return { url: null, error: 'Signature must be a PNG or JPG image.' };
  }
  const check = await assertAllowedFile(file, 'image');
  if (!check.ok) return { url: null, error: check.error };

  const sig = await getArtistSignatureForUser(userId);
  if (!sig.profileId) {
    return { url: null, error: 'Create an artist profile before adding a signature.' };
  }

  const ext = file.type === 'image/jpeg' ? 'jpg' : 'png';
  const path = `profiles/${sig.profileId}/${Date.now()}.${ext}`;
  const admin = getSupabaseServerAdminClient();
  const { error: uploadError } = await admin.storage
    .from(SIGNATURES_BUCKET)
    .upload(path, file, { contentType: file.type, upsert: false });
  if (uploadError) {
    logger.error('signature_upload_failed', { userId, error: uploadError });
    return { url: null, error: 'Could not save the signature. Please try again.' };
  }

  const { error: updateError } = await asUntyped(admin)
    .from('user_profiles')
    .update({ signature_path: path })
    .eq('id', sig.profileId)
    .eq('user_id', userId);
  if (updateError) {
    logger.error('signature_profile_update_failed', { userId, error: updateError });
    return { url: null, error: 'Could not save the signature. Please try again.' };
  }

  console.log('[Signatures] saved profile signature', { profileId: sig.profileId, path });
  return { url: signaturePublicUrl(path), error: null };
}
