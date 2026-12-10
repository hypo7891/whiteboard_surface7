// 繪製：把物件畫到 canvas 上。
// 畫面分三層 canvas：
//   bg      背景色與格線（只跟相機有關）
//   main    已完成的物件（內容或相機改變才重畫）
//   overlay 正在畫的筆跡、雷射筆、圈選框等（每一幀都可能重畫）
import { getStroke, type StrokeOptions } from 'perfect-freehand';
import type { Board } from './board';
import type { Camera } from './camera';
import { BG_COLORS, displayColor, gridColor, isDarkBg } from './colors';
import { arrowHead, boundsIntersect, itemBounds, measureText, TEXT_FONT, TEXT_LINE_HEIGHT } from './geometry';
import type { Background, Bounds, ImageItem, Item, Pt, ShapeItem, StrokeItem, TextItem } from './types';

/** 螢光筆透明度：深色底上要亮一點才看得到 */
export function highlighterAlpha(dark: boolean): number {
  return dark ? 0.6 : 0.4;
}
export const GRID_SIZE = 40;

// ---- 筆跡外形 ----
export function strokeOptions(kind: StrokeItem['kind'], size: number, sim: boolean, last: boolean): StrokeOptions {
  if (kind === 'highlighter') {
    return { size, thinning: 0, smoothing: 0.5, streamline: 0.45, simulatePressure: false, last };
  }
  return {
    size,
    thinning: sim ? 0.45 : 0.55,
    smoothing: 0.55,
    // streamline 越大線條越平滑，但線尾會落後筆尖；觸控筆本身已經很穩，用小一點的值
    streamline: sim ? 0.4 : 0.15,
    simulatePressure: sim,
    // Surface Pen 輕壓時也要看得清楚：把壓力往上拉一點
    easing: (t) => Math.sin((Math.min(1, t) * Math.PI) / 2),
    start: { taper: 0, cap: true },
    end: { taper: 0, cap: true },
    last,
  };
}

/** 把 perfect-freehand 的外框點轉成平滑的 Path2D */
export function outlineToPath(outline: number[][]): Path2D {
  const path = new Path2D();
  const n = outline.length;
  if (n < 2) return path;
  path.moveTo(outline[0][0], outline[0][1]);
  for (let i = 0; i < n; i++) {
    const [x0, y0] = outline[i];
    const [x1, y1] = outline[(i + 1) % n];
    path.quadraticCurveTo(x0, y0, (x0 + x1) / 2, (y0 + y1) / 2);
  }
  path.closePath();
  return path;
}

export function strokePath(pts: Pt[], opts: StrokeOptions): Path2D {
  return outlineToPath(getStroke(pts, opts));
}

const pathCache = new WeakMap<StrokeItem, Path2D>();
function cachedStrokePath(s: StrokeItem): Path2D {
  let p = pathCache.get(s);
  if (!p) {
    p = strokePath(s.pts, strokeOptions(s.kind, s.size, s.sim, true));
    pathCache.set(s, p);
  }
  return p;
}

// ---- 圖片快取 ----
export class ImageStore {
  private cache = new Map<string, HTMLImageElement>();
  constructor(
    private board: Board,
    private onLoad: () => void,
  ) {}

  get(asset: string): HTMLImageElement | null {
    let img = this.cache.get(asset);
    if (!img) {
      const src = this.board.assets.get(asset);
      if (!src) return null;
      img = new Image();
      img.decoding = 'async';
      img.onload = () => this.onLoad();
      img.src = src;
      this.cache.set(asset, img);
    }
    return img.complete && img.naturalWidth > 0 ? img : null;
  }

  /** 等所有圖片載入完成（匯出前使用） */
  async ready(items: readonly Item[]): Promise<void> {
    const waits: Promise<unknown>[] = [];
    for (const it of items) {
      if (it.type !== 'image') continue;
      this.get(it.asset);
      const img = this.cache.get(it.asset);
      if (img && !img.complete) waits.push(img.decode().catch(() => undefined));
    }
    await Promise.all(waits);
  }

  clear() {
    this.cache.clear();
  }
}

// ---- 單一物件 ----
function drawStroke(ctx: CanvasRenderingContext2D, s: StrokeItem, dark: boolean) {
  ctx.fillStyle = displayColor(s.color, dark);
  ctx.fill(cachedStrokePath(s));
}

export function drawShape(ctx: CanvasRenderingContext2D, s: ShapeItem, dark: boolean) {
  ctx.strokeStyle = displayColor(s.color, dark);
  ctx.lineWidth = s.size;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const p = s.pts;
  ctx.beginPath();
  switch (s.kind) {
    case 'line':
    case 'arrow':
      ctx.moveTo(p[0], p[1]);
      ctx.lineTo(p[2], p[3]);
      if (s.kind === 'arrow') {
        const h = arrowHead(p[0], p[1], p[2], p[3], s.size);
        ctx.moveTo(h[0][0], h[0][1]);
        ctx.lineTo(h[1][0], h[1][1]);
        ctx.lineTo(h[2][0], h[2][1]);
      }
      break;
    case 'ellipse':
      ctx.ellipse(p[0], p[1], Math.max(0.1, p[2]), Math.max(0.1, p[3]), 0, 0, Math.PI * 2);
      break;
    case 'polygon':
      ctx.moveTo(p[0], p[1]);
      for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      ctx.closePath();
      break;
  }
  ctx.stroke();
}

