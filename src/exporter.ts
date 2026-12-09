// 匯出 PNG：整張白板、目前畫面、或圈選的範圍。
import type { Board } from './board';
import { drawBackground, drawItems, type ImageStore } from './render';
import type { Bounds, Item } from './types';

const MAX_SIDE_PX = 8192;

/** 把指定範圍畫成 canvas（pxPerWorld：每個世界單位幾個像素） */
export async function renderRegion(
  board: Board,
  images: ImageStore,
  region: Bounds,
  pxPerWorld: number,
  items: readonly Item[] = board.items,
): Promise<HTMLCanvasElement> {
  await images.ready(items);
  const ww = region.x1 - region.x0;
  const wh = region.y1 - region.y0;
  let s = pxPerWorld;
  if (Math.max(ww, wh) * s > MAX_SIDE_PX) s = MAX_SIDE_PX / Math.max(ww, wh);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(ww * s));
  canvas.height = Math.max(1, Math.round(wh * s));
  const ctx = canvas.getContext('2d')!;
  drawBackground(ctx, board.bg, region, s, canvas.width, canvas.height);
  ctx.setTransform(s, 0, 0, s, -region.x0 * s, -region.y0 * s);
  drawItems(ctx, items, region, board.bg, images);
  return canvas;
}

export function canvasToBlob(canvas: HTMLCanvasElement, type = 'image/png', quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('無法產生圖片'))), type, quality),
  );
}

/** 讓使用者選位置存檔；不支援時改用下載 */
export async function saveBlobAs(blob: Blob, suggestedName: string): Promise<boolean> {
  const w = window as unknown as {
    showSaveFilePicker?: (o: object) => Promise<FileSystemFileHandle>;
  };
  if (w.showSaveFilePicker) {
    try {
      const handle = await w.showSaveFilePicker({
        suggestedName,
        id: 'wb-export',
        startIn: 'pictures',
        types: [{ description: 'PNG 圖片', accept: { 'image/png': ['.png'] } }],
      });
      const ws = await handle.createWritable();
      await ws.write(blob);
      await ws.close();
      return true;
    } catch (e) {
      if ((e as DOMException).name === 'AbortError') return false;
      // 其他錯誤：退回下載
    }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}
