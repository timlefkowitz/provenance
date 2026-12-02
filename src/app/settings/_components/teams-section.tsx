'use client';

import { useState } from 'react';
import { cn } from '@kit/ui/utils';
import { Building2, Landmark } from 'lucide-react';
import { GalleryMembersManager } from '~/app/profiles/_components/gallery-members-manager';
import type { UserProfile } from '~/app/profiles/_actions/get-user-profiles';
import { USER_ROLES } from '~/lib/user-roles';

type Props = {
  /** Gallery and institution profiles the user owns or is on the team of */
  teamProfiles: UserProfile[];
  userId: string;
};

function entityLabelFor(profile: UserProfile): 'gallery' | 'institution' {
  return profile.role === USER_ROLES.INSTITUTION ? 'institution' : 'gallery';
}

export function TeamsSection({ teamProfiles, userId }: Props) {
  const [selectedId, setSelectedId] = useState(teamProfiles[0]?.id ?? '');

  if (teamProfiles.length === 0) return null;

  const selected =
    teamProfiles.find((p) => p.id === selectedId) ?? teamProfiles[0]!;
  const hasInstitution = teamProfiles.some(
    (p) => p.role === USER_ROLES.INSTITUTION,
  );
  const hasGallery = teamProfiles.some((p) => p.role === USER_ROLES.GALLERY);
  const orgWord =
    hasInstitution && hasGallery
      ? 'galleries and institutions'
      : hasInstitution
        ? 'institutions'
        : 'galleries';

  return (
    <section id="teams" className="scroll-mt-28 space-y-6">
      <div>
        <h2 className="text-2xl font-display font-bold text-wine">Teams</h2>
        <p className="text-ink/60 font-serif text-sm mt-1">
          Manage the team members who can manage collections, post Certificates
          of Show, and manage exhibitions for your {orgWord}.
        </p>
      </div>

      {teamProfiles.length > 1 && (
        <div
          role="tablist"
          aria-label="Choose a team"
          className="flex flex-wrap gap-2"
        >
          {teamProfiles.map((profile) => {
            const active = profile.id === selected.id;
            const Icon =
              profile.role === USER_ROLES.INSTITUTION ? Landmark : Building2;
            return (
              <button
                key={profile.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedId(profile.id)}
                className={cn(
                  'flex items-center gap-2 rounded-full border px-4 py-1.5 text-sm font-serif transition-colors',
                  active
                    ? 'border-wine bg-wine text-parchment'
                    : 'border-wine/30 text-wine hover:bg-wine/5',
                )}
              >
                <Icon className="h-4 w-4" />
                <span>{profile.name || `Untitled ${entityLabelFor(profile)}`}</span>
                <span
                  className={cn(
                    'text-xs capitalize',
                    active ? 'text-parchment/70' : 'text-ink/40',
                  )}
                >
                  {entityLabelFor(profile)}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="space-y-2">
        <h3 className="text-lg font-display text-wine">
          {selected.name || `Untitled ${entityLabelFor(selected)}`}
        </h3>
        <GalleryMembersManager
          key={selected.id}
          galleryProfileId={selected.id}
          userId={userId}
          entityLabel={entityLabelFor(selected)}
        />
      </div>
    </section>
  );
}