function drawImageItem(ctx: CanvasRenderingContext2D, it: ImageItem, images: ImageStore) {
  const img = images.get(it.asset);
  if (img) {
    ctx.drawImage(img, it.x, it.y, it.w, it.h);
    // 淡淡的框線：白底上也看得出 PDF 頁面的邊界
    ctx.lineWidth = 1.2 / Math.abs(ctx.getTransform().a || 1);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.strokeRect(it.x, it.y, it.w, it.h);
  } else {
    ctx.fillStyle = 'rgba(128,128,128,0.15)';
    ctx.fillRect(it.x, it.y, it.w, it.h);
  }
}

export function drawText(ctx: CanvasRenderingContext2D, t: TextItem, dark: boolean) {
  const m = measureText(t);
  ctx.fillStyle = displayColor(t.color, dark);
  ctx.font = `${t.fontSize}px ${TEXT_FONT}`;
  ctx.textBaseline = 'top';
  m.lines.forEach((line, i) => {
    ctx.fillText(line, t.x, t.y + i * t.fontSize * TEXT_LINE_HEIGHT + t.fontSize * 0.12);
  });
}

function isHighlighter(it: Item): boolean {
  return (it.type === 'stroke' && it.kind === 'highlighter') || (it.type === 'shape' && !!it.highlighter);
}

/**
 * 把物件畫到 ctx（ctx 必須已經設好世界座標的轉換）。
 * 順序：圖片 → 螢光筆 → 其他筆跡與文字，讓螢光筆疊在字的下面、圖片的上面。
 */
export function drawItems(
  ctx: CanvasRenderingContext2D,
  items: readonly Item[],
  view: Bounds,
  bg: Background,
  images: ImageStore,
) {
  const dark = isDarkBg(bg.color);
  const visible = items.filter((it) => boundsIntersect(itemBounds(it), view));

  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  for (const it of visible) if (it.type === 'image') drawImageItem(ctx, it, images);

  ctx.save();
  ctx.globalAlpha = highlighterAlpha(dark);
  for (const it of visible) {
    if (!isHighlighter(it)) continue;
    if (it.type === 'stroke') drawStroke(ctx, it, dark);
    else if (it.type === 'shape') drawShape(ctx, it, dark);
  }
  ctx.restore();

  for (const it of visible) {
    if (isHighlighter(it)) continue;
    if (it.type === 'stroke') drawStroke(ctx, it, dark);
    else if (it.type === 'shape') drawShape(ctx, it, dark);
    else if (it.type === 'text') drawText(ctx, it, dark);
  }
}

