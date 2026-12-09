// 浮動工具列：可拖曳、可收合。按鈕都至少 48px，方便手指和筆點選。
import type { App } from '../app';
import { BG_COLORS, BG_LABELS, HIGHLIGHTER_COLORS, PEN_COLORS } from '../colors';
import { HIGHLIGHTER_SIZES, PEN_SIZES, saveSettings, type PenPreset } from '../settings';
import { supportsFolders, type SaveStatus } from '../storage';
import type { ToolId } from '../tools/tool';
import type { BgColor, GridKind } from '../types';
import { ICONS } from './icons';
import { closePopover, confirmDialog, openDialog, openPopover } from './popover';

const LONG_PRESS_MS = 480;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

function button(icon: string, title: string, onClick: (b: HTMLButtonElement) => void): HTMLButtonElement {
  const b = el('button', 'tb-btn', icon);
  b.title = title;
  b.setAttribute('aria-label', title);
  b.addEventListener('click', () => onClick(b));
  return b;
}

export class Toolbar {
  private root: HTMLDivElement;
  private body: HTMLDivElement;
  private presetBtns: HTMLButtonElement[] = [];
  private toolBtns = new Map<ToolId, HTMLButtonElement>();
  private undoBtn!: HTMLButtonElement;
  private redoBtn!: HTMLButtonElement;
  private fingerBtn!: HTMLButtonElement;
  private menuBtn!: HTMLButtonElement;
  private presetWrap!: HTMLDivElement;
  private banner: HTMLDivElement;
  private zoomPill: HTMLDivElement;

  constructor(
    private app: App,
    ui: HTMLElement,
  ) {
    this.root = el('div', 'toolbar');
    this.body = el('div', 'tb-body');
    this.root.appendChild(this.body);
    ui.appendChild(this.root);
    this.build();

    this.banner = el('div', 'banner');
    this.banner.hidden = true;
    ui.appendChild(this.banner);

    this.zoomPill = el('div', 'zoom-pill');
    ui.appendChild(this.zoomPill);
    this.buildZoomPill();

    app.onToolChange(() => this.refresh());
    app.board.on(() => this.refreshUndo());
    app.input.onFingerMode((m) => this.setFingerMode(m));
    app.storage.onStatus((s) => this.setSaveStatus(s));
    app.camera.onChange(() => this.refreshZoom());
    window.addEventListener('resize', () => this.applyPosition());
    this.refresh();
    this.applyPosition();
  }

  // ---------------- 建立 ----------------
  private build() {
    const { app } = this;
    this.body.replaceChildren();

    // 拖曳把手 + 收合
    const head = el('div', 'tb-head');
    const grip = el('div', 'tb-grip', ICONS.grip);
    grip.title = '拖曳移動工具列';
    this.bindDrag(grip);
    const collapse = button(ICONS.collapse, '收起工具列', () => this.setCollapsed(true));
    collapse.classList.add('small');
    head.append(grip, collapse);
    this.body.appendChild(head);

    // 常用筆
    this.presetWrap = el('div', 'tb-group');
    this.body.appendChild(this.presetWrap);
    this.buildPresets();

    // 工具
    const tools = el('div', 'tb-group');
    const addTool = (id: ToolId, icon: string, title: string, onActiveClick?: (b: HTMLButtonElement) => void) => {
      const b = button(icon, title, (btn) => {
        if (btn.dataset.longPressed) {
          delete btn.dataset.longPressed;
          return;
        }
        if (app.toolId === id && onActiveClick) onActiveClick(btn);
        else app.setTool(id);
      });
      this.toolBtns.set(id, b);
      tools.appendChild(b);
      return b;
    };
    addTool('laser', ICONS.laser, '雷射筆');
    const eraserBtn = addTool('eraser', ICONS.eraser, '橡皮擦（再點一次可切換模式）', (b) => this.eraserPopover(b));
    this.bindLongPress(eraserBtn, () => this.eraserPopover(eraserBtn));
    addTool('select', ICONS.select, '圈選');
    addTool('text', ICONS.text, '文字');
    tools.appendChild(button(ICONS.image, '插入圖片或 PDF', () => this.pickFiles()));
    this.body.appendChild(tools);

    // 復原 / 重做
    const hist = el('div', 'tb-group tb-row');
    this.undoBtn = button(ICONS.undo, '復原', () => app.board.undo());
    this.redoBtn = button(ICONS.redo, '重做', () => app.board.redo());
    hist.append(this.undoBtn, this.redoBtn);
    this.body.appendChild(hist);

    // 其他
    const misc = el('div', 'tb-group');
    misc.appendChild(button(ICONS.background, '背景', (b) => this.bgPopover(b)));
    this.menuBtn = button(ICONS.menu, '檔案與設定', (b) => this.menuPopover(b));
    this.menuBtn.classList.add('has-dot');
    misc.appendChild(this.menuBtn);
    this.fingerBtn = button(ICONS.hand, '', () => app.input.toggleFingerMode());
    this.fingerBtn.classList.add('finger');
    misc.appendChild(this.fingerBtn);
    this.body.appendChild(misc);

    // 收合時的小按鈕
    const mini = el('button', 'tb-mini');
    mini.title = '展開工具列';
    mini.addEventListener('click', () => {
      if (!this.dragMoved) this.setCollapsed(false);
    });
    this.bindDrag(mini);
    this.root.appendChild(mini);
  }

