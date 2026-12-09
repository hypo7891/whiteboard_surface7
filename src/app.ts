// 主程式：建立所有元件並接起來。
import { Board } from './board';
import { Camera } from './camera';
import { canvasToBlob, renderRegion, saveBlobAs } from './exporter';
import { isEmptyBounds, itemsBounds, padBounds } from './geometry';
import { Importer } from './importer';
import { InputRouter } from './input';
import { Renderer } from './render';
import { loadSettings, saveSettings, type Settings } from './settings';
import { defaultBoardName, Storage } from './storage';
import { EraserTool } from './tools/eraser';
import { LaserTool } from './tools/laser';
import { PenTool } from './tools/pen';
import { SelectTool } from './tools/select';
import { TextTool } from './tools/text';
import type { AppContext, Tool, ToolId } from './tools/tool';
import type { Bounds } from './types';
import { toast } from './ui/popover';
import { Toolbar } from './ui/toolbar';

export class App implements AppContext {
  readonly board = new Board();
  readonly camera = new Camera();
  readonly settings: Settings = loadSettings();
  readonly renderer: Renderer;
  readonly storage: Storage;
  readonly importer: Importer;
  readonly input: InputRouter;
  readonly toolbar: Toolbar;
  readonly selection = new Set<string>();

  readonly tools: Record<ToolId, Tool>;
  readonly pen: PenTool;
  readonly eraser: EraserTool;
  readonly select: SelectTool;
  readonly text: TextTool;
  toolId: ToolId = 'pen';
  private toolListeners = new Set<() => void>();

  constructor() {
    const ui = document.getElementById('ui')!;
    this.renderer = new Renderer(
      document.getElementById('bg') as HTMLCanvasElement,
      document.getElementById('main') as HTMLCanvasElement,
      document.getElementById('overlay') as HTMLCanvasElement,
      this.board,
      this.camera,
    );
    this.board.reset(defaultBoardName(), this.settings.lastBg);

    this.pen = new PenTool(this);
    this.eraser = new EraserTool(this);
    this.text = new TextTool(this, ui);
    this.select = new SelectTool(
      this,
      {
        editText: (t) => this.text.edit(t),
        exportSelection: () => void this.exportPng('selection'),
      },
      ui,
    );
    this.tools = { pen: this.pen, eraser: this.eraser, laser: new LaserTool(this), select: this.select, text: this.text };

    this.storage = new Storage(this.board, this.camera, this.renderer.images);
    this.importer = new Importer(this.board, this.camera, (m, ms) => this.toast(m, ms), (ids) => {
      this.setTool('select');
      this.setSelection(ids);
    });
    this.input = new InputRouter(
      document.getElementById('overlay')!,
      this,
      this.camera,
      () => this.tools[this.toolId],
      this.eraser,
      this.select,
    );
    this.toolbar = new Toolbar(this, ui);

    // 刪掉的物件不能還留在選取裡
    this.board.on((e) => {
      if (e !== 'items' && e !== 'load') return;
      if (!this.selection.size) return;
      const ids = new Set(this.board.items.map((it) => it.id));
      let changed = false;
      for (const id of this.selection) {
        if (!ids.has(id)) {
          this.selection.delete(id);
          changed = true;
        }
      }
      if (changed) this.renderer.invalidate('overlay');
    });

    this.bindKeys();
    this.bindDrop();
  }

  async start() {
    await this.storage.init();
    const draft = await this.storage.getDraft();
    if (draft) {
      this.toast(`有一塊尚未存進資料夾的白板「${draft.name}」`, 12000, {
        label: '開啟',
        run: () => void this.storage.openDraft(draft),
      });
    }
  }

  // ---- AppContext ----
  setSelection(ids: Iterable<string>) {
    this.selection.clear();
    for (const id of ids) this.selection.add(id);
    this.renderer.invalidate('overlay');
  }

  toast(msg: string, ms?: number, action?: { label: string; run: () => void }) {
    toast(msg, ms, action);
  }

  // ---- 工具 ----
  setTool(id: ToolId) {
    if (id === this.toolId) return;
    this.tools[this.toolId].deactivate?.();
    this.toolId = id;
    for (const fn of this.toolListeners) fn();
  }

  onToolChange(fn: () => void) {
    this.toolListeners.add(fn);
  }

  usePreset(i: number) {
    this.settings.activePreset = i;
    saveSettings(this.settings);
    if (this.toolId !== 'pen') this.setTool('pen');
    else for (const fn of this.toolListeners) fn();
  }

  // ---- 檢視 ----
  fitContent() {
    const b = itemsBounds(this.board.items);
    if (isEmptyBounds(b)) this.camera.set({ x: 0, y: 0, scale: 1 });
    else this.camera.fit(b);
  }

  // ---- 匯出 ----
  async exportPng(target: 'all' | 'view' | 'selection') {
    let region: Bounds;
    let items = this.board.items;
    if (target === 'view') region = this.camera.view();
    else {
      if (target === 'selection') items = items.filter((it) => this.selection.has(it.id));
      const b = itemsBounds(items);
      if (isEmptyBounds(b)) {
        this.toast('沒有可以匯出的內容');
        return;
      }
      region = padBounds(b, 30);
    }
    // 至少用螢幕上看到的解析度，且不低於 2 倍，確保投影或列印清楚
    const px = Math.max(2, this.camera.scale * this.renderer.dpr);
    const canvas = await renderRegion(this.board, this.renderer.images, region, px, items);
    const blob = await canvasToBlob(canvas);
    const suffix = target === 'selection' ? ' 局部' : target === 'view' ? ' 畫面' : '';
    const ok = await saveBlobAs(blob, `${this.board.name}${suffix}.png`);
    if (ok) this.toast('已匯出圖片');
  }

  // ---- 鍵盤與拖放 ----
  private bindKeys() {
    window.addEventListener('keydown', (e) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return;
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        this.board.undo();
      } else if (mod && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) {
        e.preventDefault();
        this.board.redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && this.selection.size) {
        e.preventDefault();
        this.select.deleteSelection();
      } else if (mod && e.key.toLowerCase() === 'd' && this.selection.size) {
        e.preventDefault();
        this.select.duplicateSelection();
      } else if (e.key === 'Escape') {
        this.setSelection([]);
      } else if (mod && e.key === '0') {
        e.preventDefault();
        this.fitContent();
      }
    });
    window.addEventListener('paste', (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      void this.importer.handlePaste(e).then((done) => {
        if (!done) {
          const text = e.clipboardData?.getData('text/plain');
          if (text) {
            const v = this.camera.view();
            this.text.create(v.x0 + (v.x1 - v.x0) * 0.3, (v.y0 + v.y1) / 2);
            requestAnimationFrame(() => {
              const ta = document.querySelector<HTMLTextAreaElement>('.text-editor');
              if (ta) ta.value = text;
            });
          }
        }
      });
    });
  }

  private bindDrop() {
    window.addEventListener('dragover', (e) => e.preventDefault());
    window.addEventListener('drop', (e) => {
      e.preventDefault();
      if (e.dataTransfer?.files.length) void this.importer.importFiles(e.dataTransfer.files);
    });
  }
}
