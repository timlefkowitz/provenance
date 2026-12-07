'use client';

import {
  LABEL_LINE_SIZE_STEPS,
  lineStyleChanged,
  resolveLineStyle,
  type LabelLineStyle,
} from '../_helpers/exhibition-print-html';

export type EditableLabelLine<K extends string> = {
  key: K;
  name: string;
  /** The line's printed size at style size 1, in pt, for the readout. */
  pt: number;
  bold: boolean;
  italic: boolean;
  boldWeight?: number;
};

/** One size step up or down from size; an off-step size snaps to the next step that way. */
function stepSize(size: number, dir: 1 | -1): number {
  const steps = LABEL_LINE_SIZE_STEPS as readonly number[];
  const i = steps.findIndex((v) => v >= size - 0.001);
  const at = i === -1 ? steps.length - 1 : i;
  const cur = steps[at] === size ? at : dir === 1 ? at - 1 : at;
  return steps[Math.min(steps.length - 1, Math.max(0, cur + dir))]!;
}

/** Size, bold and italic for each printed line of a label. */
export function LabelLineStylesEditor<K extends string>({
  lines,
  styles,
  onChange,
  note,
}: {
  /** The lines that print, in label order. */
  lines: Array<EditableLabelLine<K>>;
  styles: Partial<Record<K, LabelLineStyle>>;
  onChange: (next: Partial<Record<K, LabelLineStyle>>) => void;
  note?: string;
}) {
  const steps = LABEL_LINE_SIZE_STEPS as readonly number[];
  const set = (line: EditableLabelLine<K>, patch: Partial<LabelLineStyle>) =>
    onChange({ ...styles, [line.key]: { ...resolveLineStyle(line, styles[line.key]), ...patch } });
  const reset = (key: K) => {
    const next = { ...styles };
    delete next[key];
    onChange(next);
  };
  const anyChanged = lines.some((l) => lineStyleChanged(l, styles[l.key]));
  const toggleCls = (on: boolean) =>
    `h-7 w-7 rounded border text-xs font-serif transition-colors disabled:opacity-30 ${
      on ? 'border-wine bg-wine/10 text-wine' : 'border-wine/20 text-ink/50 hover:border-wine/40'
    }`;

  return (
    <div className="pt-2">
      <div className="mb-2 flex items-baseline justify-between">
        <p className="text-[10px] uppercase tracking-widest text-ink/40 font-serif">Line styles</p>
        {anyChanged && (
          <button
            type="button"
            className="text-[11px] font-serif text-ink/40 underline hover:text-ink"
            onClick={() => onChange({})}
          >
            Reset all
          </button>
        )}
      </div>
      <div className="space-y-1.5">
        {lines.map((line) => {
          const st = resolveLineStyle(line, styles[line.key]);
          return (
            <div key={line.key} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-serif text-sm text-ink/80">
                {line.name}
                {lineStyleChanged(line, styles[line.key]) && (
                  <button
                    type="button"
                    className="ml-2 text-[11px] text-ink/40 underline hover:text-ink"
                    onClick={() => reset(line.key)}
                  >
                    Reset
                  </button>
                )}
              </span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  className={toggleCls(false)}
                  onClick={() => set(line, { size: stepSize(st.size, -1) })}
                  disabled={st.size <= steps[0]!}
                  aria-label={`Smaller ${line.name}`}
                >
                  −
                </button>
                <span className="w-12 text-center text-xs font-serif tabular-nums text-ink/60">
                  {+(line.pt * st.size).toFixed(1)} pt
                </span>
                <button
                  type="button"
                  className={toggleCls(false)}
                  onClick={() => set(line, { size: stepSize(st.size, 1) })}
                  disabled={st.size >= steps[steps.length - 1]!}
                  aria-label={`Larger ${line.name}`}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className={`${toggleCls(st.bold)} font-bold`}
                onClick={() => set(line, { bold: !st.bold })}
                aria-pressed={st.bold}
                aria-label={`Bold ${line.name}`}
              >
                B
              </button>
              <button
                type="button"
                className={`${toggleCls(st.italic)} italic`}
                onClick={() => set(line, { italic: !st.italic })}
                aria-pressed={st.italic}
                aria-label={`Italic ${line.name}`}
              >
                I
              </button>
            </div>
          );
        })}
      </div>
      {note && <p className="mt-2 text-[11px] font-serif text-ink/40">{note}</p>}
    </div>
  );
}