  private buildPresets() {
    const { app } = this;
    this.presetWrap.replaceChildren();
    this.presetBtns = app.settings.presets.map((p, i) => {
      const b = el('button', 'tb-btn preset');
      b.setAttribute('aria-label', p.kind === 'highlighter' ? '螢光筆' : '筆');
      this.paintPreset(b, p);
      b.addEventListener('click', () => {
        if (b.dataset.longPressed) {
          delete b.dataset.longPressed;
          return;
        }
        if (app.toolId === 'pen' && app.settings.activePreset === i) this.presetPopover(b, i);
        else {
          closePopover();
          app.usePreset(i);
        }
      });
      this.bindLongPress(b, () => {
        app.usePreset(i);
        this.presetPopover(b, i);
      });
      this.presetWrap.appendChild(b);
      return b;
    });
  }

  private paintPreset(b: HTMLButtonElement, p: PenPreset) {
    if (p.kind === 'highlighter') {
      b.innerHTML = `<span class="hl-swatch" style="background:${p.color}"></span>${ICONS.highlighter}`;
      b.title = '螢光筆（再點一次可改顏色粗細）';
    } else {
      const d = Math.max(6, Math.min(22, p.size * 1.8 + 4));
      b.innerHTML = `<span class="dot" style="width:${d}px;height:${d}px;background:${p.color}"></span>`;
      b.title = '筆（再點一次可改顏色粗細）';
    }
  }

  private buildZoomPill() {
    const fit = el('button', 'pill-btn', ICONS.fit);
    fit.title = '顯示全部內容';
    fit.addEventListener('click', () => this.app.fitContent());
    const pct = el('button', 'pill-btn pct');
    pct.title = '回到 100%';
    pct.addEventListener('click', () => {
      const c = this.app.camera;
      c.zoomAt(c.width / 2, c.height / 2, 1 / c.scale);
    });
    this.zoomPill.append(fit, pct);
    this.refreshZoom();
  }

  // ---------------- 狀態更新 ----------------
  private refresh() {
    const { app } = this;
    this.presetBtns.forEach((b, i) =>
      b.classList.toggle('active', app.toolId === 'pen' && app.settings.activePreset === i),
    );
    for (const [id, b] of this.toolBtns) b.classList.toggle('active', app.toolId === id);
    const p = app.settings.presets[app.settings.activePreset];
    const mini = this.root.querySelector<HTMLElement>('.tb-mini')!;
    mini.style.setProperty('--c', p?.color ?? '#333');
    this.refreshUndo();
  }

  private refreshUndo() {
    this.undoBtn.disabled = !this.app.board.canUndo;
    this.redoBtn.disabled = !this.app.board.canRedo;
  }

  private refreshZoom() {
    const pct = this.zoomPill.querySelector('.pct');
    if (pct) pct.textContent = Math.round(this.app.camera.scale * 100) + '%';
  }

  private setFingerMode(m: 'navigate' | 'draw') {
    this.fingerBtn.innerHTML = m === 'draw' ? ICONS.fingerDraw : ICONS.hand;
    this.fingerBtn.classList.toggle('active', m === 'draw');
    this.fingerBtn.title =
      m === 'draw'
        ? '手指：可以畫（用筆之後自動改回拖曳）。點一下切換'
        : '手指：拖曳與縮放（一段時間沒用筆，手指就能畫）。點一下切換';
  }

