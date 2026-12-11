import { asUntyped } from '~/lib/supabase-untyped';
import { redirect } from 'next/navigation';
import { getSupabaseServerClient } from '@kit/supabase/server-client';
import { EditProvenanceForm } from './_components/edit-provenance-form';
import { getSupabaseServerAdminClient } from '@kit/supabase/server-admin-client';
import { cosApprovingArtistId } from '~/lib/certificate-claims/cos-approval';
import { canEditGalleryArtworks } from '~/app/profiles/_actions/gallery-members';
import { canActForAccount } from '~/lib/operations/operations-access';
import { EditorialPageHeader } from '~/components/editorial-form';
import { getArtworkExhibition } from '../../[id]/certificate/_actions/get-artwork-exhibition';
import { ShopListingCard } from './_components/shop-listing-card';
import { getConnectAccount } from '~/lib/stripe-connect';
import { platformFeePercent } from '~/lib/payouts/earnings-math';

export const metadata = {
  title: 'Edit Provenance | Provenance',
};

export default async function EditProvenancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const client = getSupabaseServerClient();
  const { data: { user } } = await client.auth.getUser();

  if (!user) {
    redirect('/auth/sign-in');
  }

  // The holder, or a member of the gallery team it's filed under, can edit.
  const { data: artwork, error } = await asUntyped(client)
    .from('artworks')
    .select('*')
    .eq('id', id)
    .single();

  if (
    error ||
    !artwork ||
    !(await canEditGalleryArtworks(user.id, {
      account_id: artwork.account_id,
      gallery_profile_id: artwork.gallery_profile_id ?? undefined,
    }))
  ) {
    redirect('/artworks');
  }
  const isHolder = artwork.account_id === user.id;
  // The holder's gallery / institution team can list it too; the sale still
  // pays out to the holder's shop.
  const canList = isHolder || (await canActForAccount(user.id, artwork.account_id));
  let sellerName: string | null = null;
  if (canList && !isHolder) {
    const { data: seller } = await asUntyped(getSupabaseServerAdminClient())
      .from('accounts')
      .select('name')
      .eq('id', artwork.account_id)
      .maybeSingle();
    sellerName = (seller?.name as string | undefined) || 'the gallery';
  }
  // Filed under a gallery someone else owns: the holder is on its team.
  let teamGalleryName: string | null = null;
  if (isHolder && artwork.gallery_profile_id) {
    const { data: gallery } = await asUntyped(getSupabaseServerAdminClient())
      .from('user_profiles')
      .select('user_id, name')
      .eq('id', artwork.gallery_profile_id)
      .maybeSingle();
    if (gallery && gallery.user_id !== user.id) {
      teamGalleryName = (gallery.name as string | null) || 'the gallery';
    }
  }

  // Get current exhibition for this artwork
  const [currentExhibition, connectAccount] = await Promise.all([
    getArtworkExhibition(id),
    getConnectAccount(artwork.account_id),
  ]);

  // A Certificate of Show issued from an artist's CoA: the artist is told about
  // changes and can add them to their CoA.
  const approvingArtistId = cosApprovingArtistId(artwork);
  let approverName: string | null = null;
  if (approvingArtistId && approvingArtistId !== user.id) {
    const { data: artist } = await asUntyped(getSupabaseServerAdminClient())
      .from('accounts')
      .select('name')
      .eq('id', approvingArtistId)
      .maybeSingle();
    approverName = (artist?.name as string | undefined) || artwork.artist_name || 'the artist';
  }

  return (
    <div className="container mx-auto px-4 py-8 max-w-3xl">
      <EditorialPageHeader
        eyebrow="Certificate / Edit"
        title="Edit artwork"
        description={<>Update the details and provenance for <span className="text-editorial-ink">“{artwork.title}”</span>.</>}
      />

      {canList && (
      <ShopListingCard
        artworkId={artwork.id}
        sellerName={sellerName}
        teamGalleryName={teamGalleryName}
        shopOpen={!!connectAccount}
        sold={!!artwork.sold_at || !!artwork.is_sold}
        initialForSale={!!artwork.for_sale}
        initialPrice={artwork.sale_price != null ? Number(artwork.sale_price) : null}
        feePercent={platformFeePercent()}
      />
      )}

      <EditProvenanceForm 
        artwork={artwork} 
        currentExhibitionId={currentExhibition?.id || null}
        approverName={approverName}
      />
    </div>
  );
}

