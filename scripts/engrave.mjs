/**
 * Turns the portrait cutout into a hedcut: exactly 20,000 strokes, each placed
 * by tone and turned to follow the form underneath it.
 *
 * Usage: npm run engrave
 *
 * Output (public/portrait.bin) is 7 bytes per stroke, little-endian:
 *   uint16 x, uint16 y   position in the image, 0..65535 on each axis
 *   uint8  angle         0..255 maps to 0..PI (a stroke has no direction)
 *   uint8  tone          0..127 ink (0 = heaviest), 128..255 chalk (255 = heaviest)
 *   uint8  spacing       distance to neighbouring strokes, in 1/24ths of 1/720 width
 */
import { writeFile } from "node:fs/promises";
import sharp from "sharp";

const COUNT = 20_000;
const WIDTH = 720;
const RELAX_STEPS = 14;
const BYTES = 7;
/** Spend more of the stroke budget on the face than on the shirt. */
const FACE = { x: 0.48, y: 0.35, rx: 0.19, ry: 0.22, boost: 1.5 };
const SOURCE = "assets-src/portrait-cutout.png";
const TARGET = "public/portrait.bin";

// Deterministic, so re-running on the same photo gives the same drawing.
let seed = 20_000;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));

const { data, info } = await sharp(SOURCE)
  .resize({ width: WIDTH })
  .ensureAlpha()
  .raw()
  .toBuffer({ resolveWithObject: true });
const { width: w, height: h } = info;
const size = w * h;

const mask = new Float32Array(size);
const lum = new Float32Array(size);
for (let i = 0; i < size; i++) {
  const r = data[i * 4] / 255;
  const g = data[i * 4 + 1] / 255;
  const b = data[i * 4 + 2] / 255;
  mask[i] = data[i * 4 + 3] / 255;
  lum[i] = 0.3 * r + 0.59 * g + 0.11 * b;
}

function blur(src, radius) {
  const pass = (input, dx, dy) => {
    const out = new Float32Array(size);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let n = 0;
        for (let k = -radius; k <= radius; k++) {
          const xx = x + k * dx;
          const yy = y + k * dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          sum += input[yy * w + xx];
          n++;
        }
        out[y * w + x] = sum / n;
      }
    }
    return out;
  };
  return pass(pass(pass(pass(src, 1, 0), 0, 1), 1, 0), 0, 1);
}

// Local contrast: compare each pixel with its (masked) neighbourhood so facial
// features read as clearly as the shirt does.
const masked = lum.map((v, i) => v * mask[i]);
const wide = blur(masked, 26);
const wideMask = blur(mask, 26);
const soft = blur(lum, 1);
const tone = new Float32Array(size);
for (let i = 0; i < size; i++) {
  const local = wide[i] / Math.max(wideMask[i], 0.05);
  tone[i] = clamp(soft[i] + (soft[i] - local) * 0.85);
}

// Structure tensor: the dominant edge direction, smoothed. Strokes run along it.
const jxx = new Float32Array(size);
const jyy = new Float32Array(size);
const jxy = new Float32Array(size);
for (let y = 1; y < h - 1; y++) {
  for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const gx = soft[i + 1] - soft[i - 1];
    const gy = soft[i + w] - soft[i - w];
    jxx[i] = gx * gx;
    jyy[i] = gy * gy;
    jxy[i] = gx * gy;
  }
}
const [sxx, syy, sxy] = [jxx, jyy, jxy].map((j) => blur(j, 4));

const MID_LOW = 0.5;
const MID_HIGH = 0.6;
const amount = new Float32Array(size); // how dark or light the drawing should be here
const weight = new Float32Array(size); // how many strokes should be spent here
for (let i = 0; i < size; i++) {
  const ink = clamp((MID_LOW - tone[i]) / MID_LOW) ** 0.9 * 1.25;
  const chalk = clamp((tone[i] - MID_HIGH) / (1 - MID_HIGH)) ** 1.1 * 0.8;
  const fx = ((i % w) / w - FACE.x) / FACE.rx;
  const fy = (Math.floor(i / w) / h - FACE.y) / FACE.ry;
  const inFace = clamp(1.6 - Math.hypot(fx, fy) * 1.2);
  amount[i] = mask[i] > 0.5 ? clamp(0.035 + Math.max(ink, chalk)) : 0;
  weight[i] = amount[i] === 0 ? 0 : (0.05 + amount[i] * 0.75) * (1 + inFace * FACE.boost);
}

// Seed by rejection sampling, then relax with weighted Lloyd iterations so
// strokes are evenly spaced instead of clumping.
const px = new Float32Array(COUNT);
const py = new Float32Array(COUNT);
for (let n = 0; n < COUNT; ) {
  const x = Math.floor(random() * w);
  const y = Math.floor(random() * h);
  if (random() * 2 < weight[y * w + x]) {
    px[n] = x + random();
    py[n] = y + random();
    n++;
  }
}