  private setSaveStatus(s: SaveStatus) {
    this.menuBtn.dataset.status = s;
    const b = this.banner;
    if (s === 'need-permission') {
      b.hidden = false;
      b.replaceChildren(el('span', '', '自動存檔已暫停：需要再次允許存取存檔資料夾'));
      const btn = el('button', 'primary', '允許');
      btn.addEventListener('click', async () => {
        if (!(await this.app.storage.restorePermission())) this.app.toast('沒有取得權限，內容暫存在瀏覽器裡');
      });
      b.appendChild(btn);
    } else {
      b.hidden = true;
    }
  }

  // ---------------- 面板 ----------------
  private presetPopover(anchor: HTMLButtonElement, index: number) {
    const { app } = this;
    openPopover(anchor, (pop) => {
      const render = () => {
        const p = app.settings.presets[index];
        pop.replaceChildren();
        const kindRow = el('div', 'seg');
        (['pen', 'highlighter'] as const).forEach((k) => {
          const b = el('button', p.kind === k ? 'on' : '', k === 'pen' ? '筆' : '螢光筆');
          b.addEventListener('click', () => {
            if (p.kind === k) return;
            p.kind = k;
            p.color = k === 'pen' ? '#1d1d1f' : HIGHLIGHTER_COLORS[0];
            p.size = k === 'pen' ? PEN_SIZES[1] : HIGHLIGHTER_SIZES[1];
            changed();
          });
          kindRow.appendChild(b);
        });
        pop.appendChild(kindRow);

        pop.appendChild(el('div', 'pop-label', '顏色'));
        const colors = el('div', 'swatches');
        for (const c of p.kind === 'pen' ? PEN_COLORS : HIGHLIGHTER_COLORS) {
          const b = el('button', 'swatch' + (c === p.color ? ' on' : ''));
          b.style.background = c;
          b.setAttribute('aria-label', c);
          b.addEventListener('click', () => {
            p.color = c;
            changed();
          });
          colors.appendChild(b);
        }
        pop.appendChild(colors);

        pop.appendChild(el('div', 'pop-label', '粗細'));
        const sizes = el('div', 'swatches');
        for (const s of p.kind === 'pen' ? PEN_SIZES : HIGHLIGHTER_SIZES) {
          const b = el('button', 'size' + (s === p.size ? ' on' : ''));
          const d = p.kind === 'pen' ? s * 1.8 + 3 : s * 0.8;
          b.innerHTML = `<span style="width:${d}px;height:${d}px;background:${p.color}"></span>`;
          b.addEventListener('click', () => {
            p.size = s;
            changed();
          });
          sizes.appendChild(b);
        }
        pop.appendChild(sizes);
      };
      const changed = () => {
        saveSettings(app.settings);
        this.paintPreset(this.presetBtns[index], app.settings.presets[index]);
        this.refresh();
        render();
      };
      render();
    });
  }

  private eraserPopover(anchor: HTMLButtonElement) {
    const { app } = this;
    app.setTool('eraser');
    openPopover(anchor, (pop) => {
      const render = () => {
        pop.replaceChildren();
        const seg = el('div', 'seg vertical');
        (
          [
            ['partial', '局部擦除', '只擦掉碰到的部分'],
            ['stroke', '整筆刪除', '碰到哪一筆就刪整筆'],
          ] as const
        ).forEach(([mode, label, hint]) => {
          const b = el('button', app.settings.eraserMode === mode ? 'on' : '', `${label}<small>${hint}</small>`);
          b.addEventListener('click', () => {
            app.settings.eraserMode = mode;
            saveSettings(app.settings);
            render();
          });
          seg.appendChild(b);
        });
        pop.appendChild(seg);
        pop.appendChild(el('div', 'pop-hint', '筆尾一律是「整筆刪除」。橡皮擦不會擦掉圖片和文字。'));
        const clear = el('button', 'danger wide', '清除全部內容');
        clear.addEventListener('click', async () => {
          closePopover();
          if (!app.board.items.length) return;
          if (await confirmDialog('要清除白板上的所有內容嗎？（可以按「復原」找回來）', '清除全部')) {
            app.board.commit([]);
          }
        });
        pop.appendChild(clear);
      };
      render();
    });
  }

