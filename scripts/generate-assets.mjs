import { deflateSync } from 'node:zlib';
import fs from 'node:fs';
import path from 'node:path';

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const M_POLYGON = [
  [-0.78, 0.8],
  [-0.78, -0.8],
  [-0.44, -0.8],
  [0.0, -0.08],
  [0.44, -0.8],
  [0.78, -0.8],
  [0.78, 0.8],
  [0.46, 0.8],
  [0.46, -0.24],
  [0.0, 0.46],
  [-0.46, -0.24],
  [-0.46, 0.8],
];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i += 1) {
    crc = CRC_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodeRgbaPng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * (stride + 1);
    raw[rowStart] = 0;
    const srcStart = y * stride;
    raw.set(rgba.subarray(srcStart, srcStart + stride), rowStart + 1);
  }

  const compressed = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    PNG_SIGNATURE,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp01(value) {
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

function polygonSignedDistance(px, py, polygon) {
  let minDistSq = Infinity;
  let inside = false;
  const n = polygon.length;
  for (let i = 0, j = n - 1; i < n; j = i, i += 1) {
    const ax = polygon[i][0];
    const ay = polygon[i][1];
    const bx = polygon[j][0];
    const by = polygon[j][1];

    if (ay > py !== by > py) {
      const intersectX = ((bx - ax) * (py - ay)) / (by - ay) + ax;
      if (px < intersectX) {
        inside = !inside;
      }
    }

    const ex = bx - ax;
    const ey = by - ay;
    const wx = px - ax;
    const wy = py - ay;
    const denom = ex * ex + ey * ey;
    const proj = denom > 0 ? clamp01((wx * ex + wy * ey) / denom) : 0;
    const dx = wx - ex * proj;
    const dy = wy - ey * proj;
    const distSq = dx * dx + dy * dy;
    if (distSq < minDistSq) {
      minDistSq = distSq;
    }
  }
  const dist = Math.sqrt(minDistSq);
  return inside ? -dist : dist;
}

function renderBrandPng({ size, emblemScale, transparentBackground, subtleGlow }) {
  const rgba = new Uint8Array(size * size * 4);
  const half = size * 0.5;
  const emblemHalfPx = half * emblemScale;
  const aaWidthPx = size >= 256 ? 1.5 : 1.0;

  for (let y = 0; y < size; y += 1) {
    const ny = (y + 0.5 - half) / half;
    const ly = (y + 0.5 - half) / emblemHalfPx;

    for (let x = 0; x < size; x += 1) {
      const nx = (x + 0.5 - half) / half;
      const lx = (x + 0.5 - half) / emblemHalfPx;
      const idx = (y * size + x) * 4;

      let bgR = 11;
      let bgG = 11;
      let bgB = 15;
      const bgA = transparentBackground ? 0 : 255;

      if (!transparentBackground && subtleGlow) {
        const rad = Math.sqrt(nx * nx + ny * ny);
        const glow = Math.pow(clamp01(1 - rad / 0.88), 2.2);
        bgR = Math.round(lerp(11, 30, glow));
        bgG = Math.round(lerp(11, 12, glow));
        bgB = Math.round(lerp(15, 19, glow));
      }

      if (Math.abs(lx) > 0.92 || Math.abs(ly) > 0.92) {
        rgba[idx] = bgR;
        rgba[idx + 1] = bgG;
        rgba[idx + 2] = bgB;
        rgba[idx + 3] = bgA;
        continue;
      }

      const sd = polygonSignedDistance(lx, ly, M_POLYGON);
      const sdPx = sd * emblemHalfPx;
      const coverage = clamp01(0.5 - sdPx / aaWidthPx);

      if (coverage <= 0) {
        rgba[idx] = bgR;
        rgba[idx + 1] = bgG;
        rgba[idx + 2] = bgB;
        rgba[idx + 3] = bgA;
        continue;
      }

      const verticalT = clamp01((ly + 0.8) / 1.6);
      const baseR = lerp(244, 196, verticalT);
      const baseG = lerp(26, 8, verticalT);
      const baseB = lerp(38, 17, verticalT);

      const upperRim = clamp01(1 - Math.abs(sd + 0.03) / 0.045) * clamp01((0.15 - ly) / 0.95);
      const sheen = clamp01((0.35 - lx * 0.25 - ly * 0.55) * 0.5) * 0.22;
      const highlightAmt = clamp01(upperRim * 0.35 + sheen);

      const fgR = Math.round(lerp(baseR, 255, highlightAmt));
      const fgG = Math.round(lerp(baseG, 118, highlightAmt));
      const fgB = Math.round(lerp(baseB, 126, highlightAmt));

      if (transparentBackground) {
        rgba[idx] = fgR;
        rgba[idx + 1] = fgG;
        rgba[idx + 2] = fgB;
        rgba[idx + 3] = Math.round(coverage * 255);
      } else {
        rgba[idx] = Math.round(lerp(bgR, fgR, coverage));
        rgba[idx + 1] = Math.round(lerp(bgG, fgG, coverage));
        rgba[idx + 2] = Math.round(lerp(bgB, fgB, coverage));
        rgba[idx + 3] = 255;
      }
    }
  }

  return encodeRgbaPng(size, size, rgba);
}

const outDir = path.join(process.cwd(), 'assets');
fs.mkdirSync(outDir, { recursive: true });

const specs = [
  {
    file: 'icon.png',
    size: 1024,
    emblemScale: 0.58,
    transparentBackground: false,
    subtleGlow: true,
  },
  {
    file: 'adaptive-icon.png',
    size: 1024,
    emblemScale: 0.42,
    transparentBackground: true,
    subtleGlow: false,
  },
  {
    file: 'splash-icon.png',
    size: 1024,
    emblemScale: 0.36,
    transparentBackground: false,
    subtleGlow: true,
  },
  {
    file: 'favicon.png',
    size: 48,
    emblemScale: 0.72,
    transparentBackground: false,
    subtleGlow: true,
  },
];

for (const spec of specs) {
  const pngBuffer = renderBrandPng(spec);
  const outPath = path.join(outDir, spec.file);
  fs.writeFileSync(outPath, pngBuffer);
  process.stdout.write(`Generated ${path.relative(process.cwd(), outPath)} (${spec.size}x${spec.size}, ${pngBuffer.length} bytes)\n`);
}
