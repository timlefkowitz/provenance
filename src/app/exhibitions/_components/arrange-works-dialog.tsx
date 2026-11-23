'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { restrictToVerticalAxis } from '@dnd-kit/modifiers';
import { CSS } from '@dnd-kit/utilities';
import { ArrowDown, ArrowUp, ArrowUpDown, GripVertical, Image as ImageIcon, Loader2 } from 'lucide-react';
import { Button } from '@kit/ui/button';
import { Dialog, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@kit/ui/dialog';
import { toast } from '@kit/ui/sonner';
import { EditorialDialogContent } from '~/components/editorial-dialog';
import { reorderExhibitionArtworks } from '../_actions/reorder-exhibition-artworks';
import { sortWorks, WORK_SORTS, type WorkSortable } from '../_helpers/work-order';

type ArrangeWork = WorkSortable & { id: string; image_url: string | null };

/**
 * Drag the show's works into order. Saved for everyone: the exhibition page,
 * catalog, checklist, labels and zine all print in this order.
 */
export function ArrangeWorksDialog({
  exhibitionId,
  artworks,
}: {
  exhibitionId: string;
  artworks: ArrangeWork[];
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [order, setOrder] = useState<string[]>(() => artworks.map((a) => a.id));
  const [saving, startSaving] = useTransition();
  const byId = new Map(artworks.map((a) => [a.id, a]));

  useEffect(() => {
    if (open) setOrder(artworks.map((a) => a.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    setOrder((o) => arrayMove(o, o.indexOf(active.id as string), o.indexOf(over.id as string)));
  };

  const move = (index: number, delta: number) =>
    setOrder((o) => {
      const to = index + delta;
      return to < 0 || to >= o.length ? o : arrayMove(o, index, to);
    });

  const changed = order.some((id, i) => artworks[i]?.id !== id);

  const save = () =>
    startSaving(async () => {
      const result = await reorderExhibitionArtworks(exhibitionId, order);
      if (!result.success) {
        toast.error(result.error);
        return;
      }
      toast.success('Order saved');
      setOpen(false);
      router.refresh();
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button
        type="button"
        onClick={() => setOpen(true)}
        disabled={artworks.length < 2}
        title="Set the order works appear in, on this page and in print"
        className="shrink-0 flex items-center gap-1.5 rounded-md border border-wine/20 bg-transparent px-2.5 py-1.5 text-xs font-serif text-ink/50 transition-colors hover:border-wine/40 hover:text-ink disabled:opacity-40"
      >
        <ArrowUpDown className="h-3.5 w-3.5" />
        Arrange
      </button>
      <EditorialDialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Arrange works</DialogTitle>
          <DialogDescription>
            Drag works into order. The exhibition page and every print (catalog, checklist, labels, zine)
            follow it.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 font-serif text-[10px] uppercase tracking-widest text-ink/40">Sort</span>
          {WORK_SORTS.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => setOrder(sortWorks(order.map((id) => byId.get(id)!), s.value).map((a) => a.id))}
              className="rounded-md border border-wine/20 px-2 py-1 font-serif text-xs text-ink/60 transition-colors hover:border-wine/40 hover:text-ink"
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="max-h-[55vh] overflow-y-auto pr-1">
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            modifiers={[restrictToVerticalAxis]}
            onDragEnd={handleDragEnd}
          >
            <SortableContext items={order} strategy={verticalListSortingStrategy}>
              <ol className="space-y-1.5">
                {order.map((id, i) => {
                  const work = byId.get(id);
                  return work ? (
                    <SortableWorkRow
                      key={id}
                      work={work}
                      index={i}
                      last={i === order.length - 1}
                      onMove={(d) => move(i, d)}
                    />
                  ) : null;
                })}
              </ol>
            </SortableContext>
          </DndContext>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={save} disabled={!changed || saving}>
            {saving && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
            Save order
          </Button>
        </DialogFooter>
      </EditorialDialogContent>
    </Dialog>
  );
}

function SortableWorkRow({
  work,
  index,
  last,
  onMove,
}: {
  work: ArrangeWork;
  index: number;
  last: boolean;
  onMove: (delta: number) => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: work.id });
  const title = work.title?.trim() || 'Untitled';
  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={`flex items-center gap-2 rounded-lg border px-2 py-1.5 ${
        isDragging ? 'relative z-10 border-wine/40 bg-wine/5 shadow-sm' : 'border-wine/15 bg-white/50'
      }`}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        className="cursor-grab touch-none p-0.5 text-ink/30 hover:text-ink/60 active:cursor-grabbing"
        aria-label={`Drag ${title}`}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="w-5 shrink-0 text-right font-serif text-xs tabular-nums text-ink/35">{index + 1}</span>
      {work.image_url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={work.image_url} alt="" className="h-10 w-10 shrink-0 rounded object-cover" loading="lazy" />
      ) : (
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded bg-wine/5">
          <ImageIcon className="h-4 w-4 text-wine/20" />
        </div>
      )}
      <div className="min-w-0 flex-1 font-serif leading-tight">
        <p className="truncate text-sm text-ink">{title}</p>
        {work.artist_name && <p className="truncate text-xs text-ink/45">{work.artist_name}</p>}
      </div>
      <div className="flex shrink-0">
        <button
          type="button"
          onClick={() => onMove(-1)}
          disabled={index === 0}
          aria-label={`Move ${title} up`}
          className="p-1 text-ink/35 hover:text-ink disabled:opacity-20"
        >
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => onMove(1)}
          disabled={last}
          aria-label={`Move ${title} down`}
          className="p-1 text-ink/35 hover:text-ink disabled:opacity-20"
        >
          <ArrowDown className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}
