// 圖形辨識：把手繪的一筆判斷成直線、箭頭、圓／橢圓、三角形、四邊形。
// 只在「畫完停住不放」時才呼叫，所以寫字不會被誤判。
import { dist, distToSeg } from '../geometry';
import type { ShapeKind } from '../types';

type P = [number, number];

export interface Recognized {
  kind: ShapeKind;
  pts: number[];
}

function pathLength(pts: P[]): number {
  let L = 0;
  for (let i = 1; i < pts.length; i++) L += dist(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]);
  return L;
}

/** 重新取樣成 n 個等距點 */
function resample(pts: P[], n: number): P[] {
  const L = pathLength(pts);
  if (L === 0) return [pts[0]];
  const step = L / (n - 1);
  const out: P[] = [pts[0]];
  let acc = 0;
  let prev = pts[0];
  for (let i = 1; i < pts.length; i++) {
    let cur = pts[i];
    let d = dist(prev[0], prev[1], cur[0], cur[1]);
    while (acc + d >= step && d > 0) {
      const t = (step - acc) / d;
      const q: P = [prev[0] + (cur[0] - prev[0]) * t, prev[1] + (cur[1] - prev[1]) * t];
      out.push(q);
      prev = q;
      d = dist(prev[0], prev[1], cur[0], cur[1]);
      acc = 0;
    }
    acc += d;
    prev = cur;
  }
  while (out.length < n) out.push(pts[pts.length - 1]);
  return out.slice(0, n);
}

function maxDeviation(pts: P[], a: P, b: P): number {
  let m = 0;
  for (const p of pts) m = Math.max(m, distToSeg(p[0], p[1], a[0], a[1], b[0], b[1]));
  return m;
}

/** Ramer–Douglas–Peucker 折線簡化 */
function rdp(pts: P[], tol: number): P[] {
  if (pts.length < 3) return pts.slice();
  const a = pts[0];
  const b = pts[pts.length - 1];
  let idx = -1;
  let maxD = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = distToSeg(pts[i][0], pts[i][1], a[0], a[1], b[0], b[1]);
    if (d > maxD) {
      maxD = d;
      idx = i;
    }
  }
  if (maxD <= tol) return [a, b];
  const left = rdp(pts.slice(0, idx + 1), tol);
  const right = rdp(pts.slice(idx), tol);
  return [...left.slice(0, -1), ...right];
}

