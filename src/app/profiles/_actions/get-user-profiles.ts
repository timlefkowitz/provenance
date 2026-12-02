'use server';

import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { USER_ROLES, type UserRole } from '~/lib/user-roles';
import type { QuestionnaireEntry } from '~/lib/profile-questionnaire';

import { asUntyped } from '~/lib/supabase-untyped';
export type UserProfile = {
  id: string;
  user_id: string;
  role: UserRole;
  name: string;
  slug: string | null;
  picture_url: string | null;
  /** Wide banner on the public profile page */
  header_image_url?: string | null;
  /** Public profile page template id; null = default layout */
  template?: string | null;
  /** Team profiles: hide the public page and site from anyone outside the team */
  is_private?: boolean;
  /** Team profiles: new works filed under this profile start private */
  artworks_private_by_default?: boolean;
  /** When the institution setup step was first saved */
  setup_completed_at?: string | null;
  /** Institution/gallery accession numbering settings (read with readAccessionSettings) */
  accession_settings?: unknown;
  bio: string | null;
  medium: string | null;
  location: string | null;
  website: string | null;
  links: string[] | null;
  galleries: string[] | null;
  contact_email: string | null;
  phone: string | null;
  /** Owner opted in to showing `phone` publicly (default false) */
  show_phone?: boolean;
  established_year: number | null;
  is_active: boolean;
  /** false for a managed collection built on someone else's behalf (not yet handed off) */
  is_claimed?: boolean;
  managed_for_name?: string | null;
  managed_for_email?: string | null;
  created_at: string;
  updated_at: string;
  /** News/press: [{ title, url, publication_name?, date? }] */
  news_publications?: NewsPublication[];
  /** Public Q&A: [{ question, answer }] (artist / gallery / institution) */
  questionnaire?: QuestionnaireEntry[];
  /** Artist statement and museum-label details (artist only) */
  artist_statement?: string | null;
  birth_year?: number | null;
  birth_place?: string | null;
  nationality?: string | null;
  death_year?: number | null;
  // Artist CV (grants feature)
  artist_cv_json?: unknown;
  artist_cv_file_url?: string | null;
  artist_cv_file_path?: string | null;
  artist_cv_uploaded_at?: string | null;
  // Taco onboarding answers
  has_sold_work?: 'never' | 'occasionally' | 'regularly' | 'gallery_represented' | null;
  onboarding_answers?: Record<string, unknown> | null;
  onboarding_completed_at?: string | null;
};

export type NewsPublication = {
  title: string;
  url: string;
  publication_name?: string;
  date?: string;
};

/**
 * Get all profiles for the current user.
 * Excludes managed collections the user is building for someone else (see getManagedCollections).
 */
export async function getUserProfiles(userId: string): Promise<UserProfile[]> {
  const client = asUntyped(getSupabaseServerClient());

  const { data, error } = await client
    .from('user_profiles')
    .select('*')
    .eq('user_id', userId)
    .eq('is_claimed', true)
    .order('created_at', { ascending: true });

  if (error) {
    console.error('Error fetching user profiles:', error);
    return [];
  }

  return (data || []) as UserProfile[];
}

/**
 * Get a specific profile by user ID and role
 * For galleries, returns the first active profile (since multiple are allowed)
 * For artist/collector, returns the single profile
 */
export async function getUserProfileByRole(
  userId: string,
  role: UserRole
): Promise<UserProfile | null> {
  const client = asUntyped(getSupabaseServerClient());

  // For galleries, we can have multiple, so get the first one
  // For artist/collector, there should only be one
  const { data, error } = await client
    .from('user_profiles')
    .select('*')
    .eq('user_id', userId)
    .eq('role', role)
    .eq('is_active', true)
    .eq('is_claimed', true)
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  if (error) {
    console.error('Error fetching user profile:', error);
    return null;
  }

  return (data || null) as UserProfile | null;
}

/**
 * Collector profiles this user is building on someone else's behalf (is_claimed = false).
 */
export async function getManagedCollections(userId: string): Promise<UserProfile[]> {
  const client = asUntyped(getSupabaseServerClient());

  const { data, error } = await client
    .from('user_profiles')
    .select('*')
    .eq('user_id', userId)
    .eq('role', USER_ROLES.COLLECTOR)
    .eq('is_claimed', false)
    .eq('is_active', true)
    .order('created_at', { ascending: true });

  if (error) {
    console.error('[Profiles] getManagedCollections failed', error);
    return [];
  }

  return (data || []) as UserProfile[];
}

/**
 * Artist profiles this user manages for artists who aren't on Provenance yet
 * (user_id null, created_by_gallery_id = this user, managed_for_name set).
 */
export async function getManagedArtists(userId: string): Promise<UserProfile[]> {
  const client = asUntyped(getSupabaseServerClient());

  const { data, error } = await client
    .from('user_profiles')
    .select('*')
    .is('user_id', null)
    .eq('created_by_gallery_id', userId)
    .eq('role', USER_ROLES.ARTIST)
    .eq('is_claimed', false)
    .eq('is_active', true)
    .not('managed_for_name', 'is', null)
    .order('created_at', { ascending: true });

  if (error) {
    console.error('[Profiles] getManagedArtists failed', error);
    return [];
  }

  return (data || []) as UserProfile[];
}

/**
 * Get a specific profile by profile ID
 */
export async function getUserProfileById(
  profileId: string
): Promise<UserProfile | null> {
  const client = asUntyped(getSupabaseServerClient());

  const { data, error } = await client
    .from('user_profiles')
    .select('*')
    .eq('id', profileId)
    .eq('is_active', true)
    .single();

  if (error) {
    if (error.code === 'PGRST116') {
      // No profile found
      return null;
    }
    console.error('Error fetching profile by ID:', error);
    return null;
  }

  return data as UserProfile;
}

/**
 * True if this account may be shown in gallery mode (primary account role or an active gallery user_profile).
 * Used to ignore forged ?role=gallery on public profile URLs.
 */
export async function accountHasActiveGalleryProfile(
  userId: string,
  role: typeof USER_ROLES.GALLERY | typeof USER_ROLES.INSTITUTION = USER_ROLES.GALLERY,
): Promise<boolean> {
  const client = asUntyped(getSupabaseServerClient());

  const { data, error } = await client
    .from('user_profiles')
    .select('id')
    .eq('user_id', userId)
    .eq('role', role)
    .eq('is_active', true)
    .limit(1);

  if (error) {
    console.error('[Profiles] accountHasActiveGalleryProfile failed', error);
    return false;
  }

  return (data?.length ?? 0) > 0;
}

