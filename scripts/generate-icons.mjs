import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePng(width, height, rgba) {
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0; // filter none
    rgba.copy(raw, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function blendPixel(rgba, size, x, y, r, g, b, a) {
  if (x < 0 || y < 0 || x >= size || y >= size || a <= 0) return;
  const idx = (y * size + x) * 4;
  const sa = a / 255;
  const da = rgba[idx + 3] / 255;
  const outA = sa + da * (1 - sa);
  if (outA <= 0) return;
  rgba[idx] = Math.round((r * sa + rgba[idx] * da * (1 - sa)) / outA);
  rgba[idx + 1] = Math.round((g * sa + rgba[idx + 1] * da * (1 - sa)) / outA);
  rgba[idx + 2] = Math.round((b * sa + rgba[idx + 2] * da * (1 - sa)) / outA);
  rgba[idx + 3] = Math.round(outA * 255);
}

/**
 * Renders a crisp 3D-shaded AI Genie emblem (sapphire/cyan/purple/gold orb with
 * turban crest, expressive glowing eyes, and magical golden ring).
 */
function renderGenieIcon(size) {
  const rgba = Buffer.alloc(size * size * 4);
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x - cx) / (size / 2);
      const ny = (y - cy) / (size / 2);
      const dist = Math.hypot(nx, ny);

      // Outer deep celestial medallion with golden bezel
      if (dist <= 0.94) {
        if (dist >= 0.86) {
          // Metallic gold outer bezel
          const shade = 0.72 + 0.28 * (-nx * 0.6 - ny * 0.6);
          const alpha = dist > 0.92 ? Math.max(0, (0.94 - dist) / 0.02) * 255 : 255;
          blendPixel(
            rgba,
            size,
            x,
            y,
            Math.min(255, Math.round(251 * shade)),
            Math.min(255, Math.round(191 * shade)),
            Math.min(255, Math.round(45 * shade)),
            alpha
          );
        } else {
          // Deep indigo/purple cosmic backdrop
          const g = Math.max(0, 1 - dist * 1.05);
          blendPixel(
            rgba,
            size,
            x,
            y,
            Math.round(15 + 32 * g),
            Math.round(23 + 58 * g),
            Math.round(58 + 110 * g),
            255
          );
        }
      }

      // Luminous 3D Genie Head Sphere
      const headDist = Math.hypot((nx) / 0.56, (ny - 0.08) / 0.52);
      if (headDist <= 1.0) {
        const hl = Math.max(0, 1 - Math.hypot(nx + 0.2, ny + 0.12) * 1.15);
        const r = Math.min(255, Math.round(30 + hl * 115));
        const g = Math.min(255, Math.round(115 + hl * 125));
        const b = Math.min(255, Math.round(230 + hl * 25));
        const alpha = headDist > 0.94 ? ((1 - headDist) / 0.06) * 255 : 255;
        blendPixel(rgba, size, x, y, r, g, b, alpha);
      }

      // Royal Purple & Gold Turban Arc at top
      const turbDist = Math.hypot(nx / 0.6, (ny + 0.36) / 0.32);
      if (turbDist <= 1.0 && ny <= -0.14) {
        const hl = Math.max(0, 1 - Math.hypot(nx + 0.15, ny + 0.45) * 1.5);
        const alpha = turbDist > 0.92 ? ((1 - turbDist) / 0.08) * 255 : 255;
        blendPixel(
          rgba,
          size,
          x,
          y,
          Math.round(88 + hl * 95),
          Math.round(45 + hl * 75),
          Math.round(185 + hl * 65),
          alpha
        );
      }

      // Glowing Cyan Sapphire Gem on Turban
      const gemDist = Math.hypot(nx / 0.13, (ny + 0.36) / 0.16);
      if (gemDist <= 1.0) {
        const hl = Math.max(0, 1 - gemDist);
        blendPixel(
          rgba,
          size,
          x,
          y,
          Math.round(110 + hl * 145),
          Math.round(220 + hl * 35),
          255,
          255
        );
      }

      // Expressive Bright Eyes
      for (const ex of [-0.2, 0.2]) {
        const eyeDist = Math.hypot((nx - ex) / 0.11, (ny - 0.04) / 0.13);
        if (eyeDist <= 1.0) {
          blendPixel(rgba, size, x, y, 255, 255, 255, 255);
          const pupilDist = Math.hypot((nx - ex) / 0.06, (ny - 0.05) / 0.065);
          if (pupilDist <= 1.0) {
            blendPixel(rgba, size, x, y, 16, 28, 72, 255);
          }
          const catchDist = Math.hypot((nx - (ex - 0.025)) / 0.028, (ny - 0.015) / 0.028);
          if (catchDist <= 1.0) {
            blendPixel(rgba, size, x, y, 255, 255, 255, 255);
          }
        }
      }

      // Friendly Golden Smile Arc
      const smileR = Math.hypot(nx / 0.22, (ny - 0.22) / 0.16);
      if (ny > 0.24 && smileR >= 0.78 && smileR <= 1.0) {
        blendPixel(rgba, size, x, y, 254, 240, 138, 240);
      }
    }
  }

  return encodePng(size, size, rgba);
}

function buildIcoFromPngs(entries) {
  const count = entries.length;
  const header = Buffer.alloc(6 + count * 16);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type
  header.writeUInt16LE(count, 4);

  let offset = header.length;
  for (let i = 0; i < count; i++) {
    const { size, png } = entries[i];
    const base = 6 + i * 16;
    header[base] = size >= 256 ? 0 : size;
    header[base + 1] = size >= 256 ? 0 : size;
    header[base + 2] = 0; // palette
    header[base + 3] = 0; // reserved
    header.writeUInt16LE(1, base + 4); // planes
    header.writeUInt16LE(32, base + 6); // bpp
    header.writeUInt32LE(png.length, base + 8);
    header.writeUInt32LE(offset, base + 12);
    offset += png.length;
  }

  return Buffer.concat([header, ...entries.map((e) => e.png)]);
}

fs.mkdirSync(path.join(rootDir, 'build'), { recursive: true });
fs.mkdirSync(path.join(rootDir, 'assets'), { recursive: true });

const sizes = [16, 32, 48, 64, 128, 256];
const pngEntries = sizes.map((size) => ({ size, png: renderGenieIcon(size) }));
const icoBuffer = buildIcoFromPngs(pngEntries);

fs.writeFileSync(path.join(rootDir, 'build', 'icon.ico'), icoBuffer);
fs.writeFileSync(
  path.join(rootDir, 'assets', 'tray-icon.png'),
  pngEntries.find((e) => e.size === 64).png
);
fs.writeFileSync(
  path.join(rootDir, 'assets', 'app-icon-256.png'),
  pngEntries.find((e) => e.size === 256).png
);

console.log('[generate-icons] Generated build/icon.ico and assets/tray-icon.png');
