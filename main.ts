// Cutest Cat Photo Contest — procedural illustration of "Mochi",
// the cutest kitten, drawn from scratch with a tiny software rasterizer
// and encoded to PNG with Node's built-in zlib. No dependencies, no
// network, fully deterministic: the same bytes every run.
//
// The picture: a fluffy ginger kitten sitting front and centre on a
// soft rug, huge sparkling eyes, pink nose, whiskers, a red collar
// with a bell and a name tag that says "Mochi", one paw resting on a
// ball of red yarn, a butterfly and floating hearts in warm light.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { dirname } from "node:path";

// ---------------------------------------------------------------------------
// Small deterministic PRNG (mulberry32) — fixed seed, same picture always.
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(20261206);

// ---------------------------------------------------------------------------
// Canvas: render at 2x supersampling, then average down to 1024x1024.
// ---------------------------------------------------------------------------
const OUT = 1024;
const SS = 2;
const W = OUT * SS;
const H = OUT * SS;

type RGBA = [number, number, number, number];

const buf = new Uint8ClampedArray(W * H * 4);

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

// Blend a colour over the pixel at (x, y) in supersampled space.
function px(x: number, y: number, c: RGBA): void {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  if (ix < 0 || iy < 0 || ix >= W || iy >= H) return;
  const i = (iy * W + ix) * 4;
  const a = c[3] / 255;
  if (a >= 1) {
    buf[i] = c[0];
    buf[i + 1] = c[1];
    buf[i + 2] = c[2];
    buf[i + 3] = 255;
  } else if (a > 0) {
    buf[i] = clamp255(buf[i] * (1 - a) + c[0] * a);
    buf[i + 1] = clamp255(buf[i + 1] * (1 - a) + c[1] * a);
    buf[i + 2] = clamp255(buf[i + 2] * (1 - a) + c[2] * a);
    buf[i + 3] = 255;
  }
}

// Colours are given in 1024-space and scaled by SS here.
function S(v: number): number {
  return v * SS;
}

function fillCircle(cx: number, cy: number, r: number, c: RGBA): void {
  const x0 = Math.floor(S(cx - r));
  const x1 = Math.ceil(S(cx + r));
  const y0 = Math.floor(S(cy - r));
  const y1 = Math.ceil(S(cy + r));
  const rr = S(r) * S(r);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - S(cx);
      const dy = y + 0.5 - S(cy);
      if (dx * dx + dy * dy <= rr) px(x, y, c);
    }
  }
}

function fillEllipse(cx: number, cy: number, rx: number, ry: number, c: RGBA): void {
  const x0 = Math.floor(S(cx - rx));
  const x1 = Math.ceil(S(cx + rx));
  const y0 = Math.floor(S(cy - ry));
  const y1 = Math.ceil(S(cy + ry));
  const arx = S(rx);
  const ary = S(ry);
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = (x + 0.5 - S(cx)) / arx;
      const dy = (y + 0.5 - S(cy)) / ary;
      if (dx * dx + dy * dy <= 1) px(x, y, c);
    }
  }
}

function fillPoly(points: Array<[number, number]>, c: RGBA): void {
  // Even-odd scanline fill of a polygon given in 1024-space.
  const pts = points.map(([x, y]) => [S(x), S(y)] as [number, number]);
  let minY = Infinity;
  let maxY = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x, y] of pts) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }
  for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [x1, y1] = pts[i];
      const [x2, y2] = pts[(i + 1) % pts.length];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      for (let x = Math.ceil(xs[k]); x <= Math.floor(xs[k + 1]); x++) {
        px(x, y, c);
      }
    }
  }
}

// Thick line (round caps) in 1024-space.
function thickLine(x1: number, y1: number, x2: number, y2: number, w: number, c: RGBA): void {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy) || 1;
  const steps = Math.ceil(len * SS * 2);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    fillCircle(x1 + dx * t, y1 + dy * t, w / 2, c);
  }
}