  private bgPopover(anchor: HTMLButtonElement) {
    const { app } = this;
    openPopover(anchor, (pop) => {
      const render = () => {
        const bg = app.board.bg;
        pop.replaceChildren(el('div', 'pop-label', '底色'));
        const colors = el('div', 'swatches');
        (Object.keys(BG_COLORS) as BgColor[]).forEach((c) => {
          const b = el('button', 'swatch big' + (bg.color === c ? ' on' : ''));
          b.style.background = BG_COLORS[c];
          b.title = BG_LABELS[c];
          b.setAttribute('aria-label', BG_LABELS[c]);
          b.addEventListener('click', () => set({ color: c }));
          colors.appendChild(b);
        });
        pop.appendChild(colors);
        pop.appendChild(el('div', 'pop-label', '格線'));
        const grids = el('div', 'seg');
        (
          [
            ['none', '無'],
            ['square', '方格'],
            ['dot', '點陣'],
          ] as [GridKind, string][]
        ).forEach(([g, label]) => {
          const b = el('button', bg.grid === g ? 'on' : '', label);
          b.addEventListener('click', () => set({ grid: g }));
          grids.appendChild(b);
        });
        pop.appendChild(grids);
      };
      const set = (patch: Partial<typeof app.board.bg>) => {
        app.board.setBackground(patch);
        app.settings.lastBg = app.board.bg;
        saveSettings(app.settings);
        render();
      };
      render();
    });
  }

