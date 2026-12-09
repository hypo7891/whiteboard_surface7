// 圈選：用筆或手指圈起物件 → 拖曳移動、拉右下角縮放、刪除、複製、匯出圖片。
// 點一下物件也能選取；連點兩下文字可以編輯。
import { dist, hitItem, itemsBounds, isEmptyBounds, padBounds, pointInPolygon, shapePolylines, transformItem, uid } from '../geometry';
import type { Bounds, Item, TextItem } from '../types';
import type { AppContext, PointerInfo, Tool } from './tool';

const HANDLE_PX = 26;
const DOUBLE_TAP_MS = 450;

export interface SelectActions {
  editText(item: TextItem): void;
  exportSelection(): void;
}

export class SelectTool implements Tool {
  readonly id = 'select' as const;
  private phase: 'idle' | 'lasso' | 'move' | 'scale' = 'idle';
  private lasso: [number, number][] = [];
  private start: PointerInfo | null = null;
  private snapshot: readonly Item[] = [];
  private originals = new Map<string, Item>();
  private startBounds: Bounds | null = null;
  private lastTap: { t: number; id: string } | null = null;
  private menu: HTMLDivElement;

  constructor(
    private app: AppContext,
    private actions: SelectActions,
    uiRoot: HTMLElement,
  ) {
    app.renderer.addOverlay((ctx) => this.drawOverlay(ctx));
    this.menu = document.createElement('div');
    this.menu.className = 'sel-menu';
    this.menu.hidden = true;
    uiRoot.appendChild(this.menu);
    app.renderer.afterRender.push(() => this.updateMenu());
  }

  selectionBounds(): Bounds | null {
    if (!this.app.selection.size) return null;
    const items = this.app.board.items.filter((it) => this.app.selection.has(it.id));
    const b = itemsBounds(items);
    return isEmptyBounds(b) ? null : padBounds(b, 6 / this.app.camera.scale);
  }

  /** 螢幕座標是否落在目前圈選範圍（或縮放把手）上 */
  hitsSelection(sx: number, sy: number): boolean {
    const b = this.selectionBounds();
    if (!b) return false;
    const [hx, hy] = this.app.camera.toScreen(b.x1, b.y1);
    if (dist(sx, sy, hx, hy) <= HANDLE_PX) return true;
    const [x, y] = this.app.camera.toWorld(sx, sy);
    return x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1;
  }

  down(p: PointerInfo) {
    this.start = p;
    const b = this.selectionBounds();
    if (b) {
      const [hx, hy] = this.app.camera.toScreen(b.x1, b.y1);
      if (dist(p.sx, p.sy, hx, hy) <= HANDLE_PX) this.phase = 'scale';
      else if (p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1) this.phase = 'move';
    }
    if (this.phase === 'move' || this.phase === 'scale') {
      this.startBounds = b;
      this.snapshot = this.app.board.beginLive();
      this.originals = new Map(this.snapshot.filter((it) => this.app.selection.has(it.id)).map((it) => [it.id, it]));
    } else {
      this.phase = 'lasso';
      this.lasso = [[p.x, p.y]];
      this.app.setSelection([]);
    }
    this.app.renderer.invalidate('overlay');
  }

  move(list: PointerInfo[]) {
    const p = list[list.length - 1];
    if (!this.start) return;
    if (this.phase === 'lasso') {
      for (const q of list) this.lasso.push([q.x, q.y]);
      this.app.renderer.invalidate('overlay');
    } else if (this.phase === 'move') {
      const dx = p.x - this.start.x;
      const dy = p.y - this.start.y;
      this.applyTransform(1, dx, dy);
    } else if (this.phase === 'scale' && this.startBounds) {
      const ax = this.startBounds.x0;
      const ay = this.startBounds.y0;
      const d0 = dist(ax, ay, this.start.x, this.start.y);
      const s = Math.max(0.05, dist(ax, ay, p.x, p.y) / Math.max(d0, 1e-6));
      this.applyTransform(s, ax - ax * s, ay - ay * s);
    }
  }

  private applyTransform(s: number, tx: number, ty: number) {
    const next = this.snapshot.map((it) => {
      const o = this.originals.get(it.id);
      return o ? transformItem(o, s, tx, ty) : it;
    });
    this.app.board.setLive(next);
  }

  up(p: PointerInfo) {
    const start = this.start;
    this.start = null;
    if (!start) return;
    const moved = dist(p.sx, p.sy, start.sx, start.sy);
    if (this.phase === 'lasso') {
      let len = 0;
      for (let i = 1; i < this.lasso.length; i++) {
        len += dist(this.lasso[i - 1][0], this.lasso[i - 1][1], this.lasso[i][0], this.lasso[i][1]);
      }
      if (len * this.app.camera.scale < 12) this.tapSelect(p);
      else this.lassoSelect();
      this.lasso = [];
    } else if (this.phase === 'move' || this.phase === 'scale') {
      if (moved < 6) {
        this.app.board.setLive(this.snapshot);
        this.tapSelect(p);
      }
      this.app.board.endLive(this.snapshot);
    }
    this.phase = 'idle';
    this.app.renderer.invalidate('overlay');
  }

  cancel() {
    if (this.phase === 'move' || this.phase === 'scale') this.app.board.setLive(this.snapshot);
    this.phase = 'idle';
    this.lasso = [];
    this.start = null;
    this.app.renderer.invalidate('overlay');
  }

