// 產生 PWA 圖示（不需要任何外部套件）：藍色圓角方塊 + 白色筆跡
// 用法：npm run icons
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const OUT = new URL('../public/icons/', import.meta.url);
mkdirSync(OUT, { recursive: true });

// 筆跡：一條 S 形曲線（0~1 座標）
const curve = [];
for (let i = 0; i <= 160; i++) {
  const t = i / 160;
  curve.push([0.2 + 0.6 * t, 0.56 - 0.16 * Math.sin(t * Math.PI * 2) - 0.04 * t]);
}

function crc32(buf) {
  let c;
  const table = [];
  for (let n = 0; n < 256; n++) {
    c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  let crc = 0xffffffff;
  for (const b of buf) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const r = size * 0.22; // 圓角
  const lw = size * 0.075; // 筆寬
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const o = y * (size * 4 + 1) + 1 + x * 4;
      // 圓角方塊的覆蓋率（簡單 2x2 超取樣）
      let cover = 0;
      let ink = 0;
      for (const [sx, sy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
        const px = x + sx;
        const py = y + sy;
        const dx = Math.max(r - px, px - (size - r), 0);
        const dy = Math.max(r - py, py - (size - r), 0);
        if (Math.hypot(dx, dy) <= r) cover++;
        let d = Infinity;
        for (const [cx, cy] of curve) d = Math.min(d, Math.hypot(px - cx * size, py - cy * size));
        if (d <= lw / 2) ink++;
      }
      const a = cover / 4;
      const k = ink / 4;
      // 藍底 #1e63d6，白色筆跡
      raw[o] = Math.round(0x1e * (1 - k) + 255 * k);
      raw[o + 1] = Math.round(0x63 * (1 - k) + 255 * k);
      raw[o + 2] = Math.round(0xd6 * (1 - k) + 255 * k);
      raw[o + 3] = Math.round(255 * a);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const s of [192, 512]) {
  writeFileSync(new URL(`icon-${s}.png`, OUT), png(s));
  console.log(`icon-${s}.png`);
}

const path = curve.map(([x, y], i) => `${i ? 'L' : 'M'}${(x * 100).toFixed(1)} ${(y * 100).toFixed(1)}`).join(' ');
writeFileSync(
  new URL('icon.svg', OUT),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="#1e63d6"/><path d="${path}" fill="none" stroke="#fff" stroke-width="7.5" stroke-linecap="round" stroke-linejoin="round"/></svg>\n`,
);
console.log('icon.svg');
