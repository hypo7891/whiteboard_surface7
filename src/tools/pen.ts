// 筆與螢光筆（含「畫完停住不放 → 變整齊圖形」）
import { displayColor, isDarkBg } from '../colors';
import { dist, uid } from '../geometry';
import { drawShape, highlighterAlpha, strokeOptions, strokePath } from '../render';
import type { Pt, ShapeItem, StrokeItem } from '../types';
import { recognize, type Recognized } from './recognize';
import type { AppContext, PointerInfo, Tool } from './tool';

/** 筆停住時，在這個螢幕距離內的抖動不算移動 */
const HOLD_JITTER_PX = 6;
/**
 * 筆尖預測：往前估算多少毫秒、最多多長（螢幕像素）。
 * iPad Safari 從筆移動到畫面出現大約慢 2～3 個畫面，所以預測約 2 個畫面。
 */
const PREDICT_AHEAD_MS = 30;
const MAX_PREDICT_PX = 28;
/** 用最近這段時間內的取樣點平均速度，預測比較穩定 */
const VELOCITY_WINDOW_MS = 40;

interface InkPresenter {
  updateInkTrailStartPoint(e: PointerEvent, style: { color: string; diameter: number }): void;
}

export class PenTool implements Tool {
  readonly id = 'pen' as const;
  private active = false;
  private pts: Pt[] = [];
  private kind: StrokeItem['kind'] = 'pen';
  private color = '#000';
  private size = 4;
  private screenSize = 4;
  private sim = false;
  private snapped: Recognized | null = null;
  private holdTimer = 0;
  private anchor: [number, number] = [0, 0];
  private presenter: InkPresenter | null = null;
  /** 預測的筆尖位置（只畫在畫面上，不存檔） */
  private predicted: Pt[] = [];
  /** 最近幾個真實取樣點，用來自己估算預測位置 */
  private recent: PointerInfo[] = [];

  constructor(private app: AppContext) {
    app.renderer.addOverlay((ctx) => this.drawOverlay(ctx));
    // Edge / Chrome 的 Delegated Ink：讓系統直接畫出最新一小段筆跡，大幅降低延遲感
    const ink = (navigator as unknown as { ink?: { requestPresenter(o: object): Promise<InkPresenter> } }).ink;
    ink
      ?.requestPresenter({ presentationArea: app.renderer.overlayCanvas })
      .then((p) => (this.presenter = p))
      .catch(() => undefined);
  }

  down(p: PointerInfo) {
    const { settings, camera } = this.app;
    const preset = settings.presets[settings.activePreset] ?? settings.presets[0];
    this.app.setSelection([]);
    this.kind = preset.kind;
    this.color = preset.color;
    this.screenSize = preset.size;
    this.size = preset.size / camera.scale;
    this.sim = p.kind !== 'pen';
    this.pts = [[p.x, p.y, this.pressure(p)]];
    this.predicted = [];
    this.recent = [p];
    this.snapped = null;
    this.active = true;
    this.anchor = [p.sx, p.sy];
    this.restartHold();
    this.app.renderer.invalidate('overlay');
  }

  move(list: PointerInfo[]) {
    if (!this.active) return;
    const last = list[list.length - 1];
    if (this.snapped) {
      // 已經變成直線／箭頭：繼續移動可以調整終點
      if (this.snapped.kind === 'line' || this.snapped.kind === 'arrow') {
        this.snapped.pts[2] = last.x;
        this.snapped.pts[3] = last.y;
        this.app.renderer.invalidate('overlay');
      }
      return;
    }
    for (const p of list) this.pts.push([p.x, p.y, this.pressure(p)]);
    this.recent = [...this.recent, ...list].slice(-8);
    if (dist(last.sx, last.sy, this.anchor[0], this.anchor[1]) > HOLD_JITTER_PX) {
      this.anchor = [last.sx, last.sy];
      this.restartHold();
    }
    if (this.presenter && last.kind === 'pen' && this.kind === 'pen') {
      try {
        const dark = isDarkBg(this.app.board.bg.color);
        this.presenter.updateInkTrailStartPoint(last.ev, {
          color: displayColor(this.color, dark),
          diameter: this.screenSize,
        });
      } catch {
        /* 不支援就算了 */
      }
    }
    this.app.renderer.invalidate('overlay');
  }

