/**
 * Plane geometry for measuring a flat, rectangular artwork from one photo.
 *
 * A photo has no scale, but it does keep the artwork's *shape*: given the four
 * image corners of a planar rectangle we can undo the perspective and recover
 * its true width / height ratio (Zhang & He, "Whiteboard scanning and image
 * enhancement", 2007). With a second object of known size on the same plane
 * (a credit card, a sheet of paper) the homography also gives absolute size.
 *
 * Points are image pixels with the origin at the top-left. The principal point
 * is assumed to be the image center, which holds well for phone cameras.
 */

export interface Point {
  x: number;
  y: number;
}

/** Corners of a quadrilateral in the image, named by the rectangle corner they show. */
export interface Quad {
  tl: Point;
  tr: Point;
  br: Point;
  bl: Point;
}

export interface ImageSize {
  width: number;
  height: number;
}

type Vec3 = [number, number, number];

const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Turn normalized (0–1) corners from a model into pixel corners. */
export function quadToPixels(q: Quad, size: ImageSize): Quad {
  const px = (p: Point): Point => ({ x: p.x * size.width, y: p.y * size.height });
  return { tl: px(q.tl), tr: px(q.tr), br: px(q.br), bl: px(q.bl) };
}

/** True when the four points form a convex quad in tl → tr → br → bl order with real area. */
export function isUsableQuad(q: Quad): boolean {
  const pts = [q.tl, q.tr, q.br, q.bl];
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % 4]!;
    const c = pts[(i + 2) % 4]!;
    const z = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
    if (Math.abs(z) < 1e-9) return false;
    const s = Math.sign(z);
    if (sign === 0) sign = s;
    else if (s !== sign) return false;
  }
  return Math.min(dist(q.tl, q.tr), dist(q.tr, q.br), dist(q.br, q.bl), dist(q.bl, q.tl)) > 1e-6;
}

/** Width / height from averaged opposite edges — what the photo shows with no perspective correction. */
export function apparentAspectRatio(q: Quad): number {
  const w = (dist(q.tl, q.tr) + dist(q.bl, q.br)) / 2;
  const h = (dist(q.tl, q.bl) + dist(q.tr, q.br)) / 2;
  return w / h;
}

/**
 * Focal length in pixels from EXIF. Phones report the 35 mm-equivalent focal
 * length, whose frame is 36 mm on its long side.
 */
export function focalPxFromExif(
  exif: { FocalLengthIn35mmFormat?: number | null } | null | undefined,
  size: ImageSize,
): number | null {
  const f35 = exif?.FocalLengthIn35mmFormat;
  if (!f35 || !Number.isFinite(f35) || f35 <= 0) return null;
  return (f35 / 36) * Math.max(size.width, size.height);
}

/** Most phone main cameras are 24–28 mm equivalent. */
const DEFAULT_FOCAL_35MM = 26;

export interface AspectResult {
  /** True width / height of the rectangle. */
  ratio: number;
  /** 'rectified' = perspective undone; 'apparent' = straight edge-length average. */
  method: 'rectified' | 'apparent';
  /** Focal length used, in pixels (given, or estimated from the quad). */
  focalPx: number | null;
}

/**
 * Recover the real width / height of a rectangle photographed at an angle.
 * Pass `focalPx` when known (EXIF); otherwise it is estimated from the quad,
 * and if the view is too frontal to estimate it we fall back to edge lengths —
 * which is then accurate anyway, because there is little perspective to undo.
 */
export function rectifiedAspectRatio(quad: Quad, size: ImageSize, focalPx?: number | null): AspectResult {
  const apparent = apparentAspectRatio(quad);
  const u0 = size.width / 2;
  const v0 = size.height / 2;
  const h = (p: Point): Vec3 => [p.x - u0, p.y - v0, 1];

  // Zhang & He numbering: m1 = (0,0), m2 = (w,0), m3 = (0,h), m4 = (w,h).
  const m1 = h(quad.tl);
  const m2 = h(quad.tr);
  const m3 = h(quad.bl);
  const m4 = h(quad.br);

  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  if (!Number.isFinite(k2) || !Number.isFinite(k3)) {
    return { ratio: apparent, method: 'apparent', focalPx: focalPx ?? null };
  }
  const n2: Vec3 = [k2 * m2[0] - m1[0], k2 * m2[1] - m1[1], k2 * m2[2] - m1[2]];
  const n3: Vec3 = [k3 * m3[0] - m1[0], k3 * m3[1] - m1[1], k3 * m3[2] - m1[2]];

  const scale = Math.max(size.width, size.height);
  // How much perspective there is: n·z is ~0 for a frontal view.
  const tilt = (Math.abs(n2[2]) + Math.abs(n3[2])) * scale / (Math.hypot(n2[0], n2[1]) + Math.hypot(n3[0], n3[1]));

  let f = focalPx && focalPx > 0 ? focalPx : null;
  if (!f && Math.abs(n2[2] * n3[2]) > 1e-12) {
    const f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
    // Keep only plausible phone focal lengths (≈ 0.4–3× the long image side).
    if (f2 > 0) {
      const est = Math.sqrt(f2);
      if (est > 0.4 * scale && est < 3 * scale) f = est;
    }
  }

  if (tilt < 0.02) {
    // Near-frontal: with n·z ≈ 0 the focal length drops out.
    const r = Math.hypot(n2[0], n2[1]) / Math.hypot(n3[0], n3[1]);
    if (Number.isFinite(r) && r > 0) return { ratio: r, method: 'rectified', focalPx: f };
    return { ratio: apparent, method: 'apparent', focalPx: f };
  }
  // Turned about only one axis, one pair of edges stays parallel and the focal
  // length can't be recovered from the quad: assume a typical phone main camera.
  if (!f) f = (DEFAULT_FOCAL_35MM / 36) * scale;

  const num = (n2[0] ** 2 + n2[1] ** 2) / f ** 2 + n2[2] ** 2;
  const den = (n3[0] ** 2 + n3[1] ** 2) / f ** 2 + n3[2] ** 2;
  const ratio = Math.sqrt(num / den);
  if (!Number.isFinite(ratio) || ratio <= 0) return { ratio: apparent, method: 'apparent', focalPx: f };
  return { ratio, method: 'rectified', focalPx: f };
}

