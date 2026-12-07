'use server';

import { asUntyped } from '~/lib/supabase-untyped';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { revalidatePath } from 'next/cache';
import { canManageExhibition } from '~/app/profiles/_actions/gallery-members';

export async function addArtistToExhibition(exhibitionId: string, artistAccountId: string) {
  const client = getSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();

  if (!user) {
    throw new Error('Unauthorized');
  }

  // Owner or any gallery team member
  const { data: exhibition } = await asUntyped(client)
    .from('exhibitions')
    .select('gallery_id')
    .eq('id', exhibitionId)
    .single();

  if (!exhibition || !(await canManageExhibition(user.id, exhibition.gallery_id))) {
    throw new Error('Exhibition not found or access denied');
  }

  // Add artist to exhibition
  const { error } = await asUntyped(client)
    .from('exhibition_artists')
    .insert({
      exhibition_id: exhibitionId,
      artist_account_id: artistAccountId,
    });

  if (error) {
    // Ignore duplicate key errors
    if (error.code !== '23505') {
      console.error('Error adding artist to exhibition:', error);
      throw new Error('Failed to add artist to exhibition');
    }
  }

  revalidatePath('/exhibitions');
  revalidatePath(`/artists/${user.id}`);

  return { success: true };
}

export async function removeArtistFromExhibition(exhibitionId: string, artistAccountId: string) {
  const client = getSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();

  if (!user) {
    throw new Error('Unauthorized');
  }

  // Owner or any gallery team member
  const { data: exhibition } = await asUntyped(client)
    .from('exhibitions')
    .select('gallery_id')
    .eq('id', exhibitionId)
    .single();

  if (!exhibition || !(await canManageExhibition(user.id, exhibition.gallery_id))) {
    throw new Error('Exhibition not found or access denied');
  }

  // Remove artist from exhibition
  const { error } = await asUntyped(client)
    .from('exhibition_artists')
    .delete()
    .eq('exhibition_id', exhibitionId)
    .eq('artist_account_id', artistAccountId);

  if (error) {
    console.error('Error removing artist from exhibition:', error);
    throw new Error('Failed to remove artist from exhibition');
  }

  revalidatePath('/exhibitions');
  revalidatePath(`/artists/${user.id}`);

  return { success: true };
}

