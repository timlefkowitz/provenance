import { cn } from '@kit/ui/utils';

import {
  isPhotoDerivedDimensions,
  photoDimensionsNote,
  PROVENANCE_GUESS_LABEL,
} from '~/lib/artwork-measure/suggest';

/**
 * Marks dimensions read from a photo rather than measured. Renders nothing for
 * measured, typed or legacy (null) dimensions.
 */
export function DimensionsGuessBadge({
  source,
  showNote = false,
  className,
}: {
  source: string | null | undefined;
  /** Also print the explanation next to the label (for print/certificates, where there is no hover). */
  showNote?: boolean;
  className?: string;
}) {
  if (!isPhotoDerivedDimensions(source)) return null;
  const note = photoDimensionsNote(source);

  return (
    <span className={cn('inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5', className)}>
      <span
        title={note ?? undefined}
        className="inline-flex items-center rounded-full border border-amber-500/50 bg-amber-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.08em] text-amber-900 print:border-amber-700 print:bg-transparent"
      >
        {PROVENANCE_GUESS_LABEL}
      </span>
      {showNote && note && <span className="text-[11px] italic text-amber-900/80">{note}</span>}
    </span>
  );
}
