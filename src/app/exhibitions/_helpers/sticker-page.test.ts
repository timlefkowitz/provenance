import { describe, expect, it } from 'vitest';

import { DEFAULT_LABEL_OPTIONS, buildWallLabelsHtml, stickerPage, type WallLabelOptions } from './exhibition-print-html';

const roll = (o: Partial<WallLabelOptions>): WallLabelOptions => ({ ...DEFAULT_LABEL_OPTIONS, paper: 'roll', ...o });

describe('stickerPage', () => {
  it('sends a Brother QL 62 × 100 mm label as a 62 mm wide page, turned', () => {
    expect(stickerPage(roll({ rollSize: 'brother62' }))).toEqual({ widthIn: 2.44, heightIn: 3.94, rotated: true });
  });

  it('does not turn a tall label that already matches the paper', () => {
    expect(stickerPage(roll({ rollSize: 'brother62', rollPortrait: true }))).toEqual({
      widthIn: 2.44,
      heightIn: 3.94,
      rotated: false,
    });
  });

  it('turns 4 × 6 shipping labels onto 4 in wide paper', () => {
    expect(stickerPage(roll({ rollSize: 'shipping' }))).toEqual({ widthIn: 4, heightIn: 6, rotated: true });
  });

  it('prints 4 × 3 and custom sizes as they are', () => {
    expect(stickerPage(roll({ rollSize: 'fourByThree' })).rotated).toBe(false);
    expect(stickerPage(roll({ rollSize: 'custom', rollWidthIn: 5, rollHeightIn: 2 }))).toEqual({
      widthIn: 5,
      heightIn: 2,
      rotated: false,
    });
  });
});

describe('buildWallLabelsHtml on a label printer', () => {
  const item = {
    id: 'a1',
    title: 'Untitled',
    artist_name: 'Artist',
    creation_date: '2024',
    medium: 'Oil on canvas',
    dimensions: '24 × 36 in',
    edition: null,
    price: null,
    credit_line: null,
    description: null,
  };

  it('uses the paper-shaped page and wraps each turned label', () => {
    const html = buildWallLabelsHtml('Show', [item, { ...item, id: 'a2' }], roll({ rollSize: 'brother62' }), new Map());
    expect(html).toContain('size: 2.44in 3.94in');
    expect(html.match(/<div class="page"><div class="sticker">/g)).toHaveLength(2);
  });

  it('leaves an unturned sticker unwrapped', () => {
    const html = buildWallLabelsHtml('Show', [item], roll({ rollSize: 'fourByThree' }), new Map());
    expect(html).toContain('size: 4in 3in');
    expect(html).not.toContain('class="page"');
  });
});
