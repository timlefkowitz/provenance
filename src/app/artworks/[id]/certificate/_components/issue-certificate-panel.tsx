'use client';

import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { BadgeCheck, PenLine } from 'lucide-react';
import { Button } from '@kit/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@kit/ui/dialog';
import { toast } from '@kit/ui/sonner';
import { SignaturePad } from '~/components/signature-pad';
import { issueCertificate, signCertificate } from '../_actions/issue-certificate';

type Props = {
  artworkId: string;
  /** Certificate this viewer may add to a provenance record. */
  issuable: 'show' | 'authenticity' | null;
  /** Viewer is the artist of an unsigned Certificate of Authenticity. */
  canSign: boolean;
};

/**
 * Owner controls on a provenance record or unsigned COA: add a Certificate of
 * Show / Authenticity, or sign a COA. A COA needs the artist's saved
 * signature, so the signature pad opens first when there isn't one.
 */
export function IssueCertificatePanel({ artworkId, issuable, canSign }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [signatureOpen, setSignatureOpen] = useState(false);

  if (!issuable && !canSign) return null;

  const label =
    issuable === 'show'
      ? 'Add Certificate of Show'
      : issuable === 'authenticity'
        ? 'Add Certificate of Authenticity'
        : 'Sign this certificate';

  function run() {
    startTransition(async () => {
      const res = issuable ? await issueCertificate(artworkId, issuable) : await signCertificate(artworkId);
      if (res.needsSignature) {
        setSignatureOpen(true);
        return;
      }
      if (!res.success) {
        toast.error(res.error ?? 'Something went wrong.');
        return;
      }
      toast.success(issuable ? 'Certificate issued.' : 'Certificate signed.');
      setSignatureOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="mb-8 rounded-lg border border-wine/20 bg-parchment/50 p-4 sm:p-5 print:hidden">
      <p className="font-serif text-sm text-ink/75">
        {issuable === 'show'
          ? 'This is a provenance record. Add a Certificate of Show when you are ready to certify the work was exhibited by you.'
          : issuable === 'authenticity'
            ? 'This is a provenance record. Add a signed Certificate of Authenticity to certify the work as yours.'
            : 'This Certificate of Authenticity has no signature yet.'}
      </p>
      <Button type="button" className="mt-3" onClick={run} disabled={pending}>
        {issuable ? <BadgeCheck className="mr-2 h-4 w-4" /> : <PenLine className="mr-2 h-4 w-4" />}
        {pending ? 'Working…' : label}
      </Button>

      <Dialog open={signatureOpen} onOpenChange={setSignatureOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Add your signature</DialogTitle>
            <DialogDescription>
              Your signature is saved to your artist profile and placed on each Certificate of
              Authenticity you issue. Changing it later doesn&apos;t alter certificates already signed.
            </DialogDescription>
          </DialogHeader>
          <SignaturePad onSaved={() => run()} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
