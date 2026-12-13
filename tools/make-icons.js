// Рисует значки приложения (PNG) без сторонних библиотек. Запуск: node tools/make-icons.js
// Значок: голова бычка на зелёном фоне. Сглаживание — суперсэмплинг 4×4.
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'icons');
const GREEN = [45, 106, 62];
const CREAM = [246, 241, 226];
const MUZZLE = [222, 206, 172];
const DARK = [28, 30, 26];

/* ---------- фигуры в координатах 0..1 ---------- */
const ellipse = (cx, cy, rx, ry, rot = 0) => (x, y) => {
  const c = Math.cos(rot), s = Math.sin(rot);
  const dx = x - cx, dy = y - cy;
  const u = dx * c + dy * s, v = -dx * s + dy * c;
  return (u * u) / (rx * rx) + (v * v) / (ry * ry) <= 1;
};
const polygon = pts => (x, y) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const roundRect = (r) => (x, y) => {
  const cx = Math.min(Math.max(x, r), 1 - r), cy = Math.min(Math.max(y, r), 1 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const mirror = pts => pts.map(([x, y]) => [1 - x, y]);

/* ---------- рисунок бычка (слои снизу вверх) ---------- */
const hornL = [[0.42, 0.37], [0.36, 0.36], [0.27, 0.35], [0.19, 0.31], [0.14, 0.24], [0.13, 0.17], [0.17, 0.19], [0.21, 0.25], [0.28, 0.29], [0.37, 0.30], [0.42, 0.31]];
const BULL = [
  { color: CREAM, test: polygon(hornL) },
  { color: CREAM, test: polygon(mirror(hornL)) },
  { color: CREAM, test: ellipse(0.25, 0.43, 0.095, 0.045, -0.35) },
  { color: CREAM, test: ellipse(0.75, 0.43, 0.095, 0.045, 0.35) },
  { color: CREAM, test: ellipse(0.5, 0.45, 0.2, 0.17) },
  { color: CREAM, test: ellipse(0.5, 0.58, 0.17, 0.2) },
  { color: MUZZLE, test: ellipse(0.5, 0.71, 0.14, 0.095) },
  { color: GREEN, test: ellipse(0.452, 0.715, 0.024, 0.017) },
  { color: GREEN, test: ellipse(0.548, 0.715, 0.024, 0.017) },
  { color: DARK, test: ellipse(0.42, 0.5, 0.024, 0.026) },
  { color: DARK, test: ellipse(0.58, 0.5, 0.024, 0.026) }
];

/** size — пиксели; artScale — доля холста под рисунок; rounded — скруглённый фон или фон на весь квадрат */
function render(size, artScale, rounded) {
  const px = Buffer.alloc(size * size * 4);
  const S = 4, bg = rounded ? roundRect(0.22) : () => true;
  for (let py = 0; py < size; py++) {
    for (let pxi = 0; pxi < size; pxi++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) for (let sx = 0; sx < S; sx++) {
        const x = (pxi + (sx + 0.5) / S) / size, y = (py + (sy + 0.5) / S) / size;
        if (!bg(x, y)) continue;
        // координаты рисунка: масштаб от центра, рисунок чуть опущен для визуального баланса
        const ax = (x - 0.5) / artScale + 0.5, ay = (y - 0.5) / artScale + 0.5 - 0.02;
        let col = GREEN;
        for (const l of BULL) if (l.test(ax, ay)) col = l.color;
        r += col[0]; g += col[1]; b += col[2]; a += 255;
      }
      const n = S * S, o = (py * size + pxi) * 4;
      const cov = a / n;
      // цвет без предумножения: делим на число закрашенных подвыборок
      const k = a ? 255 / a : 0;
      px[o] = Math.round(r * k); px[o + 1] = Math.round(g * k); px[o + 2] = Math.round(b * k); px[o + 3] = Math.round(cov);
    }
  }
  return px;
}

/* ---------- кодирование PNG ---------- */
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) { raw[y * (size * 4 + 1)] = 0; rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4); }
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

fs.mkdirSync(OUT, { recursive: true });
const jobs = [
  ['icon-192.png', 192, 0.86, true],          // обычный значок (Android, вкладка)
  ['icon-512.png', 512, 0.86, true],
  ['icon-maskable-512.png', 512, 0.68, false], // Android сам обрежет форму: рисунок в безопасной зоне
  ['apple-touch-icon.png', 180, 0.78, false]   // iPhone сам скругляет углы
];
for (const [name, size, scale, rounded] of jobs) {
  const file = path.join(OUT, name);
  fs.writeFileSync(file, png(size, render(size, scale, rounded)));
  console.log(name, fs.statSync(file).size, 'байт');
}
