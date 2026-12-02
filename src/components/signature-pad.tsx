'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import SignaturePadLib from 'signature_pad';
import { Button } from '@kit/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@kit/ui/tabs';
import { saveMySignature } from '~/app/profiles/_actions/signature';

type Props = {
  /** Called with the public URL once the signature is saved to the artist profile. */
  onSaved?: (url: string) => void;
  /** Currently saved signature, shown above the pad. */
  currentUrl?: string | null;
};

/**
 * Draw or upload a signature and save it to the artist's profile. The saved
 * signature is copied onto each Certificate of Authenticity when it is issued.
 */
export function SignaturePad({ onSaved, currentUrl }: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const padRef = useRef<SignaturePadLib | null>(null);
  const [isEmpty, setIsEmpty] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSavedUrl, setJustSavedUrl] = useState<string | null>(null);
  const savedUrl = justSavedUrl ?? currentUrl ?? null;
  const [tab, setTab] = useState<'draw' | 'upload'>('draw');

  // Size the canvas to its CSS box at device pixel ratio so strokes stay sharp.
  // Resizing wipes the canvas, so the pad is cleared to match.
  const sizeCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    const pad = padRef.current;
    if (!canvas || !pad) return;
    const ratio = Math.max(window.devicePixelRatio || 1, 1);
    canvas.width = canvas.offsetWidth * ratio;
    canvas.height = canvas.offsetHeight * ratio;
    canvas.getContext('2d')?.scale(ratio, ratio);
    pad.clear();
  }, []);

  const clear = () => {
    padRef.current?.clear();
    setIsEmpty(true);
  };

  useEffect(() => {
    if (tab !== 'draw' || !canvasRef.current) return;
    const pad = new SignaturePadLib(canvasRef.current, {
      penColor: '#111111',
      backgroundColor: 'rgba(0,0,0,0)',
      minWidth: 0.8,
      maxWidth: 2.6,
    });
    padRef.current = pad;
    const onEnd = () => setIsEmpty(pad.isEmpty());
    const onResize = () => {
      sizeCanvas();
      setIsEmpty(true);
    };
    pad.addEventListener('endStroke', onEnd);
    sizeCanvas();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      pad.removeEventListener('endStroke', onEnd);
      pad.off();
      padRef.current = null;
    };
  }, [tab, sizeCanvas]);

  async function upload(file: Blob, type: string) {
    setSaving(true);
    setError(null);
    const fd = new FormData();
    fd.append('file', new File([file], type === 'image/jpeg' ? 'signature.jpg' : 'signature.png', { type }));
    const res = await saveMySignature(fd);
    setSaving(false);
    if (res.error || !res.url) {
      setError(res.error ?? 'Could not save the signature.');
      return;
    }
    setJustSavedUrl(res.url);
    clear();
    onSaved?.(res.url);
  }

  async function saveDrawn() {
    const pad = padRef.current;
    if (!pad || pad.isEmpty()) return;
    const blob = await (await fetch(pad.toDataURL('image/png'))).blob();
    await upload(blob, 'image/png');
  }

  return (
    <div className="space-y-3">
      {savedUrl ? (
        <div className="rounded-md border bg-white p-3">
          <p className="text-muted-foreground mb-1 text-xs">Saved signature</p>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={savedUrl} alt="Saved signature" className="h-16 w-auto object-contain" />
        </div>
      ) : null}

      <Tabs value={tab} onValueChange={(v) => setTab(v as 'draw' | 'upload')}>
        <TabsList>
          <TabsTrigger value="draw">Draw</TabsTrigger>
          <TabsTrigger value="upload">Upload</TabsTrigger>
        </TabsList>

        <TabsContent value="draw" className="space-y-2">
          <canvas
            ref={canvasRef}
            className="h-40 w-full touch-none rounded-md border border-dashed bg-white"
            aria-label="Signature drawing area"
          />
          <div className="flex gap-2">
            <Button type="button" variant="outline" size="sm" onClick={clear} disabled={saving}>
              Clear
            </Button>
            <Button type="button" size="sm" onClick={saveDrawn} disabled={isEmpty || saving}>
              {saving ? 'Saving…' : savedUrl ? 'Replace signature' : 'Save signature'}
            </Button>
          </div>
        </TabsContent>

        <TabsContent value="upload" className="space-y-2">
          <p className="text-muted-foreground text-xs">
            A scan or photo of your signature on white paper, PNG or JPG, under 2 MB.
          </p>
          <input
            type="file"
            accept="image/png,image/jpeg"
            disabled={saving}
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f, f.type);
              e.target.value = '';
            }}
          />
        </TabsContent>
      </Tabs>

      {error ? <p className="text-destructive text-sm">{error}</p> : null}
    </div>
  );
}
