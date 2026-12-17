// Genera los iconos PNG de HECOtelempromter sin dependencias externas.
import { deflateSync } from 'node:zlib';
import { writeFileSync, mkdirSync } from 'node:fs';

const outDir = new URL('../public/icons/', import.meta.url);
mkdirSync(outDir, { recursive: true });

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const typeBuf = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])));
  return Buffer.concat([len, typeBuf, data, crc]);
}

function renderPng(size) {
  const bg = [11, 13, 16];
  const red = [229, 57, 53];
  const white = [245, 245, 245];
  const cx = size / 2;
  const cy = size / 2;
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    row[0] = 0;
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const d = Math.hypot(dx, dy);
      let color = bg;
      if (d < size * 0.2) color = red;
      else if (d < size * 0.27 && d >= size * 0.23) color = white;
      const o = 1 + x * 3;
      row[o] = color[0];
      row[o + 1] = color[1];
      row[o + 2] = color[2];
    }
    rows.push(row);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(Buffer.concat(rows))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <rect width="512" height="512" rx="112" fill="#0b0d10"/>
  <circle cx="256" cy="256" r="150" fill="none" stroke="#f5f5f5" stroke-width="26"/>
  <circle cx="256" cy="256" r="102" fill="#e53935"/>
</svg>
`;

writeFileSync(new URL('icon.svg', outDir), svg);
writeFileSync(new URL('apple-touch-icon.png', outDir), renderPng(180));
writeFileSync(new URL('icon-192.png', outDir), renderPng(192));
writeFileSync(new URL('icon-512.png', outDir), renderPng(512));
console.log('Iconos generados en public/icons');
