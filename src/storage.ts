// 自動存檔：第一次選一個資料夾（建議 OneDrive 底下），之後每塊白板自動存成
//   <白板名稱>.whiteboard        白板內容（JSON，含圖片）
//   .thumbs/<白板名稱>.jpg       開啟清單用的縮圖
// 還沒選資料夾時，先暫存在瀏覽器（IndexedDB），選了資料夾後立刻寫進去。
import type { Board } from './board';
import type { Camera } from './camera';
import { canvasToBlob, renderRegion } from './exporter';
import { isEmptyBounds, itemsBounds, padBounds } from './geometry';
import { idbDelete, idbGet, idbSet } from './idb';
import type { ImageStore } from './render';
import type { BoardFile } from './types';

const EXT = '.whiteboard';
const THUMB_DIR = '.thumbs';
/**
 * 存檔會占用網頁一小段時間（iPad 上尤其明顯），寫字時存檔會讓下一筆卡住。
 * 所以要等筆或手指停下這麼久之後才存；切換程式或關閉時則立刻存。
 */
const SAVE_IDLE_MS = 4000;
/** 縮圖要畫整塊白板，等更久沒操作才做 */
const THUMB_IDLE_MS = 12000;

export type SaveStatus = 'no-folder' | 'need-permission' | 'saving' | 'saved' | 'error';

export interface BoardEntry {
  name: string;
  modified: number;
  size: number;
}

type PermHandle = FileSystemDirectoryHandle & {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>;
  values(): AsyncIterable<FileSystemHandle>;
};

export function supportsFolders(): boolean {
  return 'showDirectoryPicker' in window;
}

export function defaultBoardName(d = new Date()): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `白板 ${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}`;
}

export function sanitizeName(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-').replace(/\s+/g, ' ').trim().slice(0, 80);
}

export class Storage {
  dir: PermHandle | null = null;
  status: SaveStatus = 'no-folder';
  /** 目前白板在資料夾中的檔名（不含副檔名）；null = 還沒寫過 */
  private fileName: string | null = null;
  private savedRevision = -1;
  private timer = 0;
  private thumbTimer = 0;
  private thumbDue = false;
  /** 最後一次有筆或手指操作的時間 */
  private lastActivity = 0;
  private saving: Promise<void> | null = null;
  private again = false;
  /** 曾因存檔失敗而暫存草稿，下次成功存檔後要清掉 */
  private draftPending = false;
  private listeners = new Set<(s: SaveStatus) => void>();