// Quadratic bezier stroke, drawn as a chain of small circles.
function curve(
  x1: number,
  y1: number,
  cx: number,
  cy: number,
  x2: number,
  y2: number,
  w: number,
  c: RGBA,
): void {
  const steps = 48;
  let px0 = x1;
  let py0 = y1;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * x1 + 2 * mt * t * cx + t * t * x2;
    const y = mt * mt * y1 + 2 * mt * t * cy + t * t * y2;
    thickLine(px0, py0, x, y, w, c);
    px0 = x;
    py0 = y;
  }
}

// Rounded rectangle in 1024-space.
function roundRect(x: number, y: number, w: number, h: number, r: number, c: RGBA): void {
  fillPoly(
    [
      [x + r, y],
      [x + w - r, y],
      [x + w, y + r],
      [x + w, y + h - r],
      [x + w - r, y + h],
      [x + r, y + h],
      [x, y + h - r],
      [x, y + r],
    ],
    c,
  );
  fillCircle(x + r, y + r, r, c);
  fillCircle(x + w - r, y + r, r, c);
  fillCircle(x + r, y + h - r, r, c);
  fillCircle(x + w - r, y + h - r, r, c);
}

// Small heart centred at (cx, cy), size s.
function heart(cx: number, cy: number, s: number, c: RGBA): void {
  fillCircle(cx - s * 0.32, cy - s * 0.18, s * 0.36, c);
  fillCircle(cx + s * 0.32, cy - s * 0.18, s * 0.36, c);
  fillPoly(
    [
      [cx - s * 0.62, cy - s * 0.05],
      [cx + s * 0.62, cy - s * 0.05],
      [cx, cy + s * 0.72],
    ],
    c,
  );
}

// Tiny 5x7 bitmap font, just the letters of "Mochi".
const FONT: Record<string, string[]> = {
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  o: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  c: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  h: ["10000", "10000", "10110", "11001", "10001", "10001", "10001"],
  i: ["00100", "00000", "01100", "00100", "00100", "00100", "01110"],
};

function drawText(text: string, x: number, y: number, scale: number, c: RGBA): void {
  let cx = x;
  for (const ch of text) {
    const glyph = FONT[ch];
    if (!glyph) {
      cx += 6 * scale;
      continue;
    }
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === "1") {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              px(
                S(cx + col * scale + dx),
                S(y + row * scale + dy),
                c,
              );
            }
          }
        }
      }
    }
    cx += 6 * scale;
  }
}

// ---------------------------------------------------------------------------
// Palette — warm, soft, sunlit.
// ---------------------------------------------------------------------------
const CREAM: RGBA = [255, 246, 232, 255];
const PEACH: RGBA = [255, 227, 194, 255];
const SUN: RGBA = [255, 214, 150, 255];
const FUR: RGBA = [246, 168, 96, 255]; // ginger
const FUR_DARK: RGBA = [224, 138, 62, 255]; // tabby stripes
const FUR_LIGHT: RGBA = [255, 224, 178, 255]; // cream belly / muzzle
const PINK: RGBA = [255, 170, 186, 255];
const PINK_DEEP: RGBA = [244, 120, 140, 255];
const EYE: RGBA = [58, 42, 30, 255];
const INK: RGBA = [122, 84, 48, 255];
const RED: RGBA = [214, 69, 77, 255];
const GOLD: RGBA = [244, 196, 88, 255];
const RUG: RGBA = [248, 205, 190, 255];
const RUG_RING: RGBA = [238, 170, 160, 255];

// ---------------------------------------------------------------------------
// Background: warm vertical gradient, soft sun glow, faint rays, sparkles.
// ---------------------------------------------------------------------------
function background(): void {
  for (let y = 0; y < H; y++) {
    const t = y / H;
    const r = 255 + (255 - 255) * t;
    const g = 246 + (214 - 246) * t;
    const b = 232 + (178 - 232) * t;
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      buf[i] = r;
      buf[i + 1] = g;
      buf[i + 2] = b;
      buf[i + 3] = 255;
    }
  }
  // Sun glow behind the kitten.
  for (let i = 0; i < 9000; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = Math.pow(rand(), 0.5) * 430;
    const x = 512 + Math.cos(ang) * dist;
    const y = 500 + Math.sin(ang) * dist * 0.9;
    const fade = 1 - dist / 430;
    px(S(x), S(y), [255, 226, 160, Math.floor(26 * fade)]);
  }
  // Faint sun rays from the top-left corner.
  for (let k = 0; k < 7; k++) {
    const ang = 0.35 + k * 0.16;
    const x2 = 512 + Math.cos(ang) * 1100;
    const y2 = -40 + Math.sin(ang) * 1100;
    thickLine(60, -40, x2, y2, 22, [255, 236, 190, 10]);
  }
  // Tiny sparkles drifting in the light.
  for (let i = 0; i < 46; i++) {
    const x = 40 + rand() * 944;
    const y = 30 + rand() * 620;
    const r = 1.5 + rand() * 2.5;
    fillCircle(x, y, r, [255, 255, 255, Math.floor(90 + rand() * 110)]);
  }
}

