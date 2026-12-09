// 白板文件：物件清單、圖片資產、背景，以及復原／重做。
//
// 復原機制很單純：物件不可變，所以每一步只要保存「整個陣列的快照」
// （只複製參照，不複製筆跡資料），復原就是換回上一份陣列。
import type { Background, BoardFile, CameraState, Item } from './types';

const MAX_UNDO = 200;

export type BoardEvent = 'items' | 'bg' | 'meta' | 'load';

export class Board {
  items: readonly Item[] = [];
  assets = new Map<string, string>();
  bg: Background = { color: 'white', grid: 'none' };
  name = '';
  /** 每次內容變動都會遞增，用來判斷要不要自動存檔 */
  revision = 0;

  private undoStack: (readonly Item[])[] = [];
  private redoStack: (readonly Item[])[] = [];
  private listeners = new Set<(e: BoardEvent) => void>();

  on(fn: (e: BoardEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: BoardEvent) {
    if (e !== 'meta') this.revision++;
    for (const fn of this.listeners) fn(e);
  }

  /** 以一步可復原的動作，換成新的物件清單 */
  commit(next: readonly Item[]) {
    if (next === this.items) return;
    this.pushUndo(this.items);
    this.items = next;
    this.emit('items');
  }

  add(...items: Item[]) {
    this.commit([...this.items, ...items]);
  }

  removeIds(ids: Set<string>) {
    this.commit(this.items.filter((it) => !ids.has(it.id)));
  }

  /** 以 id 取代物件（保持原本的上下順序） */
  replace(updated: Item[]) {
    const map = new Map(updated.map((it) => [it.id, it]));
    this.commit(this.items.map((it) => map.get(it.id) ?? it));
  }

  // ---- 「即時預覽」：拖曳、擦除過程中不斷更新，結束時才記成一步 ----
  beginLive(): readonly Item[] {
    return this.items;
  }

  setLive(next: readonly Item[]) {
    this.items = next;
    this.emit('items');
  }

  endLive(snapshot: readonly Item[]) {
    if (this.items !== snapshot) {
      this.pushUndo(snapshot);
      this.emit('meta');
    }
  }

  private pushUndo(snapshot: readonly Item[]) {
    this.undoStack.push(snapshot);
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack = [];
  }

  get canUndo() {
    return this.undoStack.length > 0;
  }
  get canRedo() {
    return this.redoStack.length > 0;
  }

  undo() {
    const prev = this.undoStack.pop();
    if (!prev) return;
    this.redoStack.push(this.items);
    this.items = prev;
    this.emit('items');
  }

  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(this.items);
    this.items = next;
    this.emit('items');
  }

  setBackground(bg: Partial<Background>) {
    this.bg = { ...this.bg, ...bg };
    this.emit('bg');
  }

  rename(name: string) {
    this.name = name;
    this.emit('meta');
  }

  addAsset(id: string, dataUrl: string) {
    this.assets.set(id, dataUrl);
  }

  /** 換成另一塊白板（清空復原紀錄） */
  load(file: BoardFile) {
    this.items = file.items ?? [];
    this.assets = new Map(Object.entries(file.assets ?? {}));
    this.bg = file.bg ?? { color: 'white', grid: 'none' };
    this.name = file.name;
    this.undoStack = [];
    this.redoStack = [];
    this.emit('load');
  }

  reset(name: string, bg: Background) {
    this.load({ app: 'whiteboard-surface7', version: 1, name, bg, items: [], assets: {} });
  }

  toFile(camera?: CameraState): BoardFile {
    // 只存目前用得到的圖片，刪掉的圖片不必占空間
    const used = new Set<string>();
    for (const it of this.items) if (it.type === 'image') used.add(it.asset);
    const assets: Record<string, string> = {};
    for (const id of used) {
      const data = this.assets.get(id);
      if (data) assets[id] = data;
    }
    return {
      app: 'whiteboard-surface7',
      version: 1,
      name: this.name,
      bg: this.bg,
      items: this.items as Item[],
      assets,
      camera,
    };
  }
}
