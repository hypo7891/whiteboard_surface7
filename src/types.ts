// 白板上所有「物件」的資料型別。
// 規則：物件一律視為「不可變」——要修改時建立新物件（id 不變），
// 這樣復原／重做只要保存陣列快照就好。

/** 筆跡點：[x, y, 壓力 0~1]，座標是「世界座標」（不受縮放影響） */
export type Pt = [number, number, number];

export interface StrokeItem {
  id: string;
  type: 'stroke';
  /** pen = 一般筆；highlighter = 螢光筆（半透明、畫在字下面） */
  kind: 'pen' | 'highlighter';
  color: string;
  /** 世界座標下的筆寬 */
  size: number;
  pts: Pt[];
  /** true = 沒有真實壓力（手指／滑鼠），用速度模擬粗細 */
  sim: boolean;
}

export type ShapeKind = 'line' | 'arrow' | 'ellipse' | 'polygon';

export interface ShapeItem {
  id: string;
  type: 'shape';
  /**
   * line / arrow：pts = [x0, y0, x1, y1]
   * ellipse：pts = [cx, cy, rx, ry]
   * polygon：pts = [x0, y0, x1, y1, ...]（自動封閉）
   */
  kind: ShapeKind;
  pts: number[];
  color: string;
  size: number;
  highlighter?: boolean;
}

export interface ImageItem {
  id: string;
  type: 'image';
  /** 對應 Board.assets 的鍵 */
  asset: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextItem {
  id: string;
  type: 'text';
  x: number;
  y: number;
  text: string;
  color: string;
  fontSize: number;
}

export type Item = StrokeItem | ShapeItem | ImageItem | TextItem;

export type BgColor = 'white' | 'black' | 'green';
export type GridKind = 'none' | 'square' | 'dot';

export interface Background {
  color: BgColor;
  grid: GridKind;
}

export interface CameraState {
  x: number;
  y: number;
  scale: number;
}

/** 存檔格式（.whiteboard 檔案內容就是這個 JSON） */
export interface BoardFile {
  app: 'whiteboard-surface7';
  version: 1;
  name: string;
  bg: Background;
  items: Item[];
  /** 圖片資料：asset id → data URL */
  assets: Record<string, string>;
  camera?: CameraState;
}

export interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