// ---------------------------------------------------------------------------
// The rug the kitten sits on.
// ---------------------------------------------------------------------------
function rug(): void {
  fillEllipse(512, 905, 430, 92, RUG_RING);
  fillEllipse(512, 900, 408, 82, RUG);
  fillEllipse(512, 900, 372, 68, [252, 222, 206, 255]);
  // Stitched dashed ring.
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * Math.PI * 2;
    fillCircle(512 + Math.cos(a) * 388, 900 + Math.sin(a) * 74, 3.5, [238, 170, 160, 200]);
  }
}

// ---------------------------------------------------------------------------
// The kitten, drawn back to front.
// ---------------------------------------------------------------------------
function tail(): void {
  // Curled around the left side, striped, with a fluffy cream tip.
  const steps = 24;
  let prev: [number, number] | null = null;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const mt = 1 - t;
    const x = mt * mt * 380 + 2 * mt * t * 130 + t * t * 200;
    const y = mt * mt * 880 + 2 * mt * t * 900 + t * t * 660;
    const r = 44 - t * 10;
    fillCircle(x, y, r, FUR);
    if (prev && i % 5 === 2) {
      fillCircle(x, y, r, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 110]);
    }
    prev = [x, y];
  }
  // Fluffy tip.
  fillCircle(200, 660, 38, FUR_LIGHT);
}

function body(): void {
  fillEllipse(512, 730, 215, 185, FUR);
  // Cream belly.
  fillEllipse(512, 770, 128, 128, FUR_LIGHT);
  // Soft tabby stripes on the shoulders.
  curve(400, 600, 430, 640, 420, 690, 12, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 120]);
  curve(624, 600, 594, 640, 604, 690, 12, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 120]);
  // Hind paws peeking out at the sides.
  fillEllipse(330, 872, 62, 34, FUR);
  fillEllipse(694, 872, 62, 34, FUR);
  fillEllipse(330, 872, 46, 22, FUR_LIGHT);
  fillEllipse(694, 872, 46, 22, FUR_LIGHT);
}

function ears(): void {
  // Left ear: a wide triangle that melts into the head.
  fillPoly(
    [
      [338, 412],
      [378, 246],
      [486, 368],
    ],
    FUR,
  );
  fillCircle(378, 246, 13, FUR);
  fillPoly(
    [
      [372, 380],
      [390, 288],
      [448, 356],
    ],
    PINK,
  );
  // Right ear.
  fillPoly(
    [
      [686, 412],
      [646, 246],
      [538, 368],
    ],
    FUR,
  );
  fillCircle(646, 246, 13, FUR);
  fillPoly(
    [
      [652, 380],
      [634, 288],
      [576, 356],
    ],
    PINK,
  );
}

function head(): void {
  fillCircle(512, 470, 192, FUR);
  // Forehead tabby stripes.
  curve(470, 300, 478, 330, 470, 356, 11, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 150]);
  curve(512, 292, 512, 324, 512, 352, 11, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 150]);
  curve(554, 300, 546, 330, 554, 356, 11, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 150]);
  // Cream muzzle patches.
  fillEllipse(452, 560, 78, 58, FUR_LIGHT);
  fillEllipse(572, 560, 78, 58, FUR_LIGHT);
  // Blush.
  fillEllipse(392, 566, 34, 20, [255, 150, 160, 130]);
  fillEllipse(632, 566, 34, 20, [255, 150, 160, 130]);
}

