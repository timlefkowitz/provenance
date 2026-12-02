'use client';

import { Input } from '@kit/ui/input';
import { Label } from '@kit/ui/label';
import { accessionExample, validateAccessionNumber } from '~/lib/accession-number';
import { accessionFormatOf, type AccessionSettings } from '~/lib/accession-settings';
import { CLASSIFICATION_SUGGESTIONS } from '~/app/artworks/add/_components/catalogue-fields';

const SELECT =
  'w-full rounded-md border border-wine/20 bg-white/70 px-3 py-2 font-serif text-sm text-ink disabled:opacity-60';

/** "Collection numbering" step of institution setup. */
export function AccessionSettingsFields({
  value,
  onChange,
}: {
  value: AccessionSettings;
  onChange: (next: AccessionSettings) => void;
}) {
  const set = (patch: Partial<AccessionSettings>) => onChange({ ...value, ...patch });
  const format = accessionFormatOf(value);
  const suggesting = value.scheme === 'year_artist_piece';
  const continueStatus = validateAccessionNumber(value.continueAfter, [], format);

  return (
    <section className="space-y-5 border-t border-wine/15 pt-6">
      <div>
        <h2 className="font-display text-lg text-wine">Collection numbering</h2>
        <p className="text-sm text-ink/60">
          How your accession numbers are built. We suggest the next number when your team adds a work, and
          warn when one doesn&apos;t match. Older numbers in other formats are always allowed.
        </p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="acc-scheme" className="font-serif text-base text-ink">
          Numbering scheme
        </Label>
        <select
          id="acc-scheme"
          className={SELECT}
          value={value.scheme}
          onChange={(e) => set({ scheme: e.target.value as AccessionSettings['scheme'] })}
        >
          <option value="year_artist_piece">Year · artist number · piece (suggest numbers)</option>
          <option value="none">Our own numbers (no suggestions)</option>
        </select>
      </div>

      {suggesting && (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-2">
              <Label htmlFor="acc-sep" className="font-serif text-sm text-ink">
                Separator
              </Label>
              <select
                id="acc-sep"
                className={SELECT}
                value={value.separator}
                onChange={(e) => set({ separator: e.target.value as AccessionSettings['separator'] })}
              >
                <option value=".">Period (2017.01.12)</option>
                <option value="-">Hyphen (2017-01-12)</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="acc-artist-digits" className="font-serif text-sm text-ink">
                Artist number digits
              </Label>
              <select
                id="acc-artist-digits"
                className={SELECT}
                value={value.artistDigits}
                onChange={(e) => set({ artistDigits: Number(e.target.value) })}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} ({'1'.padStart(n, '0')})
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="acc-piece-digits" className="font-serif text-sm text-ink">
                Piece number digits
              </Label>
              <select
                id="acc-piece-digits"
                className={SELECT}
                value={value.pieceDigits}
                onChange={(e) => set({ pieceDigits: Number(e.target.value) })}
              >
                {[1, 2, 3, 4].map((n) => (
                  <option key={n} value={n}>
                    {n} ({'12'.padStart(n, '0').slice(-Math.max(n, 2))})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="space-y-2">
            <Label htmlFor="acc-year" className="font-serif text-sm text-ink">
              The year at the start is
            </Label>
            <select
              id="acc-year"
              className={SELECT}
              value={value.yearSource}
              onChange={(e) => set({ yearSource: e.target.value as AccessionSettings['yearSource'] })}
            >
              <option value="accession">The year the work joined the collection</option>
              <option value="creation">The year the work was made</option>
            </select>
          </div>

          <p className="rounded-md bg-wine/5 px-3 py-2 text-sm text-wine">
            Looks like <span className="font-semibold tabular-nums">{accessionExample(format)}</span>, or{' '}
            <span className="tabular-nums">{accessionExample(format)}{value.separator}3</span> for the third work in a
            series and <span className="tabular-nums">{accessionExample(format)}a-c</span> for an object in parts.
          </p>

          <div className="space-y-2">
            <Label htmlFor="acc-continue" className="font-serif text-sm text-ink">
              Last number you used before Provenance (optional)
            </Label>
            <Input
              id="acc-continue"
              value={value.continueAfter}
              onChange={(e) => set({ continueAfter: e.target.value })}
              placeholder={`e.g. ${accessionExample(format, new Date().getFullYear() - 1)}`}
              className="font-serif tabular-nums"
            />
            <p className="text-xs text-ink/60">
              New artists and pieces are numbered after it, so they don&apos;t collide with your existing records.
            </p>
            {continueStatus === 'nonstandard' && (
              <p className="text-xs text-amber-700">
                This doesn&apos;t match the format above, so suggestions can&apos;t continue from it.
              </p>
            )}
          </div>
        </>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="acc-credit" className="font-serif text-sm text-ink">
            Default credit line
          </Label>
          <Input
            id="acc-credit"
            value={value.defaultCreditLine}
            onChange={(e) => set({ defaultCreditLine: e.target.value })}
            placeholder="e.g. Museum purchase"
            className="font-serif"
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="acc-class" className="font-serif text-sm text-ink">
            Default classification
          </Label>
          <Input
            id="acc-class"
            list="acc-class-suggestions"
            value={value.defaultClassification}
            onChange={(e) => set({ defaultClassification: e.target.value })}
            placeholder="e.g. work on paper"
            className="font-serif"
          />
          <datalist id="acc-class-suggestions">
            {CLASSIFICATION_SUGGESTIONS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </div>
      </div>
      <p className="-mt-2 text-xs text-ink/60">Filled in on each new work; your team can change them per work.</p>
    </section>
  );
}
