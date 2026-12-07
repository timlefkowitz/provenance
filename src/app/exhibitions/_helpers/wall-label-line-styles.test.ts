import { describe, expect, it } from 'vitest';
import {
  buildWallGroupLabelHtml,
  buildWallLabelsHtml,
  DEFAULT_LABEL_OPTIONS,
  DEFAULT_WALL_GROUP_LABEL_OPTIONS,
  sanitizeGroupLabelLineStyles,
  sanitizeLabelStyle, type WallLabelItem, type WallLabelOptions } from './exhibition-print-html';

const item: WallLabelItem = {
  id: 'a1',
  title: 'Untitled',
  artist_name: 'Ana',
  creation_date: '2024-01-01',
  medium: 'Oil on canvas',
  dimensions: '24 x 36 in',
  edition: null,
  price: null,
  credit_line: null,
  description: null,
};

describe('wall label line styles', () => {
  it('keeps the old look by default', () => {
    const html = buildWallLabelsHtml('Show', [item], DEFAULT_LABEL_OPTIONS, new Map());
    expect(html).toMatch(/\.artist \{ font-size: calc\(var\(--k, 1\) \* 10pt\); font-weight: 800; font-style: normal;/);
    expect(html).toMatch(/\.title \{ font-size: calc\(var\(--k, 1\) \* 9\.5pt\); font-weight: 400; font-style: italic;/);
    expect(html).toContain('<div class="meta medium">Oil on canvas</div>');
  });

  it('applies size, bold and italic per line', () => {
    const html = buildWallLabelsHtml(
      'Show',
      [item],
      { ...DEFAULT_LABEL_OPTIONS, lineStyles: { medium: { size: 1.4, bold: true, italic: true }, title: { size: 1, bold: true, italic: false } } },
      new Map(),
    );
    expect(html).toMatch(/\.meta\.medium \{ font-size: calc\(var\(--k, 1\) \* 12\.6pt\); font-weight: 700; font-style: italic;/);
    expect(html).toMatch(/\.title \{ font-size: calc\(var\(--k, 1\) \* 9\.5pt\); font-weight: 700; font-style: normal;/);
    expect(html).toMatch(/\.meta\.dimensions \{ font-size: calc\(var\(--k, 1\) \* 9pt\); font-weight: 400;/);
  });

  it('drops bad stored line styles and clamps sizes', () => {
    const out = sanitizeLabelStyle({
      lineStyles: { artist: { size: 9, bold: false, italic: true }, bogus: { size: 1, bold: true, italic: true }, title: 'x' },
    } as unknown as Partial<WallLabelOptions>);
    expect(out.lineStyles).toEqual({ artist: { size: 2, bold: false, italic: true } });
  });
});

describe('wall group label line styles', () => {
  it('keeps the old look by default', () => {
    const html = buildWallGroupLabelHtml('Show', [item], DEFAULT_WALL_GROUP_LABEL_OPTIONS, '');
    expect(html).toMatch(/\.heading \{ font-size: 15pt; font-weight: 700; font-style: normal;/);
    expect(html).toMatch(/\.title \{ font-size: 9\.5pt; font-weight: 400; font-style: italic;/);
    expect(html).toMatch(/\.direction \{ font-size: 9pt; font-weight: 400; font-style: italic;/);
    expect(html).toContain('<div class="meta medium">Oil on canvas</div>');
  });

  it('applies size, bold and italic per line', () => {
    const html = buildWallGroupLabelHtml(
      'Show',
      [item],
      { ...DEFAULT_WALL_GROUP_LABEL_OPTIONS, lineStyles: { dimensions: { size: 1.25, bold: true, italic: true } } },
      '',
    );
    expect(html).toMatch(/\.meta\.dimensions \{ font-size: 10\.63pt; font-weight: 700; font-style: italic;/);
  });

  it('drops unknown stored lines', () => {
    expect(sanitizeGroupLabelLineStyles({ heading: { size: 0.1, bold: false, italic: false }, nope: {} })).toEqual({
      heading: { size: 0.6, bold: false, italic: false },
    });
  });
});