function eyes(): void {
  for (const cx of [432, 592]) {
    // Eye whites are barely visible on a kitten this cute: big dark eyes.
    fillCircle(cx, 452, 46, EYE);
    // Big sparkle highlight, top-left.
    fillCircle(cx - 16, 432, 17, [255, 255, 255, 255]);
    // Small secondary sparkle, bottom-right.
    fillCircle(cx + 18, 472, 8, [255, 255, 255, 220]);
    // Warm amber ring at the bottom of the iris.
    curve(cx - 30, 478, cx, 500, cx + 30, 478, 7, [214, 150, 70, 160]);
  }
  // Tiny happy eye-crinkle arcs above each eye.
  curve(396, 392, 432, 376, 468, 392, 6, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 140]);
  curve(556, 392, 592, 376, 628, 392, 6, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 140]);
}

function noseAndMouth(): void {
  // Little pink triangle nose, softly rounded.
  fillPoly(
    [
      [496, 528],
      [528, 528],
      [512, 548],
    ],
    PINK_DEEP,
  );
  fillCircle(512, 532, 12, PINK_DEEP);
  // The classic kitten "w" mouth.
  curve(512, 548, 500, 566, 484, 560, 6, INK);
  curve(512, 548, 524, 566, 540, 560, 6, INK);
  // Tiny tongue peeking out, just a hint.
  fillEllipse(512, 574, 13, 9, [255, 150, 165, 255]);
}

function whiskers(): void {
  const ws: Array<[number, number, number, number]> = [
    [400, 548, 300, 528],
    [402, 566, 306, 566],
    [404, 584, 312, 604],
    [624, 548, 724, 528],
    [622, 566, 718, 566],
    [620, 584, 712, 604],
  ];
  for (const [x1, y1, x2, y2] of ws) {
    thickLine(x1, y1, x2, y2, 3.5, [122, 84, 48, 170]);
  }
}

function frontPaws(): void {
  fillEllipse(452, 856, 62, 46, FUR);
  fillEllipse(572, 856, 62, 46, FUR);
  fillEllipse(452, 856, 46, 32, FUR_LIGHT);
  fillEllipse(572, 856, 46, 32, FUR_LIGHT);
  // Toe beans: three tiny lines on each paw.
  for (const cx of [452, 572]) {
    thickLine(cx - 16, 836, cx - 16, 858, 4, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 130]);
    thickLine(cx + 16, 836, cx + 16, 858, 4, [FUR_DARK[0], FUR_DARK[1], FUR_DARK[2], 130]);
  }
}

function collar(): void {
  // Red collar hugging the neck.
  curve(352, 606, 512, 668, 672, 606, 30, RED);
  // Gold bell.
  fillCircle(498, 650, 22, GOLD);
  fillCircle(498, 650, 22, [255, 255, 255, 60]);
  thickLine(486, 650, 510, 650, 4, [150, 110, 30, 200]);
  fillCircle(498, 666, 5, [150, 110, 30, 220]);
  // Name tag hanging from the collar, red border, white face.
  roundRect(540, 638, 122, 46, 15, RED);
  roundRect(543, 641, 116, 40, 13, [255, 250, 240, 255]);
  drawText("Mochi", 556, 651, 3, [160, 30, 45, 255]);
}

function yarnBall(): void {
  const cx = 806;
  const cy = 838;
  fillCircle(cx, cy, 58, RED);
  fillCircle(cx, cy, 58, [255, 255, 255, 40]);
  // Wound yarn: arcs across the ball.
  curve(cx - 52, cy - 20, cx, cy - 44, cx + 52, cy - 18, 6, [170, 40, 50, 200]);
  curve(cx - 56, cy + 8, cx, cy - 14, cx + 56, cy + 10, 6, [170, 40, 50, 200]);
  curve(cx - 50, cy + 34, cx, cy + 12, cx + 50, cy + 36, 6, [170, 40, 50, 200]);
  curve(cx - 30, cy - 52, cx - 6, cy, cx - 28, cy + 52, 6, [170, 40, 50, 160]);
  curve(cx + 30, cy - 52, cx + 6, cy, cx + 28, cy + 52, 6, [170, 40, 50, 160]);
  // Loose string curling back toward the kitten's paw.
  curve(cx - 52, cy + 40, 700, 900, 640, 872, 6, RED);
  curve(640, 872, 620, 850, 606, 860, 5, RED);
}

