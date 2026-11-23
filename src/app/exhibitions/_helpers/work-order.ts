/** Quick orders for a show's works, used by Arrange and the catalog's Order choice. */

export type WorkSort = 'artist' | 'title' | 'year';

export type WorkSortable = {
  title: string | null;
  artist_name: string | null;
  creation_date: string | null;
};

export const WORK_SORTS: Array<{ value: WorkSort; label: string }> = [
  { value: 'artist', label: 'Artist A–Z' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'year', label: 'Year' },
];

const text = (s: string | null | undefined) => s?.trim() ?? '';
const cmpText = (a: string, b: string) => {
  // Blanks last.
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true });
};

/** Sorts by last name, then first ("Mary Smith" files under S). */
const artistKey = (name: string | null) => {
  const parts = text(name).split(/\s+/).filter(Boolean);
  return parts.length > 1 ? `${parts[parts.length - 1]} ${parts.slice(0, -1).join(' ')}` : (parts[0] ?? '');
};

const yearOf = (date: string | null) => {
  const m = text(date).match(/\d{4}/);
  return m ? Number(m[0]) : null;
};

/** A stable sort: works that tie keep their current order. */
export function sortWorks<T extends WorkSortable>(works: T[], by: WorkSort): T[] {
  const cmp = (a: T, b: T): number => {
    if (by === 'year') {
      const ya = yearOf(a.creation_date);
      const yb = yearOf(b.creation_date);
      if (ya !== yb) return ya === null ? 1 : yb === null ? -1 : ya - yb;
      return 0;
    }
    if (by === 'artist') {
      return cmpText(artistKey(a.artist_name), artistKey(b.artist_name)) || cmpText(text(a.title), text(b.title));
    }
    return cmpText(text(a.title), text(b.title));
  };
  return works
    .map((w, i) => ({ w, i }))
    .sort((a, b) => cmp(a.w, b.w) || a.i - b.i)
    .map(({ w }) => w);
}
