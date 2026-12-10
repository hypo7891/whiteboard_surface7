# 專案說明（給維護程式的 Claude）

教學用白板 PWA，主要在 Surface（Windows + Edge）上以觸控筆和手指操作，投影方式是鏡像。老師也會在 iPad（Safari + Apple Pencil）上使用：Safari 沒有 Delegated Ink、資料夾存檔（File System Access API），筆跡延遲靠較小的 streamline 和筆尖預測（`PenTool.predict`）補償，系統手勢靠 `input.ts` 取消 touch 事件預設行為擋下。使用者是老師，不寫程式；需求由老師提出、在 Surface 上測試，程式由 Claude 撰寫和修改。

- 回覆和程式註解用繁體中文。
- 技術：TypeScript + Vite + 原生 Canvas 2D，不使用 UI 框架。依賴只有 `perfect-freehand`（筆跡外形）和 `pdfjs-dist`（PDF 匯入，動態載入）。
- 指令：`npm run dev`、`npm run build`（含 `tsc --noEmit`）、`npm run deploy`（建置後強制推到 `gh-pages` 分支）。
- 發佈：GitHub Pages 從 `gh-pages` 分支提供，網址 https://hypo7891.github.io/whiteboard_surface7/ 。目前的 gh 登入沒有 `workflow` 權限，所以不使用 GitHub Actions；程式碼推到 `main`，發佈用 `npm run deploy`。

## 已確定的設計決定（改動前先和老師確認）

- 獨立白板為主；「疊在其他程式上畫」留到第二階段（Tauri）。
- 無限畫布；PDF 匯入後每頁是一張一般圖片物件。
- 輸入：筆尖＝目前工具、筆尾＝整筆刪除、側鍵＝圈選；手指自動判斷（最近用過筆或筆懸停 → 只能拖曳縮放；超過 `settings.fingerIdleMs` 沒用筆 → 單指可畫）；雙指一律平移縮放。
- 橡皮擦有「局部擦除」與「整筆刪除」，只擦墨水（筆跡、圖形），不擦圖片和文字。
- 圖形辨識只在「畫完停住不放」（`settings.holdToSnapMs`）時觸發。
- 存檔：File System Access API 選資料夾後自動存 `<名稱>.whiteboard`（JSON 含圖片 data URL），縮圖在 `.thumbs/`；未選資料夾時存在 IndexedDB 草稿。
- 匯出只做 PNG（整張、目前畫面、圈選範圍）。
- 開啟程式就是空白白板；浮動工具列預設在左側中間。

## 程式結構（src/）

| 檔案 | 內容 |
|---|---|
| `types.ts` | 物件型別（stroke / shape / image / text）與存檔格式 |
| `board.ts` | 文件：物件清單、圖片資產、背景、復原／重做 |
| `camera.ts` | 無限畫布的平移縮放、座標轉換 |
| `render.ts` | 三層 canvas（bg / main / overlay）與物件繪製 |
| `input.ts` | 輸入路由：筆／手指／滑鼠分派到工具或平移縮放 |
| `tools/*.ts` | 筆（含圖形辨識觸發）、橡皮擦、雷射筆、圈選、文字 |
| `tools/recognize.ts` | 圖形辨識演算法 |
| `storage.ts` | 資料夾自動存檔、開啟清單、改名、草稿 |
| `importer.ts` / `exporter.ts` | 圖片與 PDF 匯入、PNG 匯出 |
| `ui/toolbar.ts` | 浮動工具列與各個彈出面板 |
| `app.ts` | 把以上元件接起來 |

### 重要慣例

- **物件不可變**：修改物件時建立新物件（id 不變）。復原／重做靠保存陣列快照，外框和筆跡路徑以 WeakMap 快取。
- 拖曳、擦除這類連續動作用 `board.beginLive()` / `setLive()` / `endLive(snapshot)`，結束時只記成一步復原。
- 座標：物件存「世界座標」；筆寬在畫的當下以 `螢幕像素 ÷ camera.scale` 換算。
- 螢光筆永遠畫在一般筆跡下面、圖片上面（`drawItems` 的繪製順序）。
- 深色底上的顯示顏色用 `displayColor()` 換算，存檔仍保留原色。

## 測試

沒有自動化測試。在瀏覽器以合成 `PointerEvent`（`pointerType: 'pen'`，筆尾 `button: 5, buttons: 32`，側鍵 `buttons: 2`）派送到 `#overlay` 可以模擬觸控筆；`window.wb` 是 App 實例，方便檢查狀態。真正的筆跡手感、壓力與手掌防誤觸只能在 Surface 上驗證。