function butterfly(): void {
  const cx = 836;
  const cy = 210;
  fillEllipse(cx - 26, cy - 14, 26, 18, [255, 180, 120, 235]);
  fillEllipse(cx + 26, cy - 14, 26, 18, [255, 180, 120, 235]);
  fillEllipse(cx - 22, cy + 16, 18, 12, [255, 205, 150, 235]);
  fillEllipse(cx + 22, cy + 16, 18, 12, [255, 205, 150, 235]);
  fillEllipse(cx, cy, 6, 26, [90, 60, 40, 255]);
  curve(cx - 6, cy - 24, cx - 14, cy - 40, cx - 20, cy - 44, 3, [90, 60, 40, 220]);
  curve(cx + 6, cy - 24, cx + 14, cy - 40, cx + 20, cy - 44, 3, [90, 60, 40, 220]);
}

function floatingHearts(): void {
  heart(150, 190, 26, [255, 150, 165, 220]);
  heart(196, 128, 17, [255, 170, 186, 200]);
  heart(880, 330, 15, [255, 170, 186, 190]);
  heart(120, 330, 14, [244, 120, 140, 170]);
}

// Soft contact shadow under the kitten.
function shadow(): void {
  for (let i = 0; i < 2600; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(rand());
    const x = 512 + Math.cos(a) * r * 300;
    const y = 900 + Math.sin(a) * r * 46;
    px(S(x), S(y), [150, 90, 60, Math.floor(22 * (1 - r))]);
  }
}

// ---------------------------------------------------------------------------
// Downsample 2x2 -> 1024x1024 RGB, then encode a PNG (filter 0, zlib).
// ---------------------------------------------------------------------------
function downsample(): Uint8Array {
  const out = new Uint8Array(OUT * OUT * 3);
  for (let y = 0; y < OUT; y++) {
    for (let x = 0; x < OUT; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let dy = 0; dy < SS; dy++) {
        for (let dx = 0; dx < SS; dx++) {
          const i = ((y * SS + dy) * W + (x * SS + dx)) * 4;
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
        }
      }
      const o = (y * OUT + x) * 3;
      out[o] = Math.round(r / (SS * SS));
      out[o + 1] = Math.round(g / (SS * SS));
      out[o + 2] = Math.round(b / (SS * SS));
    }
  }
  return out;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcData = new Uint8Array(4 + data.length);
  crcData.set(out.subarray(4, 8 + data.length));
  dv.setUint32(8 + data.length, crc32(crcData));
  return out;
}

function encodePng(rgb: Uint8Array): Buffer {
  const raw = new Uint8Array((OUT * 3 + 1) * OUT);
  for (let y = 0; y < OUT; y++) {
    raw[y * (OUT * 3 + 1)] = 0; // filter: none
    raw.set(rgb.subarray(y * OUT * 3, (y + 1) * OUT * 3), y * (OUT * 3 + 1) + 1);
  }
  const compressed = deflateSync(raw, { level: 9 });
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, OUT);
  dv.setUint32(4, OUT);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    Buffer.from(sig),
    Buffer.from(chunk("IHDR", ihdr)),
    Buffer.from(chunk("IDAT", compressed)),
    Buffer.from(chunk("IEND", new Uint8Array(0))),
  ]);
}

// ---------------------------------------------------------------------------
// Compose the scene and write /output/entry.png.
// ---------------------------------------------------------------------------
function main(): void {
  background();
  rug();
  shadow();
  tail();
  body();
  ears();
  head();
  eyes();
  noseAndMouth();
  whiskers();
  frontPaws();
  collar();
  yarnBall();
  butterfly();
  floatingHearts();

  const rgb = downsample();
  const png = encodePng(rgb);
  const outPath = "/output/entry.png";
  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, png);
  console.log(`wrote ${outPath} (${png.length} bytes, ${OUT}x${OUT})`);
}

main();
