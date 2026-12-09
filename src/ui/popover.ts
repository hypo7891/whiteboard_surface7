// 共用的小視窗：彈出面板、提示訊息、對話框。

let openPop: HTMLElement | null = null;
let openAnchor: HTMLElement | null = null;

export function closePopover() {
  openPop?.remove();
  openPop = null;
  openAnchor?.classList.remove('open');
  openAnchor = null;
}

/** 在 anchor 旁邊打開面板；toolbar 在左半邊就開在右邊，反之亦然 */
export function openPopover(anchor: HTMLElement, build: (pop: HTMLElement) => void): HTMLElement {
  const same = openAnchor === anchor;
  closePopover();
  if (same) return document.createElement('div');
  const pop = document.createElement('div');
  pop.className = 'popover';
  build(pop);
  document.getElementById('ui')!.appendChild(pop);
  anchor.classList.add('open');
  openPop = pop;
  openAnchor = anchor;
  placePopover(anchor, pop);
  return pop;
}

function placePopover(anchor: HTMLElement, pop: HTMLElement) {
  const r = anchor.getBoundingClientRect();
  const tb = anchor.closest('.toolbar')?.getBoundingClientRect() ?? r;
  const pw = pop.offsetWidth;
  const ph = pop.offsetHeight;
  const onLeft = tb.left + tb.width / 2 < window.innerWidth / 2;
  let left = onLeft ? tb.right + 10 : tb.left - pw - 10;
  let top = r.top + r.height / 2 - ph / 2;
  left = Math.max(8, Math.min(window.innerWidth - pw - 8, left));
  top = Math.max(8, Math.min(window.innerHeight - ph - 8, top));
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

// 點面板外面就關閉
document.addEventListener(
  'pointerdown',
  (e) => {
    if (!openPop) return;
    const t = e.target as Node;
    if (openPop.contains(t) || openAnchor?.contains(t)) return;
    closePopover();
  },
  true,
);

// ---- 提示訊息 ----
let toastEl: HTMLDivElement | null = null;
let toastTimer = 0;
export function toast(msg: string, ms = 2600, action?: { label: string; run: () => void }) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    document.getElementById('ui')!.appendChild(toastEl);
  }
  toastEl.replaceChildren(document.createTextNode(msg));
  if (action) {
    const b = document.createElement('button');
    b.textContent = action.label;
    b.addEventListener('click', () => {
      hideToast();
      action.run();
    });
    toastEl.appendChild(b);
  }
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(hideToast, ms);
}

export function hideToast() {
  toastEl?.classList.remove('show');
}

// ---- 對話框 ----
export function openDialog(title: string, build: (body: HTMLElement, close: () => void) => void): () => void {
  closePopover();
  const backdrop = document.createElement('div');
  backdrop.className = 'dialog-backdrop';
  const dlg = document.createElement('div');
  dlg.className = 'dialog';
  const head = document.createElement('div');
  head.className = 'dialog-head';
  const h = document.createElement('h2');
  h.textContent = title;
  const x = document.createElement('button');
  x.className = 'icon-btn';
  x.textContent = '✕';
  x.setAttribute('aria-label', '關閉');
  head.append(h, x);
  const body = document.createElement('div');
  body.className = 'dialog-body';
  dlg.append(head, body);
  backdrop.appendChild(dlg);
  document.getElementById('ui')!.appendChild(backdrop);
  const close = () => backdrop.remove();
  x.addEventListener('click', close);
  backdrop.addEventListener('pointerdown', (e) => {
    if (e.target === backdrop) close();
  });
  build(body, close);
  return close;
}

export function confirmDialog(message: string, okLabel: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false;
    const close = openDialog('確認', (body, close) => {
      const p = document.createElement('p');
      p.textContent = message;
      const row = document.createElement('div');
      row.className = 'dialog-actions';
      const cancel = document.createElement('button');
      cancel.textContent = '取消';
      const ok = document.createElement('button');
      ok.className = 'primary';
      ok.textContent = okLabel;
      cancel.addEventListener('click', () => {
        done = true;
        close();
        resolve(false);
      });
      ok.addEventListener('click', () => {
        done = true;
        close();
        resolve(true);
      });
      row.append(cancel, ok);
      body.append(p, row);
    });
    // 點背景關閉 → 視為取消
    const obs = new MutationObserver(() => {
      if (!done && !document.querySelector('.dialog-backdrop')) {
        obs.disconnect();
        resolve(false);
      }
    });
    obs.observe(document.getElementById('ui')!, { childList: true });
    void close;
  });
}