  up(p: PointerInfo) {
    if (!this.active) return;
    clearTimeout(this.holdTimer);
    this.active = false;
    const highlighter = this.kind === 'highlighter';
    if (this.snapped) {
      const shape: ShapeItem = {
        id: uid(),
        type: 'shape',
        kind: this.snapped.kind,
        pts: this.snapped.pts,
        color: this.color,
        size: this.size * (highlighter ? 1 : 0.85),
        ...(highlighter ? { highlighter: true } : {}),
      };
      this.app.board.add(shape);
    } else {
      if (this.pts.length === 1) this.pts.push([p.x + 0.01, p.y, this.pressure(p)]);
      const stroke: StrokeItem = {
        id: uid(),
        type: 'stroke',
        kind: this.kind,
        color: this.color,
        size: this.size,
        pts: this.pts.map(([x, y, pr]) => [round(x), round(y), Math.round(pr * 1000) / 1000]),
        sim: this.sim,
      };
      this.app.board.add(stroke);
    }
    this.pts = [];
    this.predicted = [];
    this.snapped = null;
  }

  cancel() {
    clearTimeout(this.holdTimer);
    this.active = false;
    this.pts = [];
    this.predicted = [];
    this.snapped = null;
    this.app.renderer.invalidate('overlay');
  }

  /**
   * 筆尖預測：顯示時把線條多畫到筆尖「接下來」的位置，抵銷畫面更新的延遲。
   * 有瀏覽器的預測點就用；沒有（例如 iPad Safari）就用最近的速度估算一小段。
   */
  predict(list: PointerInfo[]) {
    if (!this.active || this.snapped) return;
    const last = this.recent[this.recent.length - 1];
    if (!last) return;
    const maxLen = MAX_PREDICT_PX / this.app.camera.scale;
    let target: [number, number] | null = null;
    if (list.length) {
      const p = list[list.length - 1];
      target = [p.x, p.y];
    } else if (last.kind === 'pen') {
      // 取時間窗內最早的點，用平均速度往前推
      let first: PointerInfo | null = null;
      for (const r of this.recent) {
        if (last.t - r.t <= VELOCITY_WINDOW_MS && r !== last) {
          first = r;
          break;
        }
      }
      const dt = first ? last.t - first.t : 0;
      if (first && dt > 0) {
        const k = PREDICT_AHEAD_MS / dt;
        target = [last.x + (last.x - first.x) * k, last.y + (last.y - first.y) * k];
      }
    }
    this.predicted = [];
    if (target) {
      let dx = target[0] - last.x;
      let dy = target[1] - last.y;
      const len = Math.hypot(dx, dy);
      if (len > maxLen) {
        dx *= maxLen / len;
        dy *= maxLen / len;
      }
      if (len > 0.01) this.predicted = [[last.x + dx, last.y + dy, this.pressure(last)]];
    }
  }

  private pressure(p: PointerInfo): number {
    if (p.kind !== 'pen') return 0.5;
    return p.p > 0 ? p.p : 0.5;
  }

  private restartHold() {
    clearTimeout(this.holdTimer);
    this.holdTimer = window.setTimeout(() => this.trySnap(), this.app.settings.holdToSnapMs);
  }

  private trySnap() {
    if (!this.active || this.snapped || this.pts.length < 3) return;
    const raw = this.pts.map(([x, y]) => [x, y] as [number, number]);
    const r = recognize(raw, 24 / this.app.camera.scale, this.kind === 'highlighter');
    if (r) {
      this.snapped = r;
      this.app.renderer.invalidate('overlay');
    }
  }

  private drawOverlay(ctx: CanvasRenderingContext2D) {
    if (!this.active) return;
    const dark = isDarkBg(this.app.board.bg.color);
    if (this.kind === 'highlighter') ctx.globalAlpha = highlighterAlpha(dark);
    if (this.snapped) {
      const preview: ShapeItem = {
        id: '',
        type: 'shape',
        kind: this.snapped.kind,
        pts: this.snapped.pts,
        color: this.color,
        size: this.size * (this.kind === 'highlighter' ? 1 : 0.85),
      };
      drawShape(ctx, preview, dark);
    } else {
      ctx.fillStyle = displayColor(this.color, dark);
      const pts = this.predicted.length ? this.pts.concat(this.predicted) : this.pts;
      ctx.fill(strokePath(pts, strokeOptions(this.kind, this.size, this.sim, false)));
    }
  }
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}
