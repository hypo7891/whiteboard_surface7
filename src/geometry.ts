// 幾何工具：外框、距離、點擊判定、物件變形。
import type { Bounds, Item, ShapeItem, TextItem } from './types';

export const TEXT_FONT = '"Microsoft JhengHei UI", "Microsoft JhengHei", "Noto Sans TC", sans-serif';
export const TEXT_LINE_HEIGHT = 1.3;

let idCounter = 0;
export function uid(): string {
  idCounter = (idCounter + 1) % 1e6;
  return Date.now().toString(36) + '-' + idCounter.toString(36) + '-' + Math.random().toString(36).slice(2, 7);
}

export function dist(ax: number, ay: number, bx: number, by: number): number {
  return Math.hypot(bx - ax, by - ay);
}

/** 點 P 到線段 AB 的距離 */
export function distToSeg(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function pointInPolygon(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function emptyBounds(): Bounds {
  return { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
}

export function unionBounds(a: Bounds, b: Bounds): Bounds {
  return { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) };
}

export function boundsIntersect(a: Bounds, b: Bounds): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
}

export function isEmptyBounds(b: Bounds): boolean {
  return !(b.x1 >= b.x0 && b.y1 >= b.y0);
}

export function padBounds(b: Bounds, p: number): Bounds {
  return { x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p };
}

// ---- 文字量測 ----
let measureCtx: CanvasRenderingContext2D | null = null;
export function measureText(item: TextItem): { w: number; h: number; lines: string[] } {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!;
  measureCtx.font = `${item.fontSize}px ${TEXT_FONT}`;
  const lines = item.text.split('\n');
  let w = 0;
  for (const l of lines) w = Math.max(w, measureCtx.measureText(l).width);
  return { w: Math.max(w, item.fontSize * 0.5), h: lines.length * item.fontSize * TEXT_LINE_HEIGHT, lines };
}

// ---- 圖形的折線（點擊判定、局部擦除、外框都用它）----
export function arrowHead(x0: number, y0: number, x1: number, y1: number, size: number): [number, number][] {
  const ang = Math.atan2(y1 - y0, x1 - x0);
  const len = Math.min(Math.max(size * 4, 14), dist(x0, y0, x1, y1) * 0.4);
  const spread = Math.PI / 7;
  return [
    [x1 - len * Math.cos(ang - spread), y1 - len * Math.sin(ang - spread)],
    [x1, y1],
    [x1 - len * Math.cos(ang + spread), y1 - len * Math.sin(ang + spread)],
  ];
}

/** 把圖形轉成一或多條折線（世界座標） */
export function shapePolylines(s: ShapeItem): [number, number][][] {
  const p = s.pts;
  switch (s.kind) {
    case 'line':
      return [[[p[0], p[1]], [p[2], p[3]]]];
    case 'arrow':
      return [[[p[0], p[1]], [p[2], p[3]]], arrowHead(p[0], p[1], p[2], p[3], s.size)];
    case 'ellipse': {
      const [cx, cy, rx, ry] = p;
      const n = Math.max(24, Math.min(160, Math.round((rx + ry) / 4)));
      const out: [number, number][] = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        out.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
      }
      return [out];
    }
    case 'polygon': {
      const out: [number, number][] = [];
      for (let i = 0; i < p.length; i += 2) out.push([p[i], p[i + 1]]);
      if (out.length) out.push([out[0][0], out[0][1]]);
      return [out];
    }
  }
}

/** 把折線加密成間距不大於 step 的點 */
export function densify(line: [number, number][], step: number): [number, number][] {
  if (line.length < 2) return line.slice();
  const out: [number, number][] = [line[0]];
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    const n = Math.max(1, Math.ceil(dist(ax, ay, bx, by) / step));
    for (let k = 1; k <= n; k++) out.push([ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n]);
  }
  return out;
}

// ---- 外框（有快取，因為物件不可變）----
const boundsCache = new WeakMap<Item, Bounds>();
export function itemBounds(item: Item): Bounds {
  let b = boundsCache.get(item);
  if (b) return b;
  b = emptyBounds();
  switch (item.type) {
    case 'stroke': {
      for (const [x, y] of item.pts) {
        if (x < b.x0) b.x0 = x;
        if (y < b.y0) b.y0 = y;
        if (x > b.x1) b.x1 = x;
        if (y > b.y1) b.y1 = y;
      }
      b = padBounds(b, item.size / 2 + 1);
      break;
    }
    case 'shape': {
      for (const line of shapePolylines(item)) {
        for (const [x, y] of line) {
          b.x0 = Math.min(b.x0, x);
          b.y0 = Math.min(b.y0, y);
          b.x1 = Math.max(b.x1, x);
          b.y1 = Math.max(b.y1, y);
        }
      }
      b = padBounds(b, item.size / 2 + 1);
      break;
    }
    case 'image':
      b = { x0: item.x, y0: item.y, x1: item.x + item.w, y1: item.y + item.h };
      break;
    case 'text': {
      const m = measureText(item);
      b = { x0: item.x, y0: item.y, x1: item.x + m.w, y1: item.y + m.h };
      break;
    }
  }
  boundsCache.set(item, b);
  return b;
}

export function itemsBounds(items: Iterable<Item>): Bounds {
  let b = emptyBounds();
  for (const it of items) b = unionBounds(b, itemBounds(it));
  return b;
}

/** 是否為「墨水」物件（筆跡或圖形）——橡皮擦只擦墨水，不擦圖片和文字 */
export function isInk(item: Item): boolean {
  return item.type === 'stroke' || item.type === 'shape';
}

/** 點擊判定：(x, y) 半徑 r 內是否碰到物件 */
export function hitItem(item: Item, x: number, y: number, r: number): boolean {
  const b = itemBounds(item);
  if (x < b.x0 - r || x > b.x1 + r || y < b.y0 - r || y > b.y1 + r) return false;
  switch (item.type) {
    case 'stroke': {
      const tol = r + item.size / 2;
      const pts = item.pts;
      if (pts.length === 1) return dist(x, y, pts[0][0], pts[0][1]) <= tol;
      for (let i = 1; i < pts.length; i++) {
        if (distToSeg(x, y, pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]) <= tol) return true;
      }
      return false;
    }
    case 'shape': {
      const tol = r + item.size / 2;
      for (const line of shapePolylines(item)) {
        for (let i = 1; i < line.length; i++) {
          if (distToSeg(x, y, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]) <= tol) return true;
        }
      }
      return false;
    }
    case 'image':
    case 'text':
      return true; // 已經通過外框判定
  }
}

/** 等比縮放 + 平移：新座標 = 舊座標 × s + (tx, ty) */
export function transformItem<T extends Item>(item: T, s: number, tx: number, ty: number): T {
  switch (item.type) {
    case 'stroke':
      return { ...item, size: item.size * s, pts: item.pts.map(([x, y, p]) => [x * s + tx, y * s + ty, p]) };
    case 'shape': {
      let pts: number[];
      if (item.kind === 'ellipse') {
        const [cx, cy, rx, ry] = item.pts;
        pts = [cx * s + tx, cy * s + ty, rx * s, ry * s];
      } else {
        pts = item.pts.map((v, i) => v * s + (i % 2 === 0 ? tx : ty));
      }
      return { ...item, size: item.size * s, pts };
    }
    case 'image':
      return { ...item, x: item.x * s + tx, y: item.y * s + ty, w: item.w * s, h: item.h * s };
    case 'text':
      return { ...item, x: item.x * s + tx, y: item.y * s + ty, fontSize: item.fontSize * s };
  }
  return item;
}
