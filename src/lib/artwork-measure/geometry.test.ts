import { describe, expect, it } from 'vitest';
import {
  apparentAspectRatio,
  focalPxFromExif,
  homographyFromQuad,
  isUsableQuad,
  measureWithReference,
  projectPoint,
  rectifiedAspectRatio,
  type Point,
  type Quad,
} from './geometry';

const SIZE = { width: 4032, height: 3024 };
const F = 3200; // ≈ 26 mm-equivalent on a 4032 px wide photo — a typical phone main camera.

interface Pose {
  /** Rotation about the vertical axis (walking sideways), degrees. */
  yaw: number;
  /** Rotation about the horizontal axis (shooting from below/above), degrees. */
  pitch: number;
  /** Distance to the plane. */
  z: number;
  /** Offset of the rectangle center from the optical axis, in world units. */
  dx?: number;
  dy?: number;
}

/** Project a world point on the wall plane (x right, y down, z = 0) through a pinhole camera. */
function project(p: { x: number; y: number }, pose: Pose, f = F): Point {
  const ry = (pose.yaw * Math.PI) / 180;
  const rx = (pose.pitch * Math.PI) / 180;
  let x = p.x + (pose.dx ?? 0);
  let y = p.y + (pose.dy ?? 0);
  let z = 0;
  // yaw
  [x, z] = [x * Math.cos(ry) + z * Math.sin(ry), -x * Math.sin(ry) + z * Math.cos(ry)];
  // pitch
  [y, z] = [y * Math.cos(rx) - z * Math.sin(rx), y * Math.sin(rx) + z * Math.cos(rx)];
  z += pose.z;
  return { x: SIZE.width / 2 + (f * x) / z, y: SIZE.height / 2 + (f * y) / z };
}

/** Image quad of a w×h rectangle centered at (cx, cy) on the wall. */
function rectQuad(w: number, h: number, pose: Pose, cx = 0, cy = 0, f = F): Quad {
  return {
    tl: project({ x: cx - w / 2, y: cy - h / 2 }, pose, f),
    tr: project({ x: cx + w / 2, y: cy - h / 2 }, pose, f),
    br: project({ x: cx + w / 2, y: cy + h / 2 }, pose, f),
    bl: project({ x: cx - w / 2, y: cy + h / 2 }, pose, f),
  };
}

describe('rectifiedAspectRatio', () => {
  it.each<[string, number, number, Pose]>([
    ['frontal 30×40', 30, 40, { yaw: 0, pitch: 0, z: 90 }],
    ['frontal landscape 48×36', 48, 36, { yaw: 0, pitch: 0, z: 110 }],
    ['25° side angle', 24, 36, { yaw: 25, pitch: 0, z: 80 }],
    ['from below', 30, 40, { yaw: 0, pitch: -20, z: 90 }],
    ['angled both ways', 16, 20, { yaw: 30, pitch: 15, z: 50, dx: 3, dy: -2 }],
    ['steep 45°', 36, 36, { yaw: 45, pitch: 10, z: 100 }],
  ])('%s with EXIF focal length', (_n, w, h, pose) => {
    const q = rectQuad(w, h, pose);
    const r = rectifiedAspectRatio(q, SIZE, F);
    expect(r.ratio).toBeCloseTo(w / h, 2);
  });

  it('estimates focal length from the quad when EXIF is missing', () => {
    const q = rectQuad(16, 20, { yaw: 30, pitch: 15, z: 50 });
    const r = rectifiedAspectRatio(q, SIZE);
    expect(Math.abs(r.ratio / 0.8 - 1)).toBeLessThan(0.01);
    expect(r.focalPx).toBeGreaterThan(F * 0.95);
    expect(r.focalPx).toBeLessThan(F * 1.05);
  });

  it('falls back to a typical phone focal length for a pure side angle', () => {
    // Vertical edges stay parallel, so the quad alone can't give the focal length.
    const q = rectQuad(24, 36, { yaw: 25, pitch: 0, z: 80 });
    const r = rectifiedAspectRatio(q, SIZE);
    expect(Math.abs(r.ratio / (24 / 36) - 1)).toBeLessThan(0.03);
    expect(Math.abs(apparentAspectRatio(q) / (24 / 36) - 1)).toBeGreaterThan(0.05);
  });

  it('beats the naive edge ratio on an angled shot', () => {
    const q = rectQuad(30, 40, { yaw: 35, pitch: 0, z: 70 });
    const naiveErr = Math.abs(apparentAspectRatio(q) / 0.75 - 1);
    const fixedErr = Math.abs(rectifiedAspectRatio(q, SIZE, F).ratio / 0.75 - 1);
    expect(naiveErr).toBeGreaterThan(0.05);
    expect(fixedErr).toBeLessThan(0.01);
  });

  it('handles a frontal shot without a focal length', () => {
    const q = rectQuad(30, 40, { yaw: 0, pitch: 0, z: 90 });
    expect(rectifiedAspectRatio(q, SIZE).ratio).toBeCloseTo(0.75, 3);
  });
});

describe('focalPxFromExif', () => {
  it('converts 35 mm-equivalent focal length to pixels', () => {
    expect(focalPxFromExif({ FocalLengthIn35mmFormat: 26 }, SIZE)).toBeCloseTo((26 / 36) * 4032);
  });
  it('returns null without data', () => {
    expect(focalPxFromExif(null, SIZE)).toBeNull();
    expect(focalPxFromExif({ FocalLengthIn35mmFormat: 0 }, SIZE)).toBeNull();
  });
});

describe('isUsableQuad', () => {
  it('accepts a projected rectangle and rejects a bow-tie', () => {
    const q = rectQuad(30, 40, { yaw: 20, pitch: 5, z: 90 });
    expect(isUsableQuad(q)).toBe(true);
    expect(isUsableQuad({ tl: q.tl, tr: q.br, br: q.tr, bl: q.bl })).toBe(false);
  });
});

describe('homographyFromQuad', () => {
  it('maps the quad corners onto the target rectangle', () => {
    const q = rectQuad(30, 40, { yaw: 20, pitch: 5, z: 90 });
    const H = homographyFromQuad(q, 0.75, 1)!;
    const br = projectPoint(H, q.br);
    expect(br.x).toBeCloseTo(0.75, 6);
    expect(br.y).toBeCloseTo(1, 6);
  });
});

describe('measureWithReference', () => {
  const card: [number, number] = [3.37, 2.125];

  it('scales a 24×30 painting from a credit card taped beside it on the wall', () => {
    const pose: Pose = { yaw: 20, pitch: -5, z: 90 };
    const art = rectQuad(24, 30, pose);
    // Card lying flat on the wall, landscape, just right of the canvas.
    const ref = rectQuad(3.37, 2.125, pose, 16, 0);
    const m = measureWithReference(art, ref, card, SIZE, F)!;
    expect(m.width).toBeCloseTo(24, 0);
    expect(m.height).toBeCloseTo(30, 0);
    expect(m.disagreement).toBeLessThan(0.02);
  });

  it('flags a card that is not on the wall plane', () => {
    const pose: Pose = { yaw: 25, pitch: 0, z: 90 };
    const art = rectQuad(24, 30, pose);
    // Same card, but held 30 units closer to the camera and turned.
    const ref = rectQuad(3.37, 2.125, { yaw: -10, pitch: 30, z: 60, dx: 8 }, 0, 0);
    const m = measureWithReference(art, ref, card, SIZE, F)!;
    expect(m.disagreement).toBeGreaterThan(0.1);
  });
});
