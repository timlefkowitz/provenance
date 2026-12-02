'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';

import { Input } from '@kit/ui/input';
import { cn } from '@kit/ui/utils';

import { suggestMediums } from '~/lib/mediums';

/**
 * Text input for an artwork medium that suggests values as you type: mediums
 * this account has used before first, then a catalog of common mediums.
 * Arrow keys move through the list, Enter or a click picks one, and any other
 * free text is still accepted.
 */
export function MediumInput({
  id,
  value,
  onChange,
  placeholder = 'e.g., Oil on canvas',
  className,
  disabled,
  includeHistory = true,
  'aria-label': ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  /** Also suggest mediums from the signed-in account's own artworks. */
  includeHistory?: boolean;
  'aria-label'?: string;
}) {
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [history, setHistory] = useState<string[]>([]);
  const listRef = useRef<HTMLUListElement | null>(null);

  const query = value.trim();

  // Fetch this account's past mediums matching the query (debounced).
  useEffect(() => {
    if (!includeHistory || disabled || query.length < 2) return;
    const controller = new AbortController();
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `/api/search-artwork-text?field=medium&q=${encodeURIComponent(query)}`,
          { signal: controller.signal },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { suggestions?: unknown };
        const list = Array.isArray(data.suggestions)
          ? data.suggestions.filter((s): s is string => typeof s === 'string')
          : [];
        setHistory(list);
      } catch {
        // Aborted or offline: the catalog suggestions still work.
      }
    }, 200);
    return () => {
      controller.abort();
      window.clearTimeout(t);
    };
  }, [query, includeHistory, disabled]);

  // Ignore stale history once the query is too short to have fetched any.
  const liveHistory = useMemo(
    () => (includeHistory && query.length >= 2 ? history : []),
    [includeHistory, query, history],
  );

  const historyKeys = useMemo(
    () => new Set(liveHistory.map((h) => h.trim().toLowerCase())),
    [liveHistory],
  );

  const suggestions = useMemo(() => {
    const list = suggestMediums(query, { extra: liveHistory, limit: 12 });
    // Nothing to suggest if the only match is exactly what's typed.
    if (list.length === 1 && list[0]!.toLowerCase() === query.toLowerCase()) return [];
    return list;
  }, [query, liveHistory]);

  useEffect(() => {
    if (active < 0 || !listRef.current) return;
    const el = listRef.current.children[active] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  const showList = open && !disabled && suggestions.length > 0;

  const select = (next: string) => {
    onChange(next);
    setOpen(false);
    setActive(-1);
  };

  return (
    <div className="relative">
      <Input
        id={id}
        value={value}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(-1);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setOpen(true);
            if (suggestions.length) setActive((i) => (i + 1) % suggestions.length);
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            if (suggestions.length)
              setActive((i) => (i <= 0 ? suggestions.length - 1 : i - 1));
          } else if (e.key === 'Enter' && showList && active >= 0) {
            e.preventDefault();
            select(suggestions[active]!);
          } else if (e.key === 'Tab' && showList && active >= 0) {
            select(suggestions[active]!);
          } else if (e.key === 'Escape' && showList) {
            e.preventDefault();
            e.stopPropagation();
            setOpen(false);
          }
        }}
        placeholder={placeholder}
        className={className}
        autoComplete="off"
        autoCorrect="off"
        spellCheck={false}
        disabled={disabled}
        role="combobox"
        aria-label={ariaLabel}
        aria-autocomplete="list"
        aria-expanded={showList}
        aria-controls={listId}
        aria-activedescendant={showList && active >= 0 ? `${listId}-${active}` : undefined}
      />

      {showList && (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 z-50 mt-1 max-h-64 overflow-y-auto rounded-md border border-wine/20 bg-white py-1 shadow-lg"
        >
          {suggestions.map((s, i) => (
            <li
              key={s}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === active}
              onMouseDown={(e) => {
                // Keep focus in the input so blur doesn't close the list first.
                e.preventDefault();
                select(s);
              }}
              onMouseEnter={() => setActive(i)}
              className={cn(
                'flex cursor-pointer items-center justify-between gap-3 px-3 py-2 font-serif text-sm text-ink',
                i === active ? 'bg-wine/10' : 'hover:bg-wine/5',
              )}
              title={s}
            >
              <span className="truncate">{s}</span>
              {historyKeys.has(s.toLowerCase()) && (
                <span className="shrink-0 text-[11px] text-ink/50">Used before</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