const area = new Float32Array(COUNT);
const CELL = 6;
const cols = Math.ceil(w / CELL);
const rows = Math.ceil(h / CELL);
for (let step = 0; step < RELAX_STEPS; step++) {
  const cells = Array.from({ length: cols * rows }, () => []);
  for (let n = 0; n < COUNT; n++) {
    const c = Math.min(cols - 1, Math.floor(px[n] / CELL));
    const r = Math.min(rows - 1, Math.floor(py[n] / CELL));
    cells[r * cols + c].push(n);
  }
  const sx = new Float64Array(COUNT);
  const sy = new Float64Array(COUNT);
  const sw = new Float64Array(COUNT);
  area.fill(0);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const wt = weight[y * w + x];
      if (wt === 0) continue;
      const c = Math.floor(x / CELL);
      const r = Math.floor(y / CELL);
      let best = -1;
      let bestD = Infinity;
      for (let ring = 1; ring <= 4 && best < 0; ring++) {
        for (let rr = Math.max(0, r - ring); rr <= Math.min(rows - 1, r + ring); rr++) {
          for (let cc = Math.max(0, c - ring); cc <= Math.min(cols - 1, c + ring); cc++) {
            for (const n of cells[rr * cols + cc]) {
              const d = (px[n] - x) ** 2 + (py[n] - y) ** 2;
              if (d < bestD) {
                bestD = d;
                best = n;
              }
            }
          }
        }
      }
      if (best < 0) continue;
      sx[best] += (x + 0.5) * wt;
      sy[best] += (y + 0.5) * wt;
      sw[best] += wt;
      area[best]++;
    }
  }
  for (let n = 0; n < COUNT; n++) {
    if (sw[n] === 0) continue;
    px[n] = sx[n] / sw[n];
    py[n] = sy[n] / sw[n];
  }
}

const out = Buffer.alloc(COUNT * BYTES);
const strokes = [];
for (let n = 0; n < COUNT; n++) {
  const i = clamp(Math.floor(py[n]), 0, h - 1) * w + clamp(Math.floor(px[n]), 0, w - 1);
  // Eigenvector along the edge. Where there is no edge, fall back to a 45° hatch.
  const strength = Math.hypot(sxx[i] - syy[i], 2 * sxy[i]);
  const along = 0.5 * Math.atan2(2 * sxy[i], sxx[i] - syy[i]) + Math.PI / 2;
  const angle = strength > 2e-6 ? along : -Math.PI / 4;
  const wrapped = ((angle % Math.PI) + Math.PI) % Math.PI;

  const isInk = tone[i] < (MID_LOW + MID_HIGH) / 2;
  const a = amount[i];
  const spacing = Math.sqrt(Math.max(area[n], 1));
  const encoded = isInk ? Math.round(127 * (1 - a)) : Math.round(128 + 127 * a);

  out.writeUInt16LE(Math.round(clamp(px[n] / w) * 65535), n * BYTES);
  out.writeUInt16LE(Math.round(clamp(py[n] / h) * 65535), n * BYTES + 2);
  out.writeUInt8(Math.min(255, Math.floor((wrapped / Math.PI) * 256)), n * BYTES + 4);
  out.writeUInt8(encoded, n * BYTES + 5);
  out.writeUInt8(Math.min(255, Math.round(spacing * 24)), n * BYTES + 6);
  strokes.push({ x: px[n], y: py[n], angle: wrapped, isInk, a, spacing });
}
await writeFile(TARGET, out);
console.log(`${COUNT} strokes, ${w}x${h}, ${(out.length / 1024).toFixed(0)} KB -> ${TARGET}`);

// Static versions: the fallback for browsers without WebGL2, and the share card.
const marks = strokes.map(({ x, y, angle, isInk, a, spacing }) => {
  const half = (spacing * (1 + a * 0.9)) / 2;
  const [dx, dy] = [Math.cos(angle) * half, Math.sin(angle) * half];
  const d = `M${(x - dx).toFixed(2)} ${(y - dy).toFixed(2)}L${(x + dx).toFixed(2)} ${(y + dy).toFixed(2)}`;
  return `<path d="${d}" stroke="${isInk ? "#0b1736" : "#fff"}" stroke-width="${(spacing * (0.2 + a * 0.52)).toFixed(2)}"/>`;
});
const still = await sharp(
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w * 1.6}" height="${h * 1.6}"><g stroke-linecap="round">${marks.join("")}</g></svg>`,
  ),
)
  .png()
  .toBuffer();
await sharp(still).webp({ quality: 80 }).toFile("public/portrait-still.webp");

const face = await sharp(still)
  .extract({ left: 90, top: 150, width: 930, height: 630 })
  .png()
  .toBuffer();
await sharp({ create: { width: 1200, height: 630, channels: 3, background: "#7ab8f5" } })
  .composite([{ input: face, left: 135, top: 0 }])
  .png({ palette: true })
  .toFile("public/og.png");
