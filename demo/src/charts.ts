// Small SVG charts that follow the page theme. One y-axis per chart, thin lines, text in text colours.
import { cssVar, fmtPct } from './ui';

const NS = 'http://www.w3.org/2000/svg';
function svg<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number> = {},
  text?: string,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) element.setAttribute(name, String(value));
  if (text !== undefined) element.textContent = text;
  return element;
}

const W = 640;
const H = 300;
const M = { top: 14, right: 18, bottom: 44, left: 56 };

function frame(label: string): SVGSVGElement {
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': label });
  root.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  return root;
}

function axes(
  root: SVGSVGElement,
  x: (v: number) => number,
  y: (v: number) => number,
  xTicks: number[],
  yTicks: number[],
  xFmt: (v: number) => string,
  yFmt: (v: number) => string,
  xLabel: string,
  yLabel: string,
): void {
  const text = cssVar('--text-2');
  for (const tick of yTicks) {
    root.append(
      svg('line', { x1: M.left, x2: W - M.right, y1: y(tick), y2: y(tick), stroke: cssVar('--grid'), 'stroke-width': 1 }),
      svg('text', { x: M.left - 8, y: y(tick) + 4, 'text-anchor': 'end', fill: text, 'font-size': 11 }, yFmt(tick)),
    );
  }
  root.append(
    svg('line', { x1: M.left, x2: W - M.right, y1: H - M.bottom, y2: H - M.bottom, stroke: cssVar('--axis') }),
  );
  for (const tick of xTicks) {
    root.append(
      svg('text', { x: x(tick), y: H - M.bottom + 16, 'text-anchor': 'middle', fill: text, 'font-size': 11 }, xFmt(tick)),
    );
  }
  root.append(
    svg('text', { x: (M.left + W - M.right) / 2, y: H - 6, 'text-anchor': 'middle', fill: text, 'font-size': 12 }, xLabel),
    svg('text', { x: 14, y: (M.top + H - M.bottom) / 2, 'text-anchor': 'middle', fill: text, 'font-size': 12, transform: `rotate(-90 14 ${(M.top + H - M.bottom) / 2})` }, yLabel),
  );
}

export type Series = { name: string; color: string; points: [number, number][]; dashed?: boolean };

export function lineChart(
  series: Series[],
  options: { label: string; xLabel: string; yLabel: string; yFmt?: (v: number) => string; yMin?: number; yMax?: number },
): SVGSVGElement {
  const xs = series.flatMap((s) => s.points.map((p) => p[0]));
  const ys = series.flatMap((s) => s.points.map((p) => p[1]));
  const xMin = Math.min(...xs);
  const xMax = Math.max(...xs);
  const yMin = options.yMin ?? Math.min(...ys);
  const yMax = options.yMax ?? Math.max(...ys);
  const pad = yMax === yMin ? 1 : 0;
  const x = (v: number): number => M.left + ((v - xMin) / (xMax - xMin || 1)) * (W - M.left - M.right);
  const y = (v: number): number => H - M.bottom - ((v - yMin) / (yMax + pad - yMin || 1)) * (H - M.top - M.bottom);
  const root = frame(options.label);
  const ticks = (a: number, b: number): number[] => Array.from({ length: 5 }, (_, i) => a + ((b - a) * i) / 4);
  axes(root, x, y, ticks(xMin, xMax).map(Math.round), ticks(yMin, yMax), (v) => String(Math.round(v)), options.yFmt ?? ((v) => String(Math.round(v))), options.xLabel, options.yLabel);
  for (const item of series) {
    const d = item.points.map(([px, py], i) => `${i ? 'L' : 'M'}${x(px).toFixed(1)} ${y(py).toFixed(1)}`).join(' ');
    const path = svg('path', { d, fill: 'none', stroke: item.color, 'stroke-width': 2, 'stroke-linejoin': 'round' });
    if (item.dashed) path.setAttribute('stroke-dasharray', '6 4');
    root.append(path);
    for (const [px, py] of item.points) {
      const dot = svg('circle', { cx: x(px), cy: y(py), r: 8, fill: 'transparent' });
      dot.append(svg('title', {}, `${item.name}: ${options.xLabel} ${Math.round(px)}, ${options.yLabel} ${(options.yFmt ?? String)(py)}`));
      root.append(dot);
    }
  }
  return root;
}

export type Interval = { name: string; color: string; value: number; lower: number; upper: number };

/** Dot-and-whisker plot of rates on a 0-100% axis, with optional vertical reference lines. */
export function intervalChart(
  items: Interval[],
  references: { name: string; value: number }[],
  label: string,
): SVGSVGElement {
  const x = (v: number): number => M.left + v * (W - M.left - M.right);
  const rowHeight = (H - M.top - M.bottom) / items.length;
  const y = (index: number): number => M.top + rowHeight * (index + 0.5);
  const root = frame(label);
  const text = cssVar('--text');
  for (const tick of [0, 0.25, 0.5, 0.75, 1]) {
    root.append(
      svg('line', { x1: x(tick), x2: x(tick), y1: M.top, y2: H - M.bottom, stroke: cssVar('--grid') }),
      svg('text', { x: x(tick), y: H - M.bottom + 16, 'text-anchor': 'middle', fill: cssVar('--text-2'), 'font-size': 11 }, fmtPct(tick, 0)),
    );
  }
  root.append(
    svg('text', { x: (M.left + W - M.right) / 2, y: H - 6, 'text-anchor': 'middle', fill: cssVar('--text-2'), 'font-size': 12 }, 'Simulated rejection frequency (all replications), with 95% Monte Carlo interval'),
  );
  references.forEach((ref, i) => {
    root.append(
      svg('line', { x1: x(ref.value), x2: x(ref.value), y1: M.top, y2: H - M.bottom, stroke: cssVar('--text-2'), 'stroke-dasharray': '5 4', 'stroke-width': 1.5 }),
      svg('text', { x: x(ref.value) + (ref.value > 0.7 ? -4 : 4), y: M.top + 12 + i * 14, 'text-anchor': ref.value > 0.7 ? 'end' : 'start', fill: cssVar('--text-2'), 'font-size': 11 }, ref.name),
    );
  });
  items.forEach((item, i) => {
    root.append(
      svg('text', { x: M.left + 4, y: y(i) - 16, fill: text, 'font-size': 12, 'font-weight': 600 }, item.name),
      svg('line', { x1: x(item.lower), x2: x(item.upper), y1: y(i), y2: y(i), stroke: item.color, 'stroke-width': 3, 'stroke-linecap': 'round' }),
      svg('circle', { cx: x(item.value), cy: y(i), r: 6, fill: item.color, stroke: cssVar('--surface'), 'stroke-width': 2 }),
      svg('text', { x: x(item.value), y: y(i) + 24, 'text-anchor': 'middle', fill: text, 'font-size': 12 }, `${fmtPct(item.value)} (${fmtPct(item.lower)} to ${fmtPct(item.upper)})`),
    );
  });
  return root;
}
