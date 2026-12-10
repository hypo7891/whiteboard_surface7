// 輸入路由：決定每一次觸碰要交給哪個工具，還是拿來平移／縮放畫布。
//
//   筆尖          → 目前選的工具
//   筆尾（橡皮擦）→ 整筆刪除
//   筆的側鍵      → 圈選
//   手指          → 自動判斷：最近用過筆（或筆正懸停在螢幕上方）→ 只能拖曳縮放
//                              一段時間沒用筆 → 單指可以畫
//   雙指          → 一律平移＋縮放
//   滑鼠          → 左鍵用工具，中鍵／右鍵拖曳，滾輪捲動，Ctrl+滾輪縮放
import type { Camera } from './camera';
import type { EraserTool } from './tools/eraser';
import type { SelectTool } from './tools/select';
import type { AppContext, InputKind, PointerInfo, Tool } from './tools/tool';

/** 接觸面積大於此值（CSS 像素）視為手掌 */
const PALM_SIZE_PX = 50;
/** 筆懸停的訊號多久沒更新就視為離開 */
const HOVER_TIMEOUT_MS = 4000;

type FingerMode = 'navigate' | 'draw';

interface TouchState {
  x: number;
  y: number;
}

export class InputRouter {
  private lastPenTime = -Infinity;
  private penHovering = false;
  private lastHoverTime = 0;
  /** 使用者手動切成「手指可以畫」（直到下一次用筆） */
  private fingerOverride = false;

  private toolPointer: { id: number; kind: InputKind; tool: Tool; eraserMode?: 'stroke' | 'partial' } | null = null;
  private touches = new Map<number, TouchState>();
  private ignored = new Set<number>();
  private navRef: { cx: number; cy: number; d: number } | null = null;
  private mousePan: { id: number; x: number; y: number } | null = null;
  private fingerModeListeners = new Set<(m: FingerMode) => void>();
  private lastFingerMode: FingerMode | null = null;

