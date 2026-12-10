// 工具介面：每個工具（筆、橡皮擦、圈選…）都實作這幾個方法。
import type { Board } from '../board';
import type { Camera } from '../camera';
import type { Renderer } from '../render';
import type { Settings } from '../settings';

export type InputKind = 'pen' | 'touch' | 'mouse';

export interface PointerInfo {
  /** 世界座標 */
  x: number;
  y: number;
  /** 螢幕座標（CSS 像素） */
  sx: number;
  sy: number;
  /** 壓力 0~1 */
  p: number;
  kind: InputKind;
  t: number;
  /** 原始事件（Delegated Ink 需要） */
  ev: PointerEvent;
}

export interface AppContext {
  board: Board;
  camera: Camera;
  renderer: Renderer;
  settings: Settings;
  /** 目前圈選的物件 id */
  selection: Set<string>;
  setSelection(ids: Iterable<string>): void;
  toast(msg: string, ms?: number): void;
}

export type ToolId = 'pen' | 'eraser' | 'laser' | 'select' | 'text';

export interface Tool {
  readonly id: ToolId;
  down(p: PointerInfo): void;
  /** pts 是這次事件合併的所有取樣點（getCoalescedEvents），最後一個是最新的 */
  move(pts: PointerInfo[]): void;
  /** 瀏覽器預測的下一段位置（只用來顯示，不存進白板）；空陣列表示瀏覽器不支援 */
  predict?(pts: PointerInfo[]): void;
  up(p: PointerInfo): void;
  /** 被打斷（例如手指改成雙指縮放）：放棄這一筆 */
  cancel(): void;
  /** 換成別的工具時呼叫 */
  deactivate?(): void;
}
