// 橡皮擦：
//   整筆刪除（筆尾預設）：碰到哪一筆就刪掉整筆
//   局部擦除：只擦掉碰到的那一段，一筆會被切成好幾段
// 橡皮擦只擦「墨水」（筆跡、圖形），不會擦掉圖片和文字，避免不小心把 PDF 擦掉。
import { densify, dist, hitItem, isInk, itemBounds, shapePolylines, uid } from '../geometry';
import type { Item, Pt, StrokeItem } from '../types';
import type { AppContext, PointerInfo, Tool } from './tool';

const STROKE_RADIUS_PX = 10;
const PARTIAL_RADIUS_PX = 16;

export class EraserTool implements Tool {
  readonly id = 'eraser' as const;
  private active = false;
  private snapshot: readonly Item[] = [];
  private last: [number, number] | null = null;
  private cursor: [number, number] | null = null;
  /** 這次擦除的模式（筆尾一律整筆刪除） */
  mode: 'stroke' | 'partial' = 'partial';

  constructor(private app: AppContext) {
    app.renderer.addOverlay((ctx) => this.drawOverlay(ctx));
  }

  private get radius() {
    return (this.mode === 'stroke' ? STROKE_RADIUS_PX : PARTIAL_RADIUS_PX) / this.app.camera.scale;
  }

  down(p: PointerInfo) {
    this.app.setSelection([]);
    this.active = true;
    this.snapshot = this.app.board.beginLive();
    this.last = [p.x, p.y];
    this.cursor = [p.x, p.y];
    this.eraseAt([[p.x, p.y]]);
  }

  move(list: PointerInfo[]) {
    if (!this.active || !this.last) return;
    // 在上一點和這一點之間補點，快速劃過也不會漏擦
    const line: [number, number][] = [this.last, ...list.map((p) => [p.x, p.y] as [number, number])];
    const samples = densify(line, this.radius / 2);
    const lp = list[list.length - 1];
    this.last = [lp.x, lp.y];
    this.cursor = [lp.x, lp.y];
    this.eraseAt(samples);
    this.app.renderer.invalidate('overlay');
  }

  up() {
    if (!this.active) return;
    this.active = false;
    this.cursor = null;
    this.app.board.endLive(this.snapshot);
    this.app.renderer.invalidate('overlay');
  }

  cancel() {
    if (this.active) this.app.board.setLive(this.snapshot);
    this.active = false;
    this.cursor = null;
    this.app.renderer.invalidate('overlay');
  }

  private eraseAt(samples: [number, number][]) {
    const r = this.radius;
    const items = this.app.board.items;
    let changed = false;
    const out: Item[] = [];
    for (const it of items) {
      if (!isInk(it)) {
        out.push(it);
        continue;
      }
      const b = itemBounds(it);
      const near = samples.some(([x, y]) => x >= b.x0 - r && x <= b.x1 + r && y >= b.y0 - r && y <= b.y1 + r);
      if (!near) {
        out.push(it);
        continue;
      }
      if (this.mode === 'stroke') {
        if (samples.some(([x, y]) => hitItem(it, x, y, r))) changed = true;
        else out.push(it);
      } else {
        const pieces = splitItem(it, samples, r);
        if (pieces === null) out.push(it);
        else {
          changed = true;
          out.push(...pieces);
        }
      }
    }
    if (changed) this.app.board.setLive(out);
  }

  private drawOverlay(ctx: CanvasRenderingContext2D) {
    if (!this.cursor) return;
    const s = this.app.camera.scale;
    ctx.beginPath();
    ctx.arc(this.cursor[0], this.cursor[1], this.radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fill();
    ctx.lineWidth = 1.5 / s;
    ctx.strokeStyle = 'rgba(80,80,80,0.8)';
    ctx.stroke();
  }
}

/** 把物件中被擦到的點拿掉，回傳剩下的段落；沒擦到則回傳 null */
function splitItem(it: Item, samples: [number, number][], r: number): Item[] | null {
  let pts: Pt[];
  let base: Omit<StrokeItem, 'id' | 'pts'>;
  if (it.type === 'stroke') {
    pts = it.pts;
    base = { type: 'stroke', kind: it.kind, color: it.color, size: it.size, sim: it.sim };
  } else if (it.type === 'shape') {
    // 圖形先轉成筆跡（固定粗細），才能切開
    pts = [];
    for (const line of shapePolylines(it)) {
      for (const [x, y] of densify(line, Math.max(1, r / 3))) pts.push([x, y, 0.5]);
    }
    base = {
      type: 'stroke',
      kind: it.highlighter ? 'highlighter' : 'pen',
      color: it.color,
      size: it.size,
      sim: false,
    };
  } else return null;

  const tol = r + base.size / 2;
  const hit = (x: number, y: number) => samples.some(([sx, sy]) => dist(x, y, sx, sy) <= tol);
  if (!pts.some(([x, y]) => hit(x, y))) {
    // 點之間距離大時也可能擦到中間：加密後再判斷一次
    const dense = densifyPts(pts, r / 2);
    if (!dense.some(([x, y]) => hit(x, y))) return null;
    pts = dense;
  } else {
    pts = densifyPts(pts, r / 2);
  }

  const pieces: Item[] = [];
  let cur: Pt[] = [];
  for (const p of pts) {
    if (hit(p[0], p[1])) {
      if (cur.length >= 2) pieces.push({ ...base, id: uid(), pts: cur } as StrokeItem);
      cur = [];
    } else cur.push(p);
  }
  if (cur.length >= 2) pieces.push({ ...base, id: uid(), pts: cur } as StrokeItem);
  return pieces;
}

function densifyPts(pts: Pt[], step: number): Pt[] {
  if (pts.length < 2) return pts.slice();
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay, ap] = pts[i - 1];
    const [bx, by, bp] = pts[i];
    const n = Math.max(1, Math.ceil(dist(ax, ay, bx, by) / step));
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      out.push([ax + (bx - ax) * t, ay + (by - ay) * t, ap + (bp - ap) * t]);
    }
  }
  return out;
}
