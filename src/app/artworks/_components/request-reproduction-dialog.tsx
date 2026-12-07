'use client';

import { useState, useTransition } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@kit/ui/dialog';
import { Button } from '@kit/ui/button';
import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { Textarea } from '@kit/ui/textarea';
import { submitArtworkInquiry } from '~/app/_sites/_actions/submit-artwork-inquiry';
import { REPRODUCTION_USES, reproductionUseLabel } from '~/lib/rights';

/**
 * Lets anyone ask the copyright holder for permission to reproduce a work.
 * The request lands in the holder's inquiries with the terms a license needs.
 */
export function RequestReproductionDialog({
  artworkId,
  artworkTitle,
  holderName,
  triggerClassName,
  triggerStyle,
}: {
  artworkId: string;
  artworkTitle: string;
  /** Who will receive the request, e.g. the artist. */
  holderName?: string | null;
  triggerClassName?: string;
  triggerStyle?: React.CSSProperties;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [organization, setOrganization] = useState('');
  const [use, setUse] = useState('');
  const [quantity, setQuantity] = useState('');
  const [timeframe, setTimeframe] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    if (!next) {
      setError(null);
      if (sent) {
        setSent(false);
        setUse('');
        setQuantity('');
        setTimeframe('');
        setMessage('');
      }
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await submitArtworkInquiry({
        artworkId,
        ownerAccountId: '',
        name,
        email,
        message,
        kind: 'reproduction',
        reproduction: { use, organization, quantity, timeframe },
      });
      if (result.success) setSent(true);
      else setError(result.error);
    });
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogTrigger asChild>
        <button
          type="button"
          className={triggerClassName ?? 'font-serif text-sm text-wine underline underline-offset-4 hover:text-wine/80'}
          style={triggerStyle}
        >
          Request reproduction rights
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="font-display">Request reproduction rights</DialogTitle>
          <DialogDescription className="font-serif">
            Ask {holderName?.trim() || 'the copyright holder'} for permission to reproduce &ldquo;{artworkTitle}&rdquo;.
            Nothing is licensed until they agree in writing.
          </DialogDescription>
        </DialogHeader>

        {sent ? (
          <div className="space-y-4">
            <p className="font-serif text-sm text-ink/80">
              Request sent. {holderName?.trim() || 'The holder'} will reply to {email}.
            </p>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                Close
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="repro-name">Your name</Label>
                <Input id="repro-name" value={name} onChange={(e) => setName(e.target.value)} required />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="repro-email">Email</Label>
                <Input
                  id="repro-email"
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repro-org">Organization or publication</Label>
              <Input
                id="repro-org"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                placeholder="Optional"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repro-use">How will you use the image?</Label>
              <select
                id="repro-use"
                value={use}
                onChange={(e) => setUse(e.target.value)}
                required
                className="border-input bg-background w-full rounded-md border px-3 py-2 font-serif text-sm"
              >
                <option value="" disabled>
                  Choose a use
                </option>
                {REPRODUCTION_USES.map((u) => (
                  <option key={u} value={u}>
                    {reproductionUseLabel(u)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="repro-qty">Print run or audience</Label>
                <Input
                  id="repro-qty"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  placeholder="e.g. 2,000 copies"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="repro-when">When</Label>
                <Input
                  id="repro-when"
                  value={timeframe}
                  onChange={(e) => setTimeframe(e.target.value)}
                  placeholder="e.g. Spring 2027, one year"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="repro-msg">Details</Label>
              <Textarea
                id="repro-msg"
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={3}
                placeholder="Where it will appear, territory, any cropping or changes"
              />
            </div>
            {error && <p className="font-serif text-sm text-red-700">{error}</p>}
            <DialogFooter>
              <Button type="submit" disabled={pending}>
                {pending ? 'Sending…' : 'Send request'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