  constructor(
    private el: HTMLElement,
    private app: AppContext,
    private camera: Camera,
    private getTool: () => Tool,
    private eraser: EraserTool,
    private select: SelectTool,
  ) {
    el.addEventListener('pointerdown', (e) => this.onDown(e));
    el.addEventListener('pointermove', (e) => this.onMove(e));
    el.addEventListener('pointerup', (e) => this.onUp(e));
    el.addEventListener('pointercancel', (e) => this.onCancel(e));
    el.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'pen' && !this.toolPointer) this.setHover(false);
    });
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    // iPad Safari：只靠 touch-action 擋不住所有系統手勢（選字放大鏡、捲動、邊緣滑動返回、
    // 雙擊縮放），這些手勢會讓 Safari 送出 pointercancel，把正在寫的那一筆中途打斷。
    // 直接取消 touch 事件的預設行為（不影響 pointer 事件）。
    const stop = (e: Event) => {
      if (e.cancelable) e.preventDefault();
    };
    for (const t of ['touchstart', 'touchmove', 'touchend', 'touchcancel']) {
      el.addEventListener(t, stop, { passive: false });
    }
    for (const t of ['gesturestart', 'gesturechange', 'gestureend', 'selectstart', 'dblclick']) {
      el.addEventListener(t, stop);
    }
    el.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    // 定時檢查，讓工具列上的「手指模式」指示會自己切換
    window.setInterval(() => this.emitFingerMode(), 500);
  }

  onFingerMode(fn: (m: FingerMode) => void) {
    this.fingerModeListeners.add(fn);
    fn(this.fingerMode());
  }

  fingerMode(): FingerMode {
    if (this.fingerOverride) return 'draw';
    const now = performance.now();
    if (this.penHovering && now - this.lastHoverTime < HOVER_TIMEOUT_MS) return 'navigate';
    return now - this.lastPenTime > this.app.settings.fingerIdleMs ? 'draw' : 'navigate';
  }

  /** 工具列上點「手指模式」：在兩種模式間切換 */
  toggleFingerMode() {
    if (this.fingerMode() === 'draw') {
      this.fingerOverride = false;
      this.lastPenTime = performance.now();
    } else {
      this.fingerOverride = true;
    }
    this.emitFingerMode();
  }

  private emitFingerMode() {
    const m = this.fingerMode();
    if (m === this.lastFingerMode) return;
    this.lastFingerMode = m;
    for (const fn of this.fingerModeListeners) fn(m);
  }

  private notePen() {
    this.lastPenTime = performance.now();
    this.fingerOverride = false;
    this.emitFingerMode();
  }

  private setHover(v: boolean) {
    this.penHovering = v;
    this.lastHoverTime = performance.now();
    this.emitFingerMode();
  }

  private info(e: PointerEvent): PointerInfo {
    const r = this.el.getBoundingClientRect();
    const sx = e.clientX - r.left;
    const sy = e.clientY - r.top;
    const [x, y] = this.camera.toWorld(sx, sy);
    return { x, y, sx, sy, p: e.pressure, kind: e.pointerType as InputKind, t: e.timeStamp, ev: e };
  }

  private startTool(e: PointerEvent, tool: Tool, eraserMode?: 'stroke' | 'partial') {
    // 點到畫布時，結束文字編輯等焦點
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (tool === this.eraser) this.eraser.mode = eraserMode ?? this.app.settings.eraserMode;
    this.toolPointer = { id: e.pointerId, kind: e.pointerType as InputKind, tool, eraserMode };
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* 有些情況無法捕捉，不影響 */
    }
    tool.down(this.info(e));
    // 落筆的那一點立刻畫出來，不等下一個畫面
    this.app.renderer.flushOverlay();
  }

  private cancelTool() {
    if (!this.toolPointer) return;
    this.toolPointer.tool.cancel();
    this.toolPointer = null;
  }

  /** 決定筆或滑鼠按下時要用哪個工具 */
  private pickTool(e: PointerEvent): { tool: Tool; eraserMode?: 'stroke' | 'partial' } {
    // 筆尾橡皮擦：button 5 / buttons 32
    if (e.pointerType === 'pen' && (e.button === 5 || (e.buttons & 32) !== 0)) {
      return { tool: this.eraser, eraserMode: 'stroke' };
    }
    // 筆的側鍵：button 2 / buttons 2 → 圈選
    if (e.pointerType === 'pen' && (e.button === 2 || (e.buttons & 2) !== 0)) {
      return { tool: this.select };
    }
    const current = this.getTool();
    // 已經有選取時，點在選取範圍上 → 移動／縮放選取的物件
    if (current !== this.select && this.select.hitsSelection(this.info(e).sx, this.info(e).sy)) {
      return { tool: this.select };
    }
    return { tool: current };
  }

  private onDown(e: PointerEvent) {
    e.preventDefault();
    const kind = e.pointerType;

    if (kind === 'pen') {
      this.notePen();
      this.setHover(true);
      // 筆一碰到螢幕，就取消手指正在做的事（手掌誤觸）
      if (this.toolPointer && this.toolPointer.kind === 'touch') this.cancelTool();
      this.touches.forEach((_, id) => this.ignored.add(id));
      this.touches.clear();
      this.navRef = null;
      if (this.toolPointer) return;
      const { tool, eraserMode } = this.pickTool(e);
      this.startTool(e, tool, eraserMode);
      return;
    }

    if (kind === 'mouse') {
      if (e.button === 1 || e.button === 2) {
        this.mousePan = { id: e.pointerId, x: e.clientX, y: e.clientY };
        this.el.setPointerCapture(e.pointerId);
        return;
      }
      if (e.button === 0 && !this.toolPointer) {
        const { tool } = this.pickTool(e);
        this.startTool(e, tool);
      }
      return;
    }

    // ---- 手指 ----
    if (e.width > PALM_SIZE_PX && e.height > PALM_SIZE_PX) {
      this.ignored.add(e.pointerId);
      return;
    }
    // 筆正在畫，或筆正懸停在螢幕上方：手指一律忽略（手掌）
    if ((this.toolPointer && this.toolPointer.kind === 'pen') || this.isPenNear()) {
      this.ignored.add(e.pointerId);
      return;
    }
    this.touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try {
      this.el.setPointerCapture(e.pointerId);
    } catch {
      /* 忽略 */
    }

    if (this.touches.size >= 2) {
      // 第二根手指放下：放棄手指正在畫的那一筆，改成平移縮放
      if (this.toolPointer && this.toolPointer.kind === 'touch') this.cancelTool();
      this.navRef = this.navMetrics();
      return;
    }
    if (this.fingerMode() === 'draw') {
      const { tool } = this.pickTool(e);
      this.startTool(e, tool);
    } else {
      this.navRef = this.navMetrics();
    }
  }

  private isPenNear() {
    return this.penHovering && performance.now() - this.lastHoverTime < HOVER_TIMEOUT_MS;
  }

  private onMove(e: PointerEvent) {
    if (e.pointerType === 'pen') {
      if (!this.toolPointer || this.toolPointer.id !== e.pointerId) {
        // 懸停
        if (e.buttons === 0) this.setHoverQuiet();
      }
    }
    if (this.toolPointer && this.toolPointer.id === e.pointerId) {
      if (e.pointerType === 'pen') this.lastPenTime = performance.now();
      const evs = typeof e.getCoalescedEvents === 'function' ? e.getCoalescedEvents() : [];
      const list = (evs.length ? evs : [e]).map((ce) => this.info(ce));
      this.toolPointer.tool.move(list);
      // 瀏覽器提供的預測點（筆尖接下來可能的位置），讓筆跡看起來跟得上筆尖
      const pred = typeof e.getPredictedEvents === 'function' ? e.getPredictedEvents() : [];
      this.toolPointer.tool.predict?.(pred.map((pe) => this.info(pe)));
      this.app.renderer.flushOverlay();
      return;
    }
    if (this.mousePan && this.mousePan.id === e.pointerId) {
      this.camera.panBy(e.clientX - this.mousePan.x, e.clientY - this.mousePan.y);
      this.mousePan.x = e.clientX;
      this.mousePan.y = e.clientY;
      return;
    }
    const t = this.touches.get(e.pointerId);
    if (t) {
      t.x = e.clientX;
      t.y = e.clientY;
      this.navigate();
    }
  }

  /** 懸停時頻繁觸發，只更新時間，必要時才通知 */
  private setHoverQuiet() {
    const wasNear = this.isPenNear();
    this.penHovering = true;
    this.lastHoverTime = performance.now();
    if (!wasNear) this.emitFingerMode();
  }

  private onUp(e: PointerEvent) {
    if (this.toolPointer && this.toolPointer.id === e.pointerId) {
      const tp = this.toolPointer;
      this.toolPointer = null;
      tp.tool.up(this.info(e));
      if (e.pointerType === 'pen') this.notePen();
      return;
    }
    if (this.mousePan && this.mousePan.id === e.pointerId) {
      this.mousePan = null;
      return;
    }
    this.endTouch(e.pointerId);
  }

  private onCancel(e: PointerEvent) {
    if (this.toolPointer && this.toolPointer.id === e.pointerId) {
      // 系統取消（例如手勢被 Windows 拿走）：保留已畫的內容比丟掉好
      const tp = this.toolPointer;
      this.toolPointer = null;
      tp.tool.up(this.info(e));
      return;
    }
    if (this.mousePan && this.mousePan.id === e.pointerId) this.mousePan = null;
    this.endTouch(e.pointerId);
  }

  private endTouch(id: number) {
    this.ignored.delete(id);
    if (this.touches.delete(id)) {
      this.navRef = this.touches.size ? this.navMetrics() : null;
    }
  }

  private navMetrics() {
    const pts = [...this.touches.values()].slice(0, 2);
    if (pts.length === 1) return { cx: pts[0].x, cy: pts[0].y, d: 0 };
    return {
      cx: (pts[0].x + pts[1].x) / 2,
      cy: (pts[0].y + pts[1].y) / 2,
      d: Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y),
    };
  }

  private navigate() {
    if (!this.navRef || this.toolPointer) return;
    const m = this.navMetrics();
    const r = this.el.getBoundingClientRect();
    if (m.d > 0 && this.navRef.d > 0) {
      this.camera.zoomAt(this.navRef.cx - r.left, this.navRef.cy - r.top, m.d / this.navRef.d);
    }
    this.camera.panBy(m.cx - this.navRef.cx, m.cy - this.navRef.cy);
    this.navRef = m;
  }

  private onWheel(e: WheelEvent) {
    e.preventDefault();
    const r = this.el.getBoundingClientRect();
    if (e.ctrlKey) {
      this.camera.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.01));
    } else {
      const k = e.deltaMode === 1 ? 30 : 1;
      this.camera.panBy(-e.deltaX * k, -e.deltaY * k);
    }
  }
}
