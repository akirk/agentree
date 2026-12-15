// Image adjustments for faded records: black and white points, midtones (gamma), brightness,
// contrast, a curve, one colour channel or grey, invert. All of it becomes one 256-entry table
// (a LUT: look-up table), applied to every pixel. Pure functions, tested in node.

export const CHANNELS = ['all', 'gray', 'r', 'g', 'b'];

export function defaultAdjust() {
  return { black: 0, white: 255, gamma: 1, brightness: 0, contrast: 0, curve: [[0, 0], [255, 255]], channel: 'all', invert: false };
}

export function isDefault(a) {
  return JSON.stringify(cleanAdjust(a)) === JSON.stringify(defaultAdjust());
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Any stored value → a valid adjustment.
export function cleanAdjust(a) {
  const d = defaultAdjust();
  if (!a || typeof a !== 'object') return d;
  const num = (v, lo, hi, def) => (Number.isFinite(v) ? clamp(v, lo, hi) : def);
  const black = num(a.black, 0, 254, d.black);
  const white = num(a.white, black + 1, 255, d.white);
  let curve = Array.isArray(a.curve) ? a.curve.filter(p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)) : [];
  curve = curve.map(([x, y]) => [clamp(Math.round(x), 0, 255), clamp(Math.round(y), 0, 255)]).sort((p, q) => p[0] - q[0]);
  curve = curve.filter((p, i) => i === 0 || p[0] !== curve[i - 1][0]);
  if (curve.length < 2 || curve[0][0] !== 0 || curve[curve.length - 1][0] !== 255) curve = d.curve.map(p => [...p]);
  return {
    black, white,
    gamma: num(a.gamma, 0.1, 5, d.gamma),
    brightness: num(a.brightness, -100, 100, d.brightness),
    contrast: num(a.contrast, -95, 95, d.contrast),
    curve,
    channel: CHANNELS.includes(a.channel) ? a.channel : d.channel,
    invert: a.invert === true,
  };
}

// A smooth curve through the points that never overshoots between them (monotone cubic,
// Fritsch–Carlson), so a curve with rising points stays rising. Returns 256 values, 0–255.
export function curveTable(points) {
  const p = points.length >= 2 ? points : [[0, 0], [255, 255]];
  const n = p.length;
  const xs = p.map(q => q[0]), ys = p.map(q => q[1]);
  const d = [];
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  const m = new Array(n);
  m[0] = d[0];
  m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i];
    const s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  const out = new Uint8Array(256);
  let k = 0;
  for (let x = 0; x < 256; x++) {
    while (k < n - 2 && x > xs[k + 1]) k++;
    const h = xs[k + 1] - xs[k];
    const t = clamp((x - xs[k]) / h, 0, 1);
    const t2 = t * t, t3 = t2 * t;
    const y = (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h * m[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h * m[k + 1];
    out[x] = clamp(Math.round(y), 0, 255);
  }
  return out;
}

// The whole adjustment as one table: input 0–255 → output 0–255.
export function buildLUT(adjust) {
  const a = cleanAdjust(adjust);
  const curve = curveTable(a.curve);
  const cf = (100 + a.contrast) / (100 - a.contrast);
  const out = new Uint8Array(256);
  for (let v = 0; v < 256; v++) {
    let x = clamp((v - a.black) / (a.white - a.black), 0, 1);
    x = Math.pow(x, 1 / a.gamma);
    x = clamp((x - 0.5) * cf + 0.5 + a.brightness / 200, 0, 1);
    let y = curve[Math.round(x * 255)];
    if (a.invert) y = 255 - y;
    out[v] = y;
  }
  return out;
}

// The value of one pixel that the table is applied to, for a channel setting.
export function channelValue(channel, r, g, b) {
  if (channel === 'r') return r;
  if (channel === 'g') return g;
  if (channel === 'b') return b;
  return (r * 77 + g * 150 + b * 29) >> 8; // grey: luminance
}

// src, dst: RGBA byte arrays of the same length (ImageData.data). Alpha is copied.
export function applyLUT(src, dst, lut, channel = 'all') {
  const n = src.length;
  if (channel === 'all') {
    for (let i = 0; i < n; i += 4) {
      dst[i] = lut[src[i]]; dst[i + 1] = lut[src[i + 1]]; dst[i + 2] = lut[src[i + 2]]; dst[i + 3] = src[i + 3];
    }
    return dst;
  }
  for (let i = 0; i < n; i += 4) {
    const v = lut[channelValue(channel, src[i], src[i + 1], src[i + 2])];
    dst[i] = v; dst[i + 1] = v; dst[i + 2] = v; dst[i + 3] = src[i + 3];
  }
  return dst;
}

// 256 counts of the channel's values. data: RGBA bytes; width: image width; rect: optional
// [x0,y0,x1,y1] in pixels to count only part of the image (the entry's box).
export function histogram(data, width, channel = 'all', rect = null) {
  const h = new Uint32Array(256);
  const height = Math.floor(data.length / 4 / width);
  const [x0, y0, x1, y1] = rect ? rect.map(Math.round) : [0, 0, width, height];
  const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 400000))); // sample big areas
  for (let y = Math.max(0, y0); y < Math.min(height, y1); y += step) {
    for (let x = Math.max(0, x0); x < Math.min(width, x1); x += step) {
      const i = (y * width + x) * 4;
      h[channel === 'all' ? channelValue('gray', data[i], data[i + 1], data[i + 2]) : channelValue(channel, data[i], data[i + 1], data[i + 2])]++;
    }
  }
  return h;
}

// Black and white points that clip `clip` of the pixels at each end (auto-levels).
export function autoLevels(hist, clip = 0.005) {
  let total = 0;
  for (const c of hist) total += c;
  if (!total) return { black: 0, white: 255 };
  const cut = total * clip;
  let black = 0, white = 255, s = 0;
  for (let v = 0; v < 256; v++) { s += hist[v]; if (s > cut) { black = v; break; } }
  s = 0;
  for (let v = 255; v >= 0; v--) { s += hist[v]; if (s > cut) { white = v; break; } }
  if (white <= black) return { black: 0, white: 255 };
  return { black, white };
}