  constructor(
    private board: Board,
    private camera: Camera,
    private images: ImageStore,
  ) {
    board.on((e) => {
      if (e === 'items' || e === 'bg' || e === 'meta') this.scheduleSave();
    });
    // 切到別的程式或關閉前，立刻存
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') void this.saveNow().then(() => this.flushThumb());
    });
    window.addEventListener('pagehide', () => void this.saveNow());
    // 記錄操作時間：寫字、拖曳時延後存檔
    const active = () => (this.lastActivity = performance.now());
    window.addEventListener('pointerdown', active, { capture: true, passive: true });
    window.addEventListener('pointerup', active, { capture: true, passive: true });
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.buttons) active();
      },
      { capture: true, passive: true },
    );
  }

  /** 距離上次操作還不夠久 → 回傳還要等多少毫秒；夠久則回傳 0 */
  private idleWait(idleMs: number): number {
    const idle = performance.now() - this.lastActivity;
    return idle >= idleMs ? 0 : idleMs - idle + 50;
  }

  onStatus(fn: (s: SaveStatus) => void) {
    this.listeners.add(fn);
    fn(this.status);
  }

  private setStatus(s: SaveStatus) {
    this.status = s;
    for (const fn of this.listeners) fn(s);
  }

  get hasFolder() {
    return !!this.dir;
  }

  async init() {
    try {
      await navigator.storage?.persist?.();
    } catch {
      /* 忽略 */
    }
    if (!supportsFolders()) return;
    const dir = await idbGet<PermHandle>('dir').catch(() => undefined);
    if (!dir) return this.setStatus('no-folder');
    this.dir = dir;
    const perm = await dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied' as PermissionState);
    this.setStatus(perm === 'granted' ? 'saved' : 'need-permission');
  }

  /** 恢復資料夾權限（必須由使用者點擊觸發） */
  async restorePermission(): Promise<boolean> {
    if (!this.dir) return false;
    const perm = await this.dir.requestPermission({ mode: 'readwrite' }).catch(() => 'denied' as PermissionState);
    if (perm !== 'granted') return false;
    this.setStatus('saved');
    this.scheduleSave(0);
    return true;
  }

  /** 選擇存檔資料夾（必須由使用者點擊觸發） */
  async chooseFolder(): Promise<boolean> {
    const pick = (window as unknown as { showDirectoryPicker(o: object): Promise<PermHandle> }).showDirectoryPicker;
    let dir: PermHandle;
    try {
      dir = await pick({ id: 'whiteboard-folder', mode: 'readwrite', startIn: 'documents' });
    } catch {
      return false;
    }
    this.dir = dir;
    await idbSet('dir', dir);
    this.fileName = null; // 換資料夾 → 目前白板當成新檔
    this.savedRevision = -1;
    this.setStatus('saved');
    await this.saveNow(true);
    await idbDelete('draft').catch(() => undefined);
    return true;
  }

  /** 安排存檔：等使用者停下來（SAVE_IDLE_MS）才真的存 */
  scheduleSave(delay = SAVE_IDLE_MS) {
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.saveWhenIdle(), delay);
  }

  private saveWhenIdle() {
    const wait = this.idleWait(SAVE_IDLE_MS);
    if (wait > 0) {
      this.timer = window.setTimeout(() => this.saveWhenIdle(), wait);
      return;
    }
    void this.saveNow();
  }

  private scheduleThumb() {
    this.thumbDue = true;
    clearTimeout(this.thumbTimer);
    const run = () => {
      const wait = this.idleWait(THUMB_IDLE_MS);
      if (wait > 0) {
        this.thumbTimer = window.setTimeout(run, wait);
        return;
      }
      this.flushThumb();
    };
    this.thumbTimer = window.setTimeout(run, THUMB_IDLE_MS);
  }

  /** 立刻寫縮圖（若有待寫的） */
  private flushThumb() {
    clearTimeout(this.thumbTimer);
    if (!this.thumbDue || !this.fileName || !this.dir) return;
    this.thumbDue = false;
    void this.writeThumb(this.fileName);
  }

  /** 立刻存檔（若內容沒變則略過） */
  async saveNow(force = false): Promise<void> {
    clearTimeout(this.timer);
    if (this.saving) {
      this.again = true;
      return this.saving;
    }
    this.saving = this.doSave(force).finally(() => {
      this.saving = null;
      if (this.again) {
        this.again = false;
        void this.saveNow();
      }
    });
    return this.saving;
  }

  private async doSave(force: boolean) {
    const rev = this.board.revision;
    if (!force && rev === this.savedRevision) return;
    // 空白而且從沒存過的白板不建立檔案，避免資料夾塞滿空白板
    if (!this.fileName && this.board.items.length === 0) return;

    const file = this.board.toFile(this.camera.state());
    if (!this.dir || this.status === 'need-permission') {
      await idbSet('draft', file).catch(() => undefined);
      this.savedRevision = rev;
      return;
    }
    this.setStatus('saving');
    try {
      if (!this.fileName) this.fileName = await this.uniqueName(sanitizeName(this.board.name) || defaultBoardName());
      if (this.board.name !== this.fileName) this.board.name = this.fileName;
      file.name = this.fileName;
      await this.writeFile(this.fileName + EXT, new Blob([JSON.stringify(file)], { type: 'application/json' }));
      this.savedRevision = rev;
      this.setStatus('saved');
      if (this.draftPending) {
        this.draftPending = false;
        void this.clearDraft();
      }
      this.scheduleThumb();
    } catch (e) {
      console.error('存檔失敗', e);
      const perm = await this.dir.queryPermission({ mode: 'readwrite' }).catch(() => 'denied');
      this.setStatus(perm === 'granted' ? 'error' : 'need-permission');
      await idbSet('draft', file).catch(() => undefined);
      this.draftPending = true;
    }
  }

  private async writeFile(name: string, blob: Blob, dir: FileSystemDirectoryHandle = this.dir!) {
    const fh = await dir.getFileHandle(name, { create: true });
    const ws = await fh.createWritable();
    await ws.write(blob);
    await ws.close();
  }

  private async exists(name: string): Promise<boolean> {
    try {
      await this.dir!.getFileHandle(name);
      return true;
    } catch {
      return false;
    }
  }

  private async uniqueName(base: string): Promise<string> {
    let name = base;
    for (let i = 2; await this.exists(name + EXT); i++) name = `${base} (${i})`;
    return name;
  }

  private async writeThumb(name: string) {
    try {
      const b = itemsBounds(this.board.items);
      if (isEmptyBounds(b)) return;
      const region = padBounds(b, 20);
      const s = 360 / Math.max(region.x1 - region.x0, region.y1 - region.y0);
      const canvas = await renderRegion(this.board, this.images, region, s);
      const blob = await canvasToBlob(canvas, 'image/jpeg', 0.8);
      const td = await this.dir!.getDirectoryHandle(THUMB_DIR, { create: true });
      await this.writeFile(name + '.jpg', blob, td);
    } catch {
      /* 縮圖失敗不影響存檔 */
    }
  }

  /** 改名：寫新檔、刪舊檔 */
  async rename(newName: string): Promise<string | null> {
    const name = sanitizeName(newName);
    if (!name) return '名稱不能是空白';
    if (name === this.fileName) return null;
    if (!this.dir || !this.fileName) {
      this.board.rename(name);
      return null;
    }
    if (await this.exists(name + EXT)) return '已經有同名的白板';
    const old = this.fileName;
    this.fileName = name;
    this.board.rename(name);
    await this.saveNow(true);
    try {
      await this.dir.removeEntry(old + EXT);
      const td = await this.dir.getDirectoryHandle(THUMB_DIR);
      await td.removeEntry(old + '.jpg');
    } catch {
      /* 舊檔刪不掉不影響 */
    }
    return null;
  }

  async list(): Promise<BoardEntry[]> {
    if (!this.dir) return [];
    const out: BoardEntry[] = [];
    for await (const h of this.dir.values()) {
      if (h.kind !== 'file' || !h.name.endsWith(EXT)) continue;
      const f = await (h as FileSystemFileHandle).getFile();
      out.push({ name: h.name.slice(0, -EXT.length), modified: f.lastModified, size: f.size });
    }
    return out.sort((a, b) => b.modified - a.modified);
  }

  async thumbUrl(name: string): Promise<string | null> {
    try {
      const td = await this.dir!.getDirectoryHandle(THUMB_DIR);
      const f = await (await td.getFileHandle(name + '.jpg')).getFile();
      return URL.createObjectURL(f);
    } catch {
      return null;
    }
  }

  async open(name: string): Promise<BoardFile> {
    await this.saveNow();
    const f = await (await this.dir!.getFileHandle(name + EXT)).getFile();
    const data = JSON.parse(await f.text()) as BoardFile;
    if (data.app !== 'whiteboard-surface7') throw new Error('這不是白板檔案');
    data.name = name;
    this.images.clear();
    this.board.load(data);
    this.fileName = name;
    this.savedRevision = this.board.revision;
    if (data.camera) this.camera.set(data.camera);
    return data;
  }

  /** 開一塊新白板（先把目前的存好） */
  async newBoard(bg: BoardFile['bg']) {
    await this.saveNow();
    this.images.clear();
    this.board.reset(defaultBoardName(), bg);
    this.fileName = null;
    this.savedRevision = this.board.revision;
    this.camera.set({ x: 0, y: 0, scale: 1 });
  }

  // ---- 尚未存進資料夾的草稿 ----
  async getDraft(): Promise<BoardFile | undefined> {
    const d = await idbGet<BoardFile>('draft').catch(() => undefined);
    return d && d.items?.length ? d : undefined;
  }

  async openDraft(d: BoardFile) {
    this.images.clear();
    this.board.load(d);
    this.fileName = null;
    this.savedRevision = -1;
    if (d.camera) this.camera.set(d.camera);
    this.scheduleSave(0);
  }

  async clearDraft() {
    await idbDelete('draft').catch(() => undefined);
  }
}
