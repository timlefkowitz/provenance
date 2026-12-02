'use client';

import { useState, useTransition, useEffect } from 'react';
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@kit/ui/dialog';
import { EditorialDialogContent } from '~/components/editorial-dialog';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { Textarea } from '@kit/ui/textarea';
import { toast } from '@kit/ui/sonner';
import { useCurrentUser } from '~/hooks/use-current-user';
import { useSupabase } from '@kit/supabase/hooks/use-supabase';
import { getUserRole, USER_ROLES } from '~/lib/user-roles';
import { createProvenanceUpdateRequest } from '../../_actions/create-provenance-update-request';
import type { Artwork } from './certificate-of-authenticity';
import { DimensionsInput } from '~/components/dimensions-input';

export function RequestUpdateDialog({
  artwork,
  exhibitionId,
  triggerLabel = 'Request Update',
  onSubmitted,
  approverName,
}: {
  artwork: Artwork;
  /** Set when a curator suggests the change from an exhibition's curator view. */
  exhibitionId?: string;
  triggerLabel?: string;
  onSubmitted?: () => void;
  /**
   * Set when the change is the holder's own edit to a Certificate of Show and
   * goes to the artist for approval instead of to the holder.
   */
  approverName?: string;
}) {
  const approver = approverName ? `${approverName} (the artist)` : 'The certificate owner';
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const user = useCurrentUser();
  const client = useSupabase();
  const [canRequestOwnership, setCanRequestOwnership] = useState(false);
  const [requestType, setRequestType] = useState<'provenance_update' | 'ownership_request'>('provenance_update');
  const [formData, setFormData] = useState({
    title: artwork.title || '',
    description: artwork.description || '',
    artist_name: artwork.artist_name || '',
    medium: artwork.medium || '',
    dimensions: artwork.dimensions || '',
    creation_date: artwork.creation_date ? new Date(artwork.creation_date).toISOString().split('T')[0] : '',
    former_owners: artwork.former_owners || '',
    auction_history: artwork.auction_history || '',
    exhibition_history: artwork.exhibition_history || '',
    historic_context: artwork.historic_context || '',
    celebrity_notes: artwork.celebrity_notes || '',
    value: artwork.value || '',
    edition: artwork.edition || '',
    production_location: artwork.production_location || '',
    owned_by: artwork.owned_by || '',
    sold_by: artwork.sold_by || '',
    request_message: '',
  });

  // Check if user can request ownership (artist with matching name)
  useEffect(() => {
    async function checkOwnershipRequestEligibility() {
      if (!user.data || !artwork.artist_name) {
        setCanRequestOwnership(false);
        return;
      }

      try {
        const { data: account } = await client
          .from('accounts')
          .select('id, name, public_data')
          .eq('id', user.data.id)
          .single();

        if (!account) {
          setCanRequestOwnership(false);
          return;
        }

        const userRole = getUserRole(account.public_data as Record<string, unknown>);
        const nameMatches = account.name.toLowerCase() === artwork.artist_name!.toLowerCase();

        setCanRequestOwnership(userRole === USER_ROLES.ARTIST && nameMatches);
      } catch (error) {
        console.error('Error checking ownership eligibility:', error);
        setCanRequestOwnership(false);
      }
    }

    checkOwnershipRequestEligibility();
  }, [user.data, artwork.artist_name]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    
    startTransition(async () => {
      try {
        // For ownership requests, we don't need to check for changes
        if (requestType === 'ownership_request') {
          const result = await createProvenanceUpdateRequest(
            artwork.id,
            {}, // Empty update fields for ownership requests
            formData.request_message || undefined,
            'ownership_request',
          );

          if (result.error) {
            toast.error(result.error);
          } else {
            toast.success('Ownership request submitted. The certificate owner will be notified.');
            setOpen(false);
            setRequestType('provenance_update');
            setFormData({
              ...formData,
              request_message: '',
            });
          }
          return;
        }

        // For provenance updates, build update fields object (only include fields that have changed)
        const updateFields: Record<string, unknown> = {};
        
        if (formData.title !== (artwork.title || '')) updateFields.title = formData.title;
        if (formData.description !== (artwork.description || '')) updateFields.description = formData.description;
        if (formData.artist_name !== (artwork.artist_name || '')) updateFields.artist_name = formData.artist_name;
        if (formData.medium !== (artwork.medium || '')) updateFields.medium = formData.medium;
        if (formData.dimensions !== (artwork.dimensions || '')) updateFields.dimensions = formData.dimensions;
        if (formData.creation_date && formData.creation_date !== (artwork.creation_date ? new Date(artwork.creation_date).toISOString().split('T')[0] : '')) {
          updateFields.creation_date = formData.creation_date;
        }
        if (formData.former_owners !== (artwork.former_owners || '')) updateFields.former_owners = formData.former_owners;
        if (formData.auction_history !== (artwork.auction_history || '')) updateFields.auction_history = formData.auction_history;
        if (formData.exhibition_history !== (artwork.exhibition_history || '')) updateFields.exhibition_history = formData.exhibition_history;
        if (formData.historic_context !== (artwork.historic_context || '')) updateFields.historic_context = formData.historic_context;
        if (formData.celebrity_notes !== (artwork.celebrity_notes || '')) updateFields.celebrity_notes = formData.celebrity_notes;
        if (formData.value !== (artwork.value || '')) updateFields.value = formData.value;
        if (formData.edition !== (artwork.edition || '')) updateFields.edition = formData.edition;
        if (formData.production_location !== (artwork.production_location || '')) updateFields.production_location = formData.production_location;
        if (formData.owned_by !== (artwork.owned_by || '')) updateFields.owned_by = formData.owned_by;
        if (formData.sold_by !== (artwork.sold_by || '')) updateFields.sold_by = formData.sold_by;

        if (Object.keys(updateFields).length === 0) {
          toast.error('Please make at least one change to request an update');
          return;
        }

        const result = await createProvenanceUpdateRequest(
          artwork.id,
          updateFields,
          formData.request_message || undefined,
          'provenance_update',
          exhibitionId ? { exhibitionId } : undefined,
        );

        if (result.error) {
          toast.error(result.error);
        } else {
          toast.success(
            approverName
              ? `Changes sent to ${approverName} to approve. They apply once approved.`
              : 'Update request submitted. The certificate owner will be notified.',
          );
          setOpen(false);
          setRequestType('provenance_update');
          onSubmitted?.();
          // Reset form
          setFormData({
            ...formData,
            request_message: '',
          });
        }
      } catch (error) {
        console.error('Error submitting update request:', error);
        toast.error('Failed to submit update request');
      }
    });
  };

  return (
    <div className="flex gap-2 justify-center">
      <Dialog open={open} onOpenChange={setOpen}>
        {canRequestOwnership && !approverName && (
          <DialogTrigger asChild>
            <Button
              variant="default"
              size="sm"
              className="font-serif text-xs sm:text-sm bg-wine text-parchment hover:bg-wine/90"
              onClick={() => setRequestType('ownership_request')}
            >
              Request Ownership
            </Button>
          </DialogTrigger>
        )}
        <DialogTrigger asChild>
          <Button
            variant="outline"
            size="sm"
            className="font-serif text-xs sm:text-sm"
            onClick={() => setRequestType('provenance_update')}
          >
            {triggerLabel}
          </Button>
        </DialogTrigger>
        <EditorialDialogContent className={requestType === 'ownership_request' ? 'sm:max-w-lg font-serif' : 'sm:max-w-2xl max-h-[90vh] overflow-y-auto font-serif'}>
          <DialogHeader>
            <DialogTitle className="font-display text-wine">
              {requestType === 'ownership_request'
                ? 'Request Ownership'
                : approverName
                  ? 'Edit Certificate of Show'
                  : 'Request Provenance Update'}
            </DialogTitle>
            <DialogDescription>
              {requestType === 'ownership_request' 
                ? `Request ownership of "${artwork.title}". Since your name matches the artist name, you can request to become the owner of this artwork. The current owner will review your request.`
                : approverName
                  ? `Changes to the Certificate of Show for "${artwork.title}" need the artist's approval. ${approver} will be asked to approve them; they apply once approved.`
                  : `Suggest updates to the provenance information for "${artwork.title}". The certificate owner will review your request.`}
            </DialogDescription>
          </DialogHeader>
          {requestType === 'ownership_request' ? (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="ownership_message">Message (Optional)</Label>
                <Textarea
                  id="ownership_message"
                  value={formData.request_message}
                  onChange={(e) => setFormData({ ...formData, request_message: e.target.value })}
                  placeholder="Explain why you're requesting ownership..."
                  rows={4}
                  className="font-serif"
                />
              </div>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    setRequestType('provenance_update');
                  }}
                  disabled={pending}
                  className="font-serif"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={pending}
                  className="bg-wine text-parchment hover:bg-wine/90 font-serif"
                >
                  {pending ? 'Submitting...' : 'Submit Request'}
                </Button>
              </DialogFooter>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <Label htmlFor="request_message">Message (Optional)</Label>
                <Textarea
                  id="request_message"
                  value={formData.request_message}
                  onChange={(e) => setFormData({ ...formData, request_message: e.target.value })}
                  placeholder="Explain why you're requesting these updates..."
                  rows={3}
                  className="font-serif"
                />
              </div>

              <div className="space-y-4 border-t pt-4">
                <h3 className="font-display text-wine font-semibold">Proposed Changes</h3>
                
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <Label htmlFor="title">Title</Label>
                    <Input
                      id="title"
                      value={formData.title}
                      onChange={(e) => setFormData({ ...formData, title: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="artist_name">Artist Name</Label>
                    <Input
                      id="artist_name"
                      value={formData.artist_name}
                      onChange={(e) => setFormData({ ...formData, artist_name: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="medium">Medium</Label>
                    <Input
                      id="medium"
                      value={formData.medium}
                      onChange={(e) => setFormData({ ...formData, medium: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="dimensions">Dimensions</Label>
                    <DimensionsInput
                      id="dimensions"
                      value={formData.dimensions}
                      onChange={(dimensions) => setFormData((prev) => ({ ...prev, dimensions }))}
                      inputClassName="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="creation_date">Creation Date</Label>
                    <Input
                      id="creation_date"
                      type="date"
                      value={formData.creation_date}
                      onChange={(e) => setFormData({ ...formData, creation_date: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="edition">Edition</Label>
                    <Input
                      id="edition"
                      value={formData.edition}
                      onChange={(e) => setFormData({ ...formData, edition: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="production_location">Production Location</Label>
                    <Input
                      id="production_location"
                      value={formData.production_location}
                      onChange={(e) => setFormData({ ...formData, production_location: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="value">Value</Label>
                    <Input
                      id="value"
                      value={formData.value}
                      onChange={(e) => setFormData({ ...formData, value: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="owned_by">Owned By</Label>
                    <Input
                      id="owned_by"
                      value={formData.owned_by}
                      onChange={(e) => setFormData({ ...formData, owned_by: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                  <div>
                    <Label htmlFor="sold_by">Sold By</Label>
                    <Input
                      id="sold_by"
                      value={formData.sold_by}
                      onChange={(e) => setFormData({ ...formData, sold_by: e.target.value })}
                      className="font-serif"
                    />
                  </div>
                </div>

                <div>
                  <Label htmlFor="description">Description</Label>
                  <Textarea
                    id="description"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    rows={3}
                    className="font-serif"
                  />
                </div>

                <div>
                  <Label htmlFor="former_owners">Former Owners</Label>
                  <Textarea
                    id="former_owners"
                    value={formData.former_owners}
                    onChange={(e) => setFormData({ ...formData, former_owners: e.target.value })}
                    rows={2}
                    className="font-serif"
                  />
                </div>

                <div>
                  <Label htmlFor="auction_history">Auction History</Label>
                  <Textarea
                    id="auction_history"
                    value={formData.auction_history}
                    onChange={(e) => setFormData({ ...formData, auction_history: e.target.value })}
                    rows={2}
                    className="font-serif"
                  />
                </div>

                <div>
                  <Label htmlFor="exhibition_history">Exhibition History</Label>
                  <Textarea
                    id="exhibition_history"
                    value={formData.exhibition_history}
                    onChange={(e) => setFormData({ ...formData, exhibition_history: e.target.value })}
                    rows={2}
                    className="font-serif"
                  />
                </div>

                <div>
                  <Label htmlFor="historic_context">Historic Context</Label>
                  <Textarea
                    id="historic_context"
                    value={formData.historic_context}
                    onChange={(e) => setFormData({ ...formData, historic_context: e.target.value })}
                    rows={2}
                    className="font-serif"
                  />
                </div>

                <div>
                  <Label htmlFor="celebrity_notes">Celebrity Notes</Label>
                  <Textarea
                    id="celebrity_notes"
                    value={formData.celebrity_notes}
                    onChange={(e) => setFormData({ ...formData, celebrity_notes: e.target.value })}
                    rows={2}
                    className="font-serif"
                  />
                </div>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    setOpen(false);
                    setRequestType('provenance_update');
                  }}
                  disabled={pending}
                  className="font-serif"
                >
                  Cancel
                </Button>
                <Button
                  type="submit"
                  disabled={pending}
                  className="bg-wine text-parchment hover:bg-wine/90 font-serif"
                >
                  {pending ? 'Submitting...' : 'Submit Request'}
                </Button>
              </DialogFooter>
            </form>
          )}
        </EditorialDialogContent>
      </Dialog>
    </div>
  );
}
