// 匯入：圖片（檔案、貼上、拖放）與 PDF（每一頁變成一張圖片，由上往下排列）。
import type { Board } from './board';
import type { Camera } from './camera';
import { uid } from './geometry';
import type { ImageItem } from './types';

const MAX_IMAGE_SIDE = 2400;
const PDF_PAGE_PX = 1800;
const PDF_GAP = 40;

function readAsDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** 太大的圖片先縮小，避免存檔檔案過大 */
async function normalizeImage(blob: Blob): Promise<{ url: string; w: number; h: number }> {
  const bmp = await createImageBitmap(blob);
  const { width, height } = bmp;
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(width, height));
  if (scale === 1 && blob.size < 3_000_000) {
    bmp.close();
    return { url: await readAsDataUrl(blob), w: width, h: height };
  }
  const c = document.createElement('canvas');
  c.width = Math.round(width * scale);
  c.height = Math.round(height * scale);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const type = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
  return { url: c.toDataURL(type, 0.9), w: c.width, h: c.height };
}

export class Importer {
  constructor(
    private board: Board,
    private camera: Camera,
    private toast: (msg: string, ms?: number) => void,
    private onPlaced: (ids: string[]) => void,
  ) {}

  async importFiles(files: Iterable<File>) {
    for (const f of files) {
      if (f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf')) await this.importPdf(f);
      else if (f.type.startsWith('image/')) await this.importImage(f);
      else this.toast(`無法匯入「${f.name}」：只支援圖片和 PDF`);
    }
  }

  /** 圖片放在畫面中央，寬度約為畫面的六成 */
  async importImage(blob: Blob) {
    try {
      const { url, w, h } = await normalizeImage(blob);
      const view = this.camera.view();
      const vw = view.x1 - view.x0;
      const vh = view.y1 - view.y0;
      const s = Math.min((vw * 0.6) / w, (vh * 0.7) / h, 1 / this.camera.scale);
      const iw = w * s;
      const ih = h * s;
      const asset = uid();
      this.board.addAsset(asset, url);
      const item: ImageItem = {
        id: uid(),
        type: 'image',
        asset,
        x: (view.x0 + view.x1) / 2 - iw / 2,
        y: (view.y0 + view.y1) / 2 - ih / 2,
        w: iw,
        h: ih,
      };
      this.board.add(item);
      this.onPlaced([item.id]);
    } catch (e) {
      console.error(e);
      this.toast('圖片匯入失敗');
    }
  }

  async importPdf(file: File) {
    this.toast('正在讀取 PDF…', 60000);
    try {
      const pdfjs = await import('pdfjs-dist');
      const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
      const doc = await task.promise;
      const n = doc.numPages;
      const view = this.camera.view();
      const vw = view.x1 - view.x0;
      const pageW = vw * 0.6;
      const x = (view.x0 + view.x1) / 2 - pageW / 2;
      let y = view.y0 + (view.y1 - view.y0) * 0.08;
      const items: ImageItem[] = [];
      for (let i = 1; i <= n; i++) {
        this.toast(`正在匯入 PDF：第 ${i} / ${n} 頁`, 60000);
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const vp = page.getViewport({ scale: PDF_PAGE_PX / Math.max(base.width, base.height) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(vp.width);
        canvas.height = Math.round(vp.height);
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
        const asset = uid();
        this.board.addAsset(asset, canvas.toDataURL('image/jpeg', 0.88));
        const h = (pageW * canvas.height) / canvas.width;
        items.push({ id: uid(), type: 'image', asset, x, y, w: pageW, h });
        y += h + PDF_GAP / this.camera.scale;
        page.cleanup();
      }
      await task.destroy();
      this.board.add(...items);
      this.toast(`已匯入 ${n} 頁。用手指往下拖可以看到後面的頁面`);
    } catch (e) {
      console.error(e);
      this.toast('PDF 匯入失敗');
    }
  }

  /** 處理 Ctrl+V 貼上（截圖、網頁圖片） */
  async handlePaste(e: ClipboardEvent): Promise<boolean> {
    const items = e.clipboardData?.items;
    if (!items) return false;
    for (const it of items) {
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) {
          await this.importImage(f);
          return true;
        }
      }
    }
    return false;
  }
}
