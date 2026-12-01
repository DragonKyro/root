// Small deterministic helpers shared by the procedural woodland art.
// Everything visual is derived from stable inputs (map id, clearing id, piece id)
// so the board never "shimmers" between renders.

export function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32 — returns a function yielding floats in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Round to one decimal — keeps generated path strings short. */
export const r1 = (n: number): number => Math.round(n * 10) / 10;

function clamp255(n: number): number {
  return Math.max(0, Math.min(255, Math.round(n)));
}

/** Lighten (amt > 0) or darken (amt < 0) a #rrggbb colour by a fraction in [-1, 1]. */
export function shade(hex: string, amt: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const n = parseInt(m[1]!, 16);
  let r = (n >> 16) & 255;
  let g = (n >> 8) & 255;
  let b = n & 255;
  if (amt >= 0) {
    r += (255 - r) * amt;
    g += (255 - g) * amt;
    b += (255 - b) * amt;
  } else {
    r *= 1 + amt;
    g *= 1 + amt;
    b *= 1 + amt;
  }
  return `#${((clamp255(r) << 16) | (clamp255(g) << 8) | clamp255(b)).toString(16).padStart(6, '0')}`;
}

/** Perceived luminance in [0, 1] — used to choose light or dark ink on a colour. */
export function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 0.5;
  const n = parseInt(m[1]!, 16);
  return (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
}

export const inkOn = (hex: string): string => (luminance(hex) > 0.62 ? '#2a1d12' : '#fff8ea');

/** Distance from point P to segment AB. */
export function distToSegment(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + t * dx;
  const cy = ay + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/**
 * A gently curved path between two points. The bend is deterministic per pair so
 * paths and rivers look hand-drawn rather than ruler-straight.
 */
export function bentPath(ax: number, ay: number, bx: number, by: number, seedKey: string, bend = 0.12): string {
  const rnd = seeded(hashStr(seedKey));
  const mx = (ax + bx) / 2;
  const my = (ay + by) / 2;
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = (rnd() * 2 - 1) * len * bend;
  return `M${r1(ax)} ${r1(ay)} Q${r1(mx + nx * off)} ${r1(my + ny * off)} ${r1(bx)} ${r1(by)}`;
}

/** A meandering river ribbon: two control points with opposite bends. */
export function wavyPath(ax: number, ay: number, bx: number, by: number, seedKey: string, amp = 0.16): string {
  const rnd = seeded(hashStr(seedKey));
  const dx = bx - ax;
  const dy = by - ay;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const o1 = (0.5 + rnd() * 0.6) * len * amp;
  const o2 = -(0.5 + rnd() * 0.6) * len * amp;
  const c1x = ax + dx * 0.33 + nx * o1;
  const c1y = ay + dy * 0.33 + ny * o1;
  const c2x = ax + dx * 0.66 + nx * o2;
  const c2y = ay + dy * 0.66 + ny * o2;
  return `M${r1(ax)} ${r1(ay)} C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(bx)} ${r1(by)}`;
}

/** Closed organic blob around a centre (used for lakes, ponds, canopy masses). */
export function blobPath(cx: number, cy: number, rx: number, ry: number, seedKey: string, points = 9, wobble = 0.18): string {
  const rnd = seeded(hashStr(seedKey));
  const pts: [number, number][] = [];
  for (let i = 0; i < points; i++) {
    const a = (i / points) * Math.PI * 2;
    const k = 1 + (rnd() * 2 - 1) * wobble;
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  // Catmull-Rom → cubic Bézier for a smooth closed outline.
  let d = `M${r1(pts[0]![0])} ${r1(pts[0]![1])}`;
  for (let i = 0; i < points; i++) {
    const p0 = pts[(i - 1 + points) % points]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % points]!;
    const p3 = pts[(i + 2) % points]!;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6;
    const c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6;
    const c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${r1(c1x)} ${r1(c1y)} ${r1(c2x)} ${r1(c2y)} ${r1(p2[0])} ${r1(p2[1])}`;
  }
  return `${d}Z`;
}