/** 3×3 homography, row-major. */
export type Homography = [number, number, number, number, number, number, number, number, number];

/** Solve A x = b (n×n) by Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
    if (Math.abs(M[p]![c]!) < 1e-12) return null;
    [M[c], M[p]] = [M[p]!, M[c]!];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r]![c]! / M[c]![c]!;
      for (let j = c; j <= n; j++) M[r]![j]! -= k * M[c]![j]!;
    }
  }
  return M.map((row, i) => row[n]! / row[i]!);
}

/** Homography taking each `from` point to the matching `to` point (4 pairs). */
export function homographyFromPoints(from: Point[], to: Point[]): Homography | null {
  if (from.length !== 4 || to.length !== 4) return null;
  const A: number[][] = [];
  const b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const { x, y } = from[i]!;
    const { x: u, y: v } = to[i]!;
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
    b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
    b.push(v);
  }
  const s = solve(A, b);
  if (!s) return null;
  return [s[0]!, s[1]!, s[2]!, s[3]!, s[4]!, s[5]!, s[6]!, s[7]!, 1];
}

/** Homography from image pixels onto the artwork's plane, where the artwork spans (0,0)–(width,height). */
export function homographyFromQuad(quad: Quad, width: number, height: number): Homography | null {
  return homographyFromPoints(
    [quad.tl, quad.tr, quad.br, quad.bl],
    [
      { x: 0, y: 0 },
      { x: width, y: 0 },
      { x: width, y: height },
      { x: 0, y: height },
    ],
  );
}

export function projectPoint(H: Homography, p: Point): Point {
  const w = H[6] * p.x + H[7] * p.y + H[8];
  return { x: (H[0] * p.x + H[1] * p.y + H[2]) / w, y: (H[3] * p.x + H[4] * p.y + H[5]) / w };
}

export interface ReferenceScaleResult {
  /** Artwork height and width in the reference object's unit. */
  height: number;
  width: number;
  /**
   * How well the reference's two sides agree on the scale (0 = perfectly).
   * A large value means the object is tilted off the wall or mis-detected.
   */
  disagreement: number;
}

/**
 * Scale the artwork from a known-size object lying flat on the same plane
 * (taped to the wall, resting on the frame). `refSize` is the object's two
 * real side lengths in any unit; orientation doesn't matter.
 */
export function measureWithReference(
  artwork: Quad,
  reference: Quad,
  refSize: [number, number],
  size: ImageSize,
  focalPx?: number | null,
): ReferenceScaleResult | null {
  if (!isUsableQuad(artwork) || !isUsableQuad(reference)) return null;
  const { ratio } = rectifiedAspectRatio(artwork, size, focalPx);
  // Plane units: artwork is `ratio` wide and 1 tall.
  const H = homographyFromQuad(artwork, ratio, 1);
  if (!H) return null;
  const r = {
    tl: projectPoint(H, reference.tl),
    tr: projectPoint(H, reference.tr),
    br: projectPoint(H, reference.br),
    bl: projectPoint(H, reference.bl),
  };
  const a = (dist(r.tl, r.tr) + dist(r.bl, r.br)) / 2;
  const b = (dist(r.tl, r.bl) + dist(r.tr, r.br)) / 2;
  if (!(a > 0) || !(b > 0)) return null;

  const [realLong, realShort] = refSize[0] >= refSize[1] ? refSize : [refSize[1], refSize[0]];
  const planeLong = Math.max(a, b);
  const planeShort = Math.min(a, b);
  const s1 = realLong / planeLong;
  const s2 = realShort / planeShort;
  const scale = (s1 + s2) / 2;
  return {
    height: scale,
    width: ratio * scale,
    disagreement: Math.abs(s1 - s2) / scale,
  };
}
