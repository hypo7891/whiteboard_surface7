// 雷射筆：發光的紅色軌跡，抬筆後幾秒內淡出，不會留在白板上。
import type { AppContext, PointerInfo, Tool } from './tool';

const FADE_DELAY_MS = 900;
const FADE_MS = 700;

interface Trail {
  pts: [number, number][];
  endT: number | null;
}

export class LaserTool implements Tool {
  readonly id = 'laser' as const;
  private trails: Trail[] = [];
  private current: Trail | null = null;

  constructor(private app: AppContext) {
    app.renderer.addOverlay((ctx, now) => this.drawOverlay(ctx, now));
  }

  down(p: PointerInfo) {
    this.current = { pts: [[p.x, p.y]], endT: null };
    this.trails.push(this.current);
    this.app.renderer.invalidate('overlay');
  }

  move(list: PointerInfo[]) {
    if (!this.current) return;
    for (const p of list) this.current.pts.push([p.x, p.y]);
    this.app.renderer.invalidate('overlay');
  }

  up() {
    if (this.current) this.current.endT = performance.now();
    this.current = null;
    this.app.renderer.invalidate('overlay');
  }

  cancel() {
    this.up();
  }

  private drawOverlay(ctx: CanvasRenderingContext2D, now: number): boolean {
    if (!this.trails.length) return false;
    const s = this.app.camera.scale;
    this.trails = this.trails.filter((t) => t.endT === null || now - t.endT < FADE_DELAY_MS + FADE_MS);
    for (const t of this.trails) {
      const age = t.endT === null ? 0 : now - t.endT;
      const alpha = age < FADE_DELAY_MS ? 1 : 1 - (age - FADE_DELAY_MS) / FADE_MS;
      if (alpha <= 0 || t.pts.length === 0) continue;
      ctx.globalAlpha = alpha;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const path = new Path2D();
      path.moveTo(t.pts[0][0], t.pts[0][1]);
      for (const [x, y] of t.pts) path.lineTo(x, y);
      if (t.pts.length === 1) path.lineTo(t.pts[0][0] + 0.01, t.pts[0][1]);
      ctx.strokeStyle = 'rgba(255,40,40,0.35)';
      ctx.lineWidth = 16 / s;
      ctx.stroke(path);
      ctx.strokeStyle = '#ff2a2a';
      ctx.lineWidth = 7 / s;
      ctx.stroke(path);
      ctx.strokeStyle = '#ffe0e0';
      ctx.lineWidth = 2.5 / s;
      ctx.stroke(path);
    }
    ctx.globalAlpha = 1;
    // 還有正在淡出的軌跡 → 繼續動畫
    return this.trails.some((t) => t.endT !== null);
  }
}
