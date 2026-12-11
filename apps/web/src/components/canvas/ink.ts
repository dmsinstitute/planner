/** Ink geometry: SVG paths, hit-testing and bounds for canvas strokes. */
import type { CanvasStroke } from "@dms/shared";

type Pt = [number, number];

export function strokePath(s: CanvasStroke): string {
  const pts = s.points;
  if (!pts.length) return "";
  const [x0, y0] = pts[0]!;
  const last = pts[pts.length - 1]!;
  const [x1, y1] = last;
  switch (s.tool) {
    case "line":
      return `M${x0} ${y0}L${x1} ${y1}`;
    case "arrow": {
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const head = Math.max(10, s.width * 4);
      const a1 = ang + Math.PI * 0.85;
      const a2 = ang - Math.PI * 0.85;
      return (
        `M${x0} ${y0}L${x1} ${y1}` +
        `M${x1} ${y1}L${x1 + head * Math.cos(a1)} ${y1 + head * Math.sin(a1)}` +
        `M${x1} ${y1}L${x1 + head * Math.cos(a2)} ${y1 + head * Math.sin(a2)}`
      );
    }
    case "rect": {
      const x = Math.min(x0, x1);
      const y = Math.min(y0, y1);
      const w = Math.abs(x1 - x0);
      const h = Math.abs(y1 - y0);
      return `M${x} ${y}h${w}v${h}h${-w}Z`;
    }
    case "ellipse": {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.abs(x1 - x0) / 2;
      const ry = Math.abs(y1 - y0) / 2;
      return `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
    }
    default: {
      if (pts.length === 1) return `M${x0} ${y0}l0.01 0`;
      // Quadratic smoothing through midpoints.
      let d = `M${x0} ${y0}`;
      for (let i = 1; i < pts.length - 1; i++) {
        const [ax, ay] = pts[i]!;
        const [bx, by] = pts[i + 1]!;
        d += `Q${ax} ${ay} ${(ax + bx) / 2} ${(ay + by) / 2}`;
      }
      d += `L${x1} ${y1}`;
      return d;
    }
  }
}

/** Points along the visible outline, used for hit-testing and bounds. */
export function outline(s: CanvasStroke): Pt[] {
  const pts = s.points;
  if (!pts.length) return [];
  const [x0, y0] = pts[0]!;
  const [x1, y1] = pts[pts.length - 1]!;
  const lerp = (n: number, f: (t: number) => Pt) =>
    Array.from({ length: n + 1 }, (_, i) => f(i / n));
  switch (s.tool) {
    case "line":
    case "arrow":
      return lerp(24, (t) => [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t]);
    case "rect": {
      const c: Pt[] = [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]];
      const out: Pt[] = [];
      for (let i = 0; i < 4; i++) {
        const [ax, ay] = c[i]!;
        const [bx, by] = c[i + 1]!;
        out.push(...lerp(12, (t) => [ax + (bx - ax) * t, ay + (by - ay) * t] as Pt));
      }
      return out;
    }
    case "ellipse": {
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      const rx = Math.abs(x1 - x0) / 2;
      const ry = Math.abs(y1 - y0) / 2;
      return lerp(48, (t) => [
        cx + rx * Math.cos(t * Math.PI * 2),
        cy + ry * Math.sin(t * Math.PI * 2),
      ]);
    }
    default:
      return pts.map(([x, y]) => [x, y] as Pt);
  }
}

export function strokeHit(s: CanvasStroke, x: number, y: number, r: number): boolean {
  const tol = r + s.width / 2;
  const pts = outline(s);
  for (let i = 0; i < pts.length; i++) {
    const [ax, ay] = pts[i]!;
    if (Math.hypot(ax - x, ay - y) <= tol) return true;
    const next = pts[i + 1];
    if (next) {
      // distance to segment
      const [bx, by] = next;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      if (len2 > 0) {
        const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2));
        if (Math.hypot(ax + t * dx - x, ay + t * dy - y) <= tol) return true;
      }
    }
  }
  return false;
}

export type Rect = { x: number; y: number; w: number; h: number };

export function strokeBounds(s: CanvasStroke): Rect {
  const pts = outline(s);
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of pts) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  const pad = s.width / 2;
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 };
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

export function normRect(x0: number, y0: number, x1: number, y1: number): Rect {
  return {
    x: Math.min(x0, x1),
    y: Math.min(y0, y1),
    w: Math.abs(x1 - x0),
    h: Math.abs(y1 - y0),
  };
}

export function strokeSvgProps(s: CanvasStroke) {
  return {
    d: strokePath(s),
    stroke: s.color,
    strokeWidth: s.width,
    fill: "none",
    strokeLinecap: (s.tool === "highlighter" ? "square" : "round") as "square" | "round",
    strokeLinejoin: "round" as const,
    opacity: s.tool === "highlighter" ? 0.38 : 1,
    style: s.tool === "highlighter" ? { mixBlendMode: "multiply" as const } : undefined,
  };
}