/** 封閉圖形的頂點：從離起點最遠的點切成兩半各自簡化 */
function closedVertices(pts: P[], tol: number): P[] {
  const start = pts[0];
  let far = 0;
  let farD = 0;
  pts.forEach((p, i) => {
    const d = dist(start[0], start[1], p[0], p[1]);
    if (d > farD) {
      farD = d;
      far = i;
    }
  });
  const loop = [...pts, start];
  const a = rdp(loop.slice(0, far + 1), tol);
  const b = rdp(loop.slice(far), tol);
  let verts = [...a.slice(0, -1), ...b.slice(0, -1)];
  // 拿掉幾乎在一直線上的頂點（夾角接近 180°）
  let changed = true;
  while (changed && verts.length > 3) {
    changed = false;
    for (let i = 0; i < verts.length; i++) {
      const p0 = verts[(i - 1 + verts.length) % verts.length];
      const p1 = verts[i];
      const p2 = verts[(i + 1) % verts.length];
      const a1 = Math.atan2(p1[1] - p0[1], p1[0] - p0[0]);
      const a2 = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]);
      let turn = Math.abs(a2 - a1);
      if (turn > Math.PI) turn = Math.PI * 2 - turn;
      if (turn < (25 * Math.PI) / 180) {
        verts.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return verts;
}

function bbox(pts: P[]) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

/**
 * @param raw 筆跡點（世界座標）
 * @param minSize 太小的筆跡不辨識（世界座標）
 * @param lineOnly 螢光筆只辨識直線
 */
export function recognize(raw: P[], minSize: number, lineOnly = false): Recognized | null {
  if (raw.length < 3) return null;
  const L = pathLength(raw);
  if (L < minSize) return null;
  const pts = resample(raw, 96);
  const a = pts[0];
  const b = pts[pts.length - 1];
  const d = dist(a[0], a[1], b[0], b[1]);

  // 直線：頭尾距離接近筆跡長度，而且偏離很小
  if (d > 0.85 * L && maxDeviation(pts, a, b) < Math.max(0.06 * d, minSize * 0.15)) {
    return { kind: 'line', pts: [a[0], a[1], b[0], b[1]] };
  }
  if (lineOnly) return null;

  // 箭頭（一筆畫完）：先畫箭身到尖端，再折回畫箭頭的兩翼
  {
    let tip = 0;
    let tipD = 0;
    pts.forEach((p, i) => {
      const dd = dist(a[0], a[1], p[0], p[1]);
      if (dd > tipD) {
        tipD = dd;
        tip = i;
      }
    });
    const shaft = pts.slice(0, tip + 1);
    const tail = pts.slice(tip);
    const T = pts[tip];
    if (tip > 8 && tail.length > 4 && maxDeviation(shaft, a, T) < Math.max(0.07 * tipD, minSize * 0.15)) {
      const tailLen = pathLength(tail);
      const ux = (T[0] - a[0]) / tipD;
      const uy = (T[1] - a[1]) / tipD;
      const nearTip = tail.every((p) => dist(p[0], p[1], T[0], T[1]) < 0.45 * tipD);
      const behind = tail.filter((p) => (p[0] - T[0]) * ux + (p[1] - T[1]) * uy < 0).length > tail.length * 0.6;
      if (tailLen > 0.15 * tipD && nearTip && behind) {
        return { kind: 'arrow', pts: [a[0], a[1], T[0], T[1]] };
      }
    }
  }

  // 封閉圖形：頭尾很接近
  if (d < 0.25 * L) {
    const bb = bbox(pts);
    if (bb.w < minSize * 0.5 || bb.h < minSize * 0.5) return null;
    const diag = Math.hypot(bb.w, bb.h);
    const verts = closedVertices(pts.slice(0, -1), 0.07 * diag);

    const cx = (bb.x0 + bb.x1) / 2;
    const cy = (bb.y0 + bb.y1) / 2;
    const rx = bb.w / 2;
    const ry = bb.h / 2;
    let ellipseErr = 0;
    let rectErr = 0;
    for (const [x, y] of pts) {
      ellipseErr += Math.abs(Math.hypot((x - cx) / rx, (y - cy) / ry) - 1);
      const de = Math.min(Math.abs(x - bb.x0), Math.abs(x - bb.x1), Math.abs(y - bb.y0), Math.abs(y - bb.y1));
      rectErr += de / Math.min(rx, ry);
    }
    ellipseErr /= pts.length;
    rectErr /= pts.length;

    if (verts.length === 3) {
      return { kind: 'polygon', pts: verts.flat() };
    }
    if (verts.length === 4 && rectErr < ellipseErr) {
      // 邊幾乎水平／垂直 → 正規的長方形
      const aligned = verts.every((p, i) => {
        const q = verts[(i + 1) % 4];
        const ang = Math.abs(Math.atan2(q[1] - p[1], q[0] - p[0])) % (Math.PI / 2);
        return Math.min(ang, Math.PI / 2 - ang) < (14 * Math.PI) / 180;
      });
      if (aligned) {
        return { kind: 'polygon', pts: [bb.x0, bb.y0, bb.x1, bb.y0, bb.x1, bb.y1, bb.x0, bb.y1] };
      }
      return { kind: 'polygon', pts: verts.flat() };
    }
    if (ellipseErr < 0.13) {
      // 長寬接近 → 正圓
      if (Math.min(rx, ry) / Math.max(rx, ry) > 0.85) {
        const r = (rx + ry) / 2;
        return { kind: 'ellipse', pts: [cx, cy, r, r] };
      }
      return { kind: 'ellipse', pts: [cx, cy, rx, ry] };
    }
    if (verts.length >= 4 && verts.length <= 6) {
      return { kind: 'polygon', pts: verts.flat() };
    }
  }
  return null;
}