/** 背景色與格線（ctx 為裝置像素，scale/offset 描述世界→裝置） */
export function drawBackground(
  ctx: CanvasRenderingContext2D,
  bg: Background,
  view: Bounds,
  pxPerWorld: number,
  widthPx: number,
  heightPx: number,
) {
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = BG_COLORS[bg.color];
  ctx.fillRect(0, 0, widthPx, heightPx);
  if (bg.grid === 'none') return;

  // 縮得很小時格子太密，就跳過幾條
  let step = GRID_SIZE;
  while (step * pxPerWorld < 14) step *= 2;
  const toX = (wx: number) => (wx - view.x0) * pxPerWorld;
  const toY = (wy: number) => (wy - view.y0) * pxPerWorld;
  const startX = Math.floor(view.x0 / step) * step;
  const startY = Math.floor(view.y0 / step) * step;
  ctx.fillStyle = ctx.strokeStyle = gridColor(bg.color);

  if (bg.grid === 'square') {
    ctx.lineWidth = Math.max(1, pxPerWorld * 0.6);
    ctx.beginPath();
    for (let x = startX; x <= view.x1; x += step) {
      const px = Math.round(toX(x)) + 0.5;
      ctx.moveTo(px, 0);
      ctx.lineTo(px, heightPx);
    }
    for (let y = startY; y <= view.y1; y += step) {
      const py = Math.round(toY(y)) + 0.5;
      ctx.moveTo(0, py);
      ctx.lineTo(widthPx, py);
    }
    ctx.stroke();
  } else {
    const r = Math.max(1.2, Math.min(3, pxPerWorld * 1.6));
    ctx.fillStyle = isDarkBg(bg.color) ? 'rgba(255,255,255,0.3)' : 'rgba(40,60,100,0.3)';
    for (let x = startX; x <= view.x1; x += step) {
      for (let y = startY; y <= view.y1; y += step) {
        ctx.beginPath();
        ctx.arc(toX(x), toY(y), r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
}

// ---- 畫面上的三層 canvas ----
export type OverlayDrawer = (ctx: CanvasRenderingContext2D, now: number) => boolean | void;

export class Renderer {
  dpr = 1;
  private dirtyBg = true;
  private dirtyMain = true;
  private dirtyOverlay = true;
  private raf = 0;
  private overlayDrawers: OverlayDrawer[] = [];
  readonly images: ImageStore;
  /** 每次重畫後呼叫（例如更新圈選選單的位置） */
  afterRender: (() => void)[] = [];

  constructor(
    readonly bgCanvas: HTMLCanvasElement,
    readonly mainCanvas: HTMLCanvasElement,
    readonly overlayCanvas: HTMLCanvasElement,
    readonly board: Board,
    readonly camera: Camera,
  ) {
    this.images = new ImageStore(board, () => this.invalidate('main'));
    // 低延遲模式：Chromium 會讓這層繞過部分合成流程，筆跡更跟手（Safari 會忽略此設定）
    overlayCanvas.getContext('2d', { desynchronized: true });
    board.on((e) => {
      if (e === 'bg') this.invalidate('bg', 'main');
      // 背景只和底色、格線、相機有關；新增筆跡時不用重畫背景
      else if (e === 'items') this.invalidate('main', 'overlay');
      else if (e === 'load') this.invalidate('bg', 'main', 'overlay');
    });
    camera.onChange(() => this.invalidate('bg', 'main', 'overlay'));
    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  /** 加入一個每次重畫 overlay 都會呼叫的函式；回傳 true 表示需要下一幀繼續動畫 */
  addOverlay(fn: OverlayDrawer) {
    this.overlayDrawers.push(fn);
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.dpr = window.devicePixelRatio || 1;
    for (const c of [this.bgCanvas, this.mainCanvas, this.overlayCanvas]) {
      c.width = Math.round(w * this.dpr);
      c.height = Math.round(h * this.dpr);
      c.style.width = w + 'px';
      c.style.height = h + 'px';
    }
    this.camera.resize(w, h);
    this.invalidate('bg', 'main', 'overlay');
  }

  invalidate(...layers: ('bg' | 'main' | 'overlay')[]) {
    for (const l of layers) {
      if (l === 'bg') this.dirtyBg = true;
      if (l === 'main') this.dirtyMain = true;
      if (l === 'overlay') this.dirtyOverlay = true;
    }
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.frame(t));
  }

  /** 把 ctx 設成世界座標 */
  applyWorld(ctx: CanvasRenderingContext2D) {
    const s = this.camera.scale * this.dpr;
    ctx.setTransform(s, 0, 0, s, -this.camera.x * s, -this.camera.y * s);
  }

  private frame(now: number) {
    this.raf = 0;
    const view = this.camera.view();
    if (this.dirtyBg) {
      this.dirtyBg = false;
      const ctx = this.bgCanvas.getContext('2d')!;
      drawBackground(ctx, this.board.bg, view, this.camera.scale * this.dpr, this.bgCanvas.width, this.bgCanvas.height);
    }
    if (this.dirtyMain) {
      const t0 = performance.now();
      this.dirtyMain = false;
      const ctx = this.mainCanvas.getContext('2d')!;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, this.mainCanvas.width, this.mainCanvas.height);
      this.applyWorld(ctx);
      drawItems(ctx, this.board.items, view, this.board.bg, this.images);
      this.maxMainMs = Math.max(this.maxMainMs, performance.now() - t0);
    }
    if (this.dirtyOverlay) this.renderOverlay(now);
    for (const fn of this.afterRender) fn();
  }

  /**
   * 立刻重畫 overlay，不等下一次 requestAnimationFrame。
   * 筆在移動時呼叫，讓最新的筆跡盡早出現在畫面上（iPad 上可少掉一個畫面的延遲）。
   * 背景或主畫面也需要重畫時就不提前，以免各層畫面不同步而閃爍。
   */
  flushOverlay() {
    if (!this.dirtyOverlay || this.dirtyMain || this.dirtyBg) return;
    this.renderOverlay(performance.now());
  }

  /** 畫 overlay 花費的最長毫秒數（診斷面板讀取後歸零） */
  maxOverlayMs = 0;
  /** 重畫主畫面花費的最長毫秒數（診斷面板讀取後歸零） */
  maxMainMs = 0;

  private renderOverlay(now: number) {
    const t0 = performance.now();
    this.dirtyOverlay = false;
    const ctx = this.overlayCanvas.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.overlayCanvas.width, this.overlayCanvas.height);
    let again = false;
    for (const fn of this.overlayDrawers) {
      ctx.save();
      this.applyWorld(ctx);
      if (fn(ctx, now)) again = true;
      ctx.restore();
    }
    if (again) this.invalidate('overlay');
    this.maxOverlayMs = Math.max(this.maxOverlayMs, performance.now() - t0);
  }
}
