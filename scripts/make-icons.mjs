// Genera los íconos PNG de la PWA (gota blanca sobre azul) sin dependencias: node scripts/make-icons.mjs
import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'web', 'public', 'icons');
const BLUE = [0x25, 0x63, 0xeb];
const WHITE = [0xff, 0xff, 0xff];

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = y * (size * 4 + 1) + 1 + x * 4;
      raw[o] = r;
      raw[o + 1] = g;
      raw[o + 2] = b;
      raw[o + 3] = a;
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bits
  ihdr[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Forma en una cuadrícula de 32×32, igual que favicon.svg.
function inRoundedRect(x, y, r) {
  const cx = Math.min(Math.max(x, r), 32 - r);
  const cy = Math.min(Math.max(y, r), 32 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
}
function inDrop(x, y) {
  const cx = 16, cy = 18.5, r = 6.5, top = 6.5;
  if ((x - cx) ** 2 + (y - cy) ** 2 <= r * r) return true;
  if (y < top || y > cy) return false;
  const half = r * Math.pow((y - top) / (cy - top), 0.62);
  return Math.abs(x - cx) <= half;
}

/** opts: rounded (esquinas redondeadas y fondo transparente) o maskable (fondo completo, gota más pequeña). */
function render(size, { rounded, dropScale = 1 }) {
  const S = 4; // supermuestreo para bordes suaves
  return png(size, (px, py) => {
    let bg = 0, drop = 0;
    for (let sy = 0; sy < S; sy++) {
      for (let sx = 0; sx < S; sx++) {
        const x = ((px + (sx + 0.5) / S) / size) * 32;
        const y = ((py + (sy + 0.5) / S) / size) * 32;
        const inBg = rounded ? inRoundedRect(x, y, 8) : true;
        if (!inBg) continue;
        bg++;
        const dx = 16 + (x - 16) / dropScale;
        const dy = 17 + (y - 17) / dropScale;
        if (inDrop(dx, dy)) drop++;
      }
    }
    const n = S * S;
    if (!bg) return [0, 0, 0, 0];
    const t = drop / bg;
    const mix = (i) => Math.round(BLUE[i] * (1 - t) + WHITE[i] * t);
    return [mix(0), mix(1), mix(2), Math.round((bg / n) * 255)];
  });
}

mkdirSync(OUT, { recursive: true });
const files = {
  'icon-192.png': render(192, { rounded: true }),
  'icon-512.png': render(512, { rounded: true }),
  'icon-maskable-512.png': render(512, { rounded: false, dropScale: 0.78 }),
  'apple-touch-icon.png': render(180, { rounded: false }),
};
for (const [name, buf] of Object.entries(files)) {
  writeFileSync(join(OUT, name), buf);
  console.log(`icons/${name} (${buf.length} bytes)`);
}
