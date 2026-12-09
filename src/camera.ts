// 相機：決定畫面看到無限畫布的哪一塊。
// 螢幕座標 = (世界座標 - (x, y)) × scale
import type { Bounds, CameraState } from './types';

export const MIN_SCALE = 0.1;
export const MAX_SCALE = 8;

export class Camera {
  x = 0;
  y = 0;
  scale = 1;
  /** 畫面（CSS 像素）大小 */
  width = 1;
  height = 1;
  private listeners = new Set<() => void>();

  onChange(fn: () => void) {
    this.listeners.add(fn);
  }

  private changed() {
    for (const fn of this.listeners) fn();
  }

  toWorld(sx: number, sy: number): [number, number] {
    return [sx / this.scale + this.x, sy / this.scale + this.y];
  }

  toScreen(wx: number, wy: number): [number, number] {
    return [(wx - this.x) * this.scale, (wy - this.y) * this.scale];
  }

  /** 目前畫面在世界座標的範圍 */
  view(): Bounds {
    return { x0: this.x, y0: this.y, x1: this.x + this.width / this.scale, y1: this.y + this.height / this.scale };
  }

  /** 以螢幕像素平移 */
  panBy(dx: number, dy: number) {
    this.x -= dx / this.scale;
    this.y -= dy / this.scale;
    this.changed();
  }

  /** 以螢幕上 (sx, sy) 為中心縮放 */
  zoomAt(sx: number, sy: number, factor: number) {
    const [wx, wy] = this.toWorld(sx, sy);
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this.scale * factor));
    this.x = wx - sx / this.scale;
    this.y = wy - sy / this.scale;
    this.changed();
  }

  set(state: CameraState) {
    this.x = state.x;
    this.y = state.y;
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, state.scale));
    this.changed();
  }

  state(): CameraState {
    return { x: this.x, y: this.y, scale: this.scale };
  }

  /** 讓 bounds 完整出現在畫面中（留邊） */
  fit(b: Bounds, margin = 60, maxScale = 1.5) {
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    if (!(w > 0 && h > 0)) return;
    const s = Math.min((this.width - margin * 2) / w, (this.height - margin * 2) / h, maxScale);
    this.scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));
    this.x = (b.x0 + b.x1) / 2 - this.width / 2 / this.scale;
    this.y = (b.y0 + b.y1) / 2 - this.height / 2 / this.scale;
    this.changed();
  }

  resize(w: number, h: number) {
    this.width = w;
    this.height = h;
    this.changed();
  }
}
