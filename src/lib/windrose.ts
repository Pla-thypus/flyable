import type { Orientations } from '../engine/flyability';
import { SECTORS } from '../engine/flyability';

const RATING_FILL: Record<number, string> = {
  2: '#2e9e44',
  1: '#e9b949',
  0: '#e7eaee',
};

function polar(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = ((deg - 90) * Math.PI) / 180; // 0° = N = up
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

function wedge(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number): string {
  const [x0o, y0o] = polar(cx, cy, r1, a0);
  const [x1o, y1o] = polar(cx, cy, r1, a1);
  const [x1i, y1i] = polar(cx, cy, r0, a1);
  const [x0i, y0i] = polar(cx, cy, r0, a0);
  return `M ${x0o.toFixed(1)} ${y0o.toFixed(1)} A ${r1} ${r1} 0 0 1 ${x1o.toFixed(1)} ${y1o.toFixed(1)} L ${x1i.toFixed(1)} ${y1i.toFixed(1)} A ${r0} ${r0} 0 0 0 ${x0i.toFixed(1)} ${y0i.toFixed(1)} Z`;
}

/**
 * SVG wind rose: 8 sector wedges colored by launch rating
 * (green = good, amber = possible, grey = unsuitable) with an arrow showing
 * where the wind is coming FROM (pointing toward the center = flight line).
 */
export function windRoseSVG(
  o: Orientations,
  windFromDeg: number | null,
  size = 120,
): string {
  const c = size / 2;
  const rOuter = c - 14;
  const rInner = rOuter * 0.34;
  const parts: string[] = [];
  parts.push(
    `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" role="img" aria-label="Launch directions wind rose">`,
  );
  // sector wedges (each centered on its compass direction, 45° wide, 3° gap)
  SECTORS.forEach((s, i) => {
    const center = i * 45;
    parts.push(
      `<path d="${wedge(c, c, rInner, rOuter, center - 21, center + 21)}" fill="${RATING_FILL[o[s]]}"/>`,
    );
  });
  // compass labels
  SECTORS.forEach((s, i) => {
    const [x, y] = polar(c, c, rOuter + 8, i * 45);
    parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" dominant-baseline="central" font-size="${i % 2 === 0 ? 10 : 8}" font-weight="${i % 2 === 0 ? 700 : 400}" fill="#556">${s}</text>`,
    );
  });
  // wind arrow: from outside (at windFromDeg) pointing to the center
  if (windFromDeg != null) {
    const [tx, ty] = polar(c, c, rInner - 4, windFromDeg);
    const [fx, fy] = polar(c, c, rOuter + 1, windFromDeg);
    parts.push(
      `<defs><marker id="wr-arr" markerWidth="7" markerHeight="7" refX="5" refY="3.5" orient="auto"><path d="M0,0 L7,3.5 L0,7 Z" fill="#1d4fa0"/></marker></defs>`,
      `<line x1="${fx.toFixed(1)}" y1="${fy.toFixed(1)}" x2="${tx.toFixed(1)}" y2="${ty.toFixed(1)}" stroke="#1d4fa0" stroke-width="3" stroke-linecap="round" marker-end="url(#wr-arr)"/>`,
    );
  }
  parts.push('</svg>');
  return parts.join('');
}