  private menuPopover(anchor: HTMLButtonElement) {
    const { app } = this;
    const storage = app.storage;
    openPopover(anchor, (pop) => {
      pop.classList.add('menu');
      // 白板名稱
      const nameRow = el('div', 'name-row');
      const input = el('input', 'name-input');
      input.value = app.board.name;
      input.setAttribute('aria-label', '白板名稱');
      const commitName = async () => {
        const err = await storage.rename(input.value);
        if (err) {
          app.toast(err);
          input.value = app.board.name;
        }
      };
      input.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') input.blur();
        e.stopPropagation();
      });
      input.addEventListener('change', () => void commitName());
      nameRow.appendChild(input);
      pop.appendChild(nameRow);

      const statusText: Record<SaveStatus, string> = {
        'no-folder': supportsFolders() ? '尚未選擇存檔資料夾（暫存在瀏覽器）' : '此瀏覽器不支援資料夾存檔，暫存在瀏覽器',
        'need-permission': '需要再次允許存取資料夾',
        saving: '存檔中…',
        saved: `已自動存到「${storage.dir?.name ?? ''}」`,
        error: '存檔失敗，內容暫存在瀏覽器',
      };
      pop.appendChild(el('div', 'pop-hint status-' + storage.status, statusText[storage.status]));

      const item = (label: string, run: () => void, cls = '') => {
        const b = el('button', 'menu-item ' + cls, label);
        b.addEventListener('click', () => {
          closePopover();
          run();
        });
        pop.appendChild(b);
      };
      item('＋ 新白板', () => void storage.newBoard(app.settings.lastBg));
      if (storage.hasFolder) item('開啟白板…', () => void this.openBoardsDialog());
      if (supportsFolders()) {
        item(storage.hasFolder ? '變更存檔資料夾…' : '選擇存檔資料夾…', async () => {
          if (await storage.chooseFolder()) app.toast(`之後會自動存到「${storage.dir?.name}」`);
        });
      }
      pop.appendChild(el('div', 'pop-sep'));
      item('匯出圖片：整張白板', () => void app.exportPng('all'));
      item('匯出圖片：目前畫面', () => void app.exportPng('view'));
      pop.appendChild(el('div', 'pop-sep'));
      item(document.fullscreenElement ? '離開全螢幕' : '全螢幕', () => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => undefined);
      });
      item('操作說明', () => this.helpDialog());
    });
  }

  private async openBoardsDialog() {
    const { app } = this;
    const list = await app.storage.list();
    const urls: string[] = [];
    openDialog('開啟白板', (body, close) => {
      if (!list.length) {
        body.appendChild(el('p', 'pop-hint', '資料夾裡還沒有白板。'));
        return;
      }
      const grid = el('div', 'board-grid');
      for (const entry of list) {
        const card = el('button', 'board-card');
        const thumb = el('div', 'thumb');
        const name = el('div', 'board-name');
        name.textContent = entry.name;
        const date = el('div', 'board-date', new Date(entry.modified).toLocaleString('zh-TW', { dateStyle: 'short', timeStyle: 'short' }));
        card.append(thumb, name, date);
        void app.storage.thumbUrl(entry.name).then((u) => {
          if (u) {
            urls.push(u);
            thumb.style.backgroundImage = `url("${u}")`;
          }
        });
        card.addEventListener('click', async () => {
          close();
          urls.forEach((u) => URL.revokeObjectURL(u));
          try {
            await app.storage.open(entry.name);
          } catch (e) {
            app.toast('開啟失敗：' + (e as Error).message);
          }
        });
        grid.appendChild(card);
      }
      body.appendChild(grid);
    });
  }

  private helpDialog() {
    openDialog('操作說明', (body) => {
      body.innerHTML = `
        <table class="help">
          <tr><th>筆尖</th><td>使用目前選的工具</td></tr>
          <tr><th>筆尾</th><td>整筆刪除</td></tr>
          <tr><th>筆的側鍵</th><td>按著畫圈＝圈選</td></tr>
          <tr><th>單指</th><td>拖曳畫布。超過 ${Math.round(this.app.settings.fingerIdleMs / 1000)} 秒沒用筆，單指可以畫（工具列的手形圖示會變）</td></tr>
          <tr><th>雙指</th><td>拖曳＋縮放</td></tr>
          <tr><th>畫完停住</th><td>筆停在螢幕上約半秒 → 變成整齊的直線、箭頭、圓、三角形、方形</td></tr>
          <tr><th>常用筆</th><td>點一下切換；已選取時再點一下（或長按）可改顏色和粗細</td></tr>
          <tr><th>圈選後</th><td>拖曳移動、拉右下角圓點縮放，上方選單可複製、刪除、匯出圖片</td></tr>
          <tr><th>文字</th><td>點一下放文字框；圈選工具下連點兩下文字可修改</td></tr>
          <tr><th>貼上</th><td>Ctrl+V 可貼上截圖；也可以把圖片、PDF 拖進來</td></tr>
          <tr><th>鍵盤</th><td>Ctrl+Z 復原、Ctrl+Y 重做、Delete 刪除選取、Ctrl+0 顯示全部</td></tr>
        </table>`;
    });
  }

  private pickFiles() {
    const input = el('input');
    input.type = 'file';
    input.accept = 'image/*,application/pdf,.pdf';
    input.multiple = true;
    input.addEventListener('change', () => {
      if (input.files?.length) void this.app.importer.importFiles(input.files);
    });
    input.click();
  }

  // ---------------- 拖曳、收合、長按 ----------------
  private dragMoved = false;
  private bindDrag(handle: HTMLElement) {
    let start: { x: number; y: number; ox: number; oy: number } | null = null;
    handle.addEventListener('pointerdown', (e) => {
      const r = this.root.getBoundingClientRect();
      start = { x: e.clientX, y: e.clientY, ox: r.left, oy: r.top };
      this.dragMoved = false;
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (!this.dragMoved && Math.hypot(dx, dy) < 6) return;
      this.dragMoved = true;
      closePopover();
      this.app.settings.toolbar.x = start.ox + dx;
      this.app.settings.toolbar.y = start.oy + dy;
      this.applyPosition();
    });
    const end = () => {
      if (start && this.dragMoved) saveSettings(this.app.settings);
      start = null;
    };
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  }

  private applyPosition() {
    const t = this.app.settings.toolbar;
    this.root.classList.toggle('collapsed', t.collapsed);
    const w = this.root.offsetWidth;
    const h = this.root.offsetHeight;
    let y = t.y < 0 ? (window.innerHeight - h) / 2 : t.y;
    let x = t.x;
    x = Math.max(6, Math.min(window.innerWidth - w - 6, x));
    y = Math.max(6, Math.min(window.innerHeight - h - 6, y));
    this.root.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  private setCollapsed(v: boolean) {
    closePopover();
    const t = this.app.settings.toolbar;
    // 以目前位置為準，收合／展開後不要亂跳
    const r = this.root.getBoundingClientRect();
    t.x = r.left;
    t.y = r.top;
    t.collapsed = v;
    saveSettings(this.app.settings);
    this.applyPosition();
  }

  private bindLongPress(b: HTMLButtonElement, fn: () => void) {
    let timer = 0;
    b.addEventListener('pointerdown', () => {
      timer = window.setTimeout(() => {
        b.dataset.longPressed = '1';
        fn();
      }, LONG_PRESS_MS);
    });
    const clear = () => clearTimeout(timer);
    b.addEventListener('pointerup', clear);
    b.addEventListener('pointerleave', clear);
    b.addEventListener('pointercancel', clear);
    b.addEventListener('contextmenu', (e) => e.preventDefault());
  }
}
