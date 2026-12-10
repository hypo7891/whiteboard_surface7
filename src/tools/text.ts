// 文字框：點一下放文字框，用鍵盤（或 Windows 的手寫面板）輸入。
// 點在既有文字上可以修改。按 Esc 或點別處結束。
import { displayColor, isDarkBg } from '../colors';
import { hitItem, TEXT_FONT, TEXT_LINE_HEIGHT, uid } from '../geometry';
import type { Item, TextItem } from '../types';
import type { AppContext, PointerInfo, Tool } from './tool';

const DEFAULT_FONT_PX = 30;

export class TextTool implements Tool {
  readonly id = 'text' as const;
  private editor: HTMLTextAreaElement | null = null;
  private editing: { item: TextItem; original: TextItem | null; snapshot: readonly Item[]; index: number } | null = null;

  constructor(
    private app: AppContext,
    private uiRoot: HTMLElement,
  ) {
    app.renderer.afterRender.push(() => this.position());
  }

  get isEditing() {
    return !!this.editing;
  }

  down() {
    /* 在 up 時處理，避免和拖曳混淆 */
  }
  move() {}

  up(p: PointerInfo) {
    if (this.editing) {
      this.finish();
      return;
    }
    const items = this.app.board.items;
    const r = 6 / this.app.camera.scale;
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i];
      if (it.type === 'text' && hitItem(it, p.x, p.y, r)) {
        this.edit(it);
        return;
      }
    }
    this.create(p.x, p.y);
  }

  cancel() {}

  deactivate() {
    this.finish();
  }

  private currentColor(): string {
    const { presets, activePreset } = this.app.settings;
    const pr = presets[activePreset];
    return pr && pr.kind === 'pen' ? pr.color : '#1d1d1f';
  }

  create(x: number, y: number) {
    const fontSize = DEFAULT_FONT_PX / this.app.camera.scale;
    const item: TextItem = {
      id: uid(),
      type: 'text',
      x,
      y: y - fontSize * 0.65,
      text: '',
      color: this.currentColor(),
      fontSize,
    };
    this.open(item, null);
  }

  edit(item: TextItem) {
    this.open(item, item);
  }

  private open(item: TextItem, original: TextItem | null) {
    this.finish();
    const board = this.app.board;
    const snapshot = board.beginLive();
    const index = original ? snapshot.indexOf(original) : -1;
    if (original) board.setLive(snapshot.filter((it) => it !== original));
    this.editing = { item, original, snapshot, index };

    const ta = document.createElement('textarea');
    ta.className = 'text-editor';
    ta.value = item.text;
    ta.spellcheck = false;
    ta.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Escape') this.finish();
    });
    ta.addEventListener('blur', () => this.finish());
    this.uiRoot.appendChild(ta);
    this.editor = ta;
    this.position();
    // iPad 只在使用者操作的事件裡同步呼叫 focus() 才會跳出鍵盤
    ta.focus();
    requestAnimationFrame(() => {
      ta.focus();
      ta.setSelectionRange(ta.value.length, ta.value.length);
    });
  }

  /** 結束編輯並寫回白板 */
  finish() {
    const ed = this.editing;
    const ta = this.editor;
    if (!ed || !ta) return;
    this.editing = null;
    this.editor = null;
    const text = ta.value.replace(/\s+$/, '');
    ta.remove();
    const board = this.app.board;
    if (ed.original && text === ed.original.text) {
      board.setLive(ed.snapshot); // 沒有改變
    } else if (!text) {
      board.endLive(ed.snapshot); // 清空 = 刪除（原本沒有就什麼都不做）
    } else {
      const next = [...board.items];
      const item = { ...ed.item, text };
      if (ed.index >= 0) next.splice(Math.min(ed.index, next.length), 0, item);
      else next.push(item);
      board.setLive(next);
      board.endLive(ed.snapshot);
    }
  }

  private position() {
    const ed = this.editing;
    const ta = this.editor;
    if (!ed || !ta) return;
    const { camera } = this.app;
    const [sx, sy] = camera.toScreen(ed.item.x, ed.item.y);
    const fs = ed.item.fontSize * camera.scale;
    ta.style.left = `${sx - 6}px`;
    ta.style.top = `${sy - 4}px`;
    ta.style.font = `${fs}px/${TEXT_LINE_HEIGHT} ${TEXT_FONT}`;
    ta.style.color = displayColor(ed.item.color, isDarkBg(this.app.board.bg.color));
  }
}