  deactivate() {
    this.app.setSelection([]);
  }

  private tapSelect(p: PointerInfo) {
    const r = 10 / this.app.camera.scale;
    const items = this.app.board.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (hitItem(it, p.x, p.y, r)) {
        const now = performance.now();
        if (it.type === 'text' && this.lastTap && this.lastTap.id === it.id && now - this.lastTap.t < DOUBLE_TAP_MS) {
          this.lastTap = null;
          this.app.setSelection([]);
          this.actions.editText(it);
          return;
        }
        this.lastTap = { t: now, id: it.id };
        this.app.setSelection([it.id]);
        return;
      }
    }
    this.lastTap = null;
    this.app.setSelection([]);
  }

  private lassoSelect() {
    const poly = this.lasso;
    if (poly.length < 3) return;
    const ids: string[] = [];
    for (const it of this.app.board.items) {
      let samples: [number, number][];
      if (it.type === 'stroke') samples = it.pts.map(([x, y]) => [x, y]);
      else if (it.type === 'shape') samples = shapePolylines(it).flat();
      else if (it.type === 'image') samples = [[it.x + it.w / 2, it.y + it.h / 2]];
      else {
        const b = itemsBounds([it]);
        samples = [[(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2]];
      }
      const step = Math.max(1, Math.floor(samples.length / 40));
      let inside = 0;
      let total = 0;
      for (let i = 0; i < samples.length; i += step) {
        total++;
        if (pointInPolygon(samples[i][0], samples[i][1], poly)) inside++;
      }
      if (total && inside / total >= 0.5) ids.push(it.id);
    }
    this.app.setSelection(ids);
  }

  // ---- 選取後的操作 ----
  deleteSelection() {
    if (!this.app.selection.size) return;
    this.app.board.removeIds(new Set(this.app.selection));
    this.app.setSelection([]);
  }

  duplicateSelection() {
    const off = 24 / this.app.camera.scale;
    const clones = this.app.board.items
      .filter((it) => this.app.selection.has(it.id))
      .map((it) => ({ ...transformItem(it, 1, off, off), id: uid() }));
    if (!clones.length) return;
    this.app.board.add(...clones);
    this.app.setSelection(clones.map((c) => c.id));
  }

  private drawOverlay(ctx: CanvasRenderingContext2D) {
    const s = this.app.camera.scale;
    if (this.phase === 'lasso' && this.lasso.length > 1) {
      ctx.beginPath();
      ctx.moveTo(this.lasso[0][0], this.lasso[0][1]);
      for (const [x, y] of this.lasso) ctx.lineTo(x, y);
      ctx.closePath();
      ctx.fillStyle = 'rgba(30,99,214,0.08)';
      ctx.fill();
      ctx.setLineDash([6 / s, 5 / s]);
      ctx.lineWidth = 1.5 / s;
      ctx.strokeStyle = '#1e63d6';
      ctx.stroke();
      ctx.setLineDash([]);
    }
    const b = this.selectionBounds();
    if (!b) return;
    ctx.setLineDash([7 / s, 5 / s]);
    ctx.lineWidth = 1.5 / s;
    ctx.strokeStyle = '#1e63d6';
    ctx.strokeRect(b.x0, b.y0, b.x1 - b.x0, b.y1 - b.y0);
    ctx.setLineDash([]);
    // 右下角縮放把手
    ctx.beginPath();
    ctx.arc(b.x1, b.y1, 9 / s, 0, Math.PI * 2);
    ctx.fillStyle = '#fff';
    ctx.fill();
    ctx.lineWidth = 2.5 / s;
    ctx.stroke();
  }

  private updateMenu() {
    const b = this.phase === 'idle' ? this.selectionBounds() : null;
    if (!b) {
      this.menu.hidden = true;
      return;
    }
    const selected = this.app.board.items.filter((it) => this.app.selection.has(it.id));
    const key = selected.map((s) => s.id).join(',');
    if (this.menu.dataset.key !== key) {
      this.menu.dataset.key = key;
      this.menu.replaceChildren();
      const add = (label: string, fn: () => void) => {
        const btn = document.createElement('button');
        btn.textContent = label;
        btn.addEventListener('click', fn);
        this.menu.appendChild(btn);
      };
      if (selected.length === 1 && selected[0].type === 'text') {
        const t = selected[0];
        add('編輯文字', () => {
          this.app.setSelection([]);
          this.actions.editText(t);
        });
      }
      add('複製', () => this.duplicateSelection());
      add('匯出圖片', () => this.actions.exportSelection());
      add('刪除', () => this.deleteSelection());
    }
    this.menu.hidden = false;
    const [x0, y0] = this.app.camera.toScreen(b.x0, b.y0);
    const [x1, y1] = this.app.camera.toScreen(b.x1, b.y1);
    const mw = this.menu.offsetWidth;
    const mh = this.menu.offsetHeight;
    let left = (x0 + x1) / 2 - mw / 2;
    let top = y0 - mh - 14;
    if (top < 8) top = y1 + 14;
    left = Math.max(8, Math.min(window.innerWidth - mw - 8, left));
    top = Math.max(8, Math.min(window.innerHeight - mh - 8, top));
    this.menu.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  }
}
