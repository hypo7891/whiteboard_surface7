// 診斷面板：網址加上 ?debug 才會出現（例如 https://…/whiteboard_surface7/?debug）。
// 顯示筆事件的頻率、處理延遲和繪製耗時，用來找出不同裝置上筆跡延遲的原因。
import type { Renderer } from './render';

declare const __BUILD_TIME__: string;

export function installDebugHud(target: HTMLElement, renderer: Renderer) {
  if (!new URLSearchParams(location.search).has('debug')) return;

  const hud = document.createElement('div');
  hud.style.cssText =
    'position:fixed;right:10px;top:10px;z-index:9;padding:8px 12px;border-radius:10px;' +
    'background:rgba(0,0,0,.72);color:#fff;font:13px/1.55 ui-monospace,Consolas,monospace;' +
    'pointer-events:none;white-space:pre';
  document.getElementById('ui')!.appendChild(hud);

  let moves = 0;
  let samples = 0;
  let predicted = 0;
  let delaySum = 0;
  let delayMax = 0;
  let cancels = 0;
  let frames = 0;
  let lastType = '-';
  let lastPressure = 0;
  const hasCoalesced = typeof PointerEvent !== 'undefined' && 'getCoalescedEvents' in PointerEvent.prototype;
  const hasPredicted = typeof PointerEvent !== 'undefined' && 'getPredictedEvents' in PointerEvent.prototype;

  target.addEventListener(
    'pointermove',
    (e) => {
      if (e.buttons === 0) return; // 只統計「按著」的移動
      moves++;
      lastType = e.pointerType;
      lastPressure = e.pressure;
      samples += hasCoalesced ? Math.max(1, e.getCoalescedEvents().length) : 1;
      if (hasPredicted) predicted += e.getPredictedEvents().length;
      // 事件產生到程式處理之間的等待時間（主執行緒忙碌時會變大）
      const delay = performance.now() - e.timeStamp;
      if (delay >= 0 && delay < 1000) {
        delaySum += delay;
        delayMax = Math.max(delayMax, delay);
      }
    },
    { capture: true, passive: true },
  );
  target.addEventListener('pointercancel', () => cancels++, { capture: true, passive: true });

  const tick = () => {
    frames++;
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    const sec = (now - last) / 1000;
    last = now;
    hud.textContent = [
      `版本     ${__BUILD_TIME__}`,
      `畫面     ${Math.round(frames / sec)} fps　dpr ${devicePixelRatio}`,
      `輸入     ${lastType}　壓力 ${lastPressure.toFixed(2)}`,
      `筆事件   ${Math.round(moves / sec)} 次/秒`,
      `取樣點   ${Math.round(samples / sec)} 點/秒${hasCoalesced ? '' : '（不支援合併點）'}`,
      `瀏覽器預測 ${hasPredicted ? `${predicted} 點` : '不支援（使用自行估算）'}`,
      `處理延遲 平均 ${moves ? (delaySum / moves).toFixed(1) : '-'} ms　最大 ${moves ? delayMax.toFixed(1) : '-'} ms`,
      `繪製耗時 最大 ${renderer.maxOverlayMs.toFixed(1)} ms`,
      `中斷次數 ${cancels}`,
    ].join('\n');
    moves = samples = predicted = frames = 0;
    delaySum = delayMax = 0;
    renderer.maxOverlayMs = 0;
  }, 1000);
}
