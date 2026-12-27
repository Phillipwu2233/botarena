// A software rasterizer that implements the BotArena painter interface
// (game/src/painter.js) over a plain pixel buffer, so main.ts can render the
// app's real screens to PNG screenshots in a sandbox with nothing but Node's
// standard library. Shapes are flat fills; text is drawn from the baked
// DejaVu glyph atlas (tools/font-atlas.js, made by tools/make-font-atlas.py)
// with box-averaged coverage, so small type stays legible.
//
// The scenes it paints are the app's own view functions (game/src/views.js)
// fed by the app's own engine — the same code the browser runs, with only the
// raster backend swapped.

import { deflateSync } from 'node:zlib';
import { FONT_ATLAS } from './font-atlas.js';
import { measureText } from '../game/src/painter.js';

function parseColor(color) {
  const n = Number.parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---- glyph decoding -------------------------------------------------------

const glyphCache = new Map();

function glyphFor(fontKey, ch) {
  const cacheKey = `${fontKey}:${ch}`;
  if (glyphCache.has(cacheKey)) return glyphCache.get(cacheKey);
  const font = FONT_ATLAS[fontKey];
  const entry = font.glyphs[ch] || font.glyphs['?'];
  const [advance, w, h, offX, offY, packed] = entry;
  let mask = null;
  if (w > 0 && h > 0 && packed) {
    const rle = Buffer.from(packed, 'base64');
    mask = new Uint8Array(w * h);
    let pos = 0;
    for (let i = 0; i + 1 < rle.length && pos < mask.length; i += 2) {
      mask.fill(rle[i + 1], pos, Math.min(mask.length, pos + rle[i]));
      pos += rle[i];
    }
  }
  const glyph = { advance, w, h, offX, offY, mask };
  glyphCache.set(cacheKey, glyph);
  return glyph;
}

// ---- PNG encoding ---------------------------------------------------------

const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, 'ascii');
  data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** Encode an RGB buffer (row-major, 3 bytes per pixel) as a PNG. */
export function encodePng(rgb, width, height) {
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  // Per-row filter choice among None/Sub/Up by smallest summed absolute
  // signed byte value: flat UI art compresses far better with Sub/Up.
  for (let y = 0; y < height; y += 1) {
    const rowOff = y * (stride + 1);
    const srcOff = y * stride;
    let bestType = 0;
    let bestScore = Infinity;
    let bestRow = null;
    for (const type of [0, 1, 2]) {
      const row = Buffer.alloc(stride);
      let score = 0;
      for (let i = 0; i < stride; i += 1) {
        const left = i >= 3 ? rgb[srcOff + i - 3] : 0;
        const up = y > 0 ? rgb[srcOff - stride + i] : 0;
        let v = rgb[srcOff + i];
        if (type === 1) v = (v - left) & 255;
        else if (type === 2) v = (v - up) & 255;
        row[i] = v;
        score += v < 128 ? v : 256 - v;
      }
      if (score < bestScore) { bestScore = score; bestType = type; bestRow = row; }
    }
    raw[rowOff] = bestType;
    bestRow.copy(raw, rowOff + 1);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// ---- the raster painter ---------------------------------------------------

export function createRasterPainter(width, height) {
  const rgb = new Uint8Array(width * height * 3);
  const clipStack = [];
  let clip = { x0: 0, y0: 0, x1: width, y1: height };
  let fontSize = 14;
  let fontBold = false;

  function blendPixel(x, y, [r, g, b], coverage) {
    if (x < clip.x0 || x >= clip.x1 || y < clip.y0 || y >= clip.y1) return;
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = (y * width + x) * 3;
    if (coverage >= 1) {
      rgb[i] = r; rgb[i + 1] = g; rgb[i + 2] = b;
    } else if (coverage > 0) {
      rgb[i] += (r - rgb[i]) * coverage;
      rgb[i + 1] += (g - rgb[i + 1]) * coverage;
      rgb[i + 2] += (b - rgb[i + 2]) * coverage;
    }
  }

  function fillSpan(y, x0, x1, color) {
    if (y < clip.y0 || y >= clip.y1 || y < 0 || y >= height) return;
    const lo = Math.max(0, clip.x0, Math.floor(x0));
    const hi = Math.min(width, clip.x1, Math.ceil(x1));
    if (hi <= lo) return;
    const rowOff = (y * width + lo) * 3;
    for (let x = lo; x < hi; x += 1) {
      const i = rowOff + (x - lo) * 3;
      rgb[i] = color[0]; rgb[i + 1] = color[1]; rgb[i + 2] = color[2];
    }
  }

  function roundedRectHalfWidths(y, cy, h, r) {
    // Half-width of a rounded rect at row y (centre cy, height h, radius r).
    const dy = Math.abs(y - cy);
    const straight = h / 2 - r;
    if (dy <= straight) return null; // full width, signalled by null
    const into = dy - straight;
    return Math.sqrt(Math.max(0, r * r - into * into));
  }

  const painter = {
    width,
    height,
    setFont(size, bold = false) {
      fontSize = size;
      fontBold = bold;
    },
    measure(text) {
      return measureText(text, fontSize, fontBold);
    },
    text(text, x, y, color, align = 'left') {
      const rgbColor = parseColor(color);
      const fontKey = fontBold ? 'bold' : 'regular';
      const font = FONT_ATLAS[fontKey];
      const scale = fontSize / font.size;
      let penX = x;
      const total = measureText(text, fontSize, fontBold);
      if (align === 'center') penX = x - total / 2;
      else if (align === 'right') penX = x - total;
      for (const ch of String(text)) {
        const glyph = glyphFor(fontKey, ch);
        if (glyph.mask) {
          const gx0 = penX + glyph.offX * scale;
          const gy0 = y + glyph.offY * scale;
          const gw = glyph.w * scale;
          const gh = glyph.h * scale;
          const px0 = Math.max(0, Math.floor(gx0));
          const py0 = Math.max(0, Math.floor(gy0));
          const px1 = Math.min(width, Math.ceil(gx0 + gw));
          const py1 = Math.min(height, Math.ceil(gy0 + gh));
          for (let py = py0; py < py1; py += 1) {
            // Source rows this output row covers.
            const sy0 = Math.max(0, Math.floor(((py - gy0) / gh) * glyph.h));
            const sy1 = Math.min(glyph.h, Math.max(sy0 + 1, Math.ceil(((py + 1 - gy0) / gh) * glyph.h)));
            for (let px = px0; px < px1; px += 1) {
              const sx0 = Math.max(0, Math.floor(((px - gx0) / gw) * glyph.w));
              const sx1 = Math.min(glyph.w, Math.max(sx0 + 1, Math.ceil(((px + 1 - gx0) / gw) * glyph.w)));
              let sum = 0;
              let count = 0;
              for (let sy = sy0; sy < sy1; sy += 1) {
                for (let sx = sx0; sx < sx1; sx += 1) {
                  sum += glyph.mask[sy * glyph.w + sx];
                  count += 1;
                }
              }
              if (count > 0) blendPixel(px, py, rgbColor, sum / count / 255);
            }
          }
        }
        penX += glyph.advance * scale;
      }
    },
    fillRect(x, y, w, h, color) {
      const rgbColor = parseColor(color);
      for (let row = Math.floor(y); row < Math.ceil(y + h); row += 1) fillSpan(row, x, x + w, rgbColor);
    },
    strokeRect(x, y, w, h, color, lineWidth = 1) {
      painter.fillRect(x, y, w, lineWidth, color);
      painter.fillRect(x, y + h - lineWidth, w, lineWidth, color);
      painter.fillRect(x, y, lineWidth, h, color);
      painter.fillRect(x + w - lineWidth, y, lineWidth, h, color);
    },
    roundRect(x, y, w, h, r, color) {
      const rgbColor = parseColor(color);
      const cy = y + h / 2;
      const cx = x + w / 2;
      for (let row = Math.floor(y); row < Math.ceil(y + h); row += 1) {
        const corner = roundedRectHalfWidths(row + 0.5, cy, h, r);
        const half = corner === null ? w / 2 : (w / 2 - r) + corner;
        fillSpan(row, cx - half, cx + half, rgbColor);
      }
    },
    strokeRoundRect(x, y, w, h, r, color, lineWidth = 1) {
      // Ring test per pixel inside the bounding box: inside the outer shape
      // but outside the shape inset by the line width.
      const rgbColor = parseColor(color);
      const inside = (px, py, inset) => {
        const ix = x + inset;
        const iy = y + inset;
        const iw = w - inset * 2;
        const ih = h - inset * 2;
        const ir = Math.max(0, r - inset);
        if (px < ix || px >= ix + iw || py < iy || py >= iy + ih) return false;
        const dx = Math.max(ix + ir - px, 0, px - (ix + iw - ir - 1));
        const dy = Math.max(iy + ir - py, 0, py - (iy + ih - ir - 1));
        return dx * dx + dy * dy <= ir * ir;
      };
      for (let py = Math.floor(y); py < Math.ceil(y + h); py += 1) {
        for (let px = Math.floor(x); px < Math.ceil(x + w); px += 1) {
          if (inside(px, py, 0) && !inside(px, py, lineWidth)) blendPixel(px, py, rgbColor, 1);
        }
      }
    },
    circle(x, y, r, color) {
      const rgbColor = parseColor(color);
      for (let row = Math.floor(y - r); row < Math.ceil(y + r); row += 1) {
        const dy = row + 0.5 - y;
        if (Math.abs(dy) >= r) continue;
        const half = Math.sqrt(r * r - dy * dy);
        fillSpan(row, x - half, x + half, rgbColor);
      }
    },
    line(x1, y1, x2, y2, color, lineWidth = 1) {
      if (y1 === y2) { painter.fillRect(Math.min(x1, x2), y1 - lineWidth / 2, Math.abs(x2 - x1), lineWidth, color); return; }
      if (x1 === x2) { painter.fillRect(x1 - lineWidth / 2, Math.min(y1, y2), lineWidth, Math.abs(y2 - y1), color); return; }
      const rgbColor = parseColor(color);
      const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      for (let i = 0; i <= steps; i += 1) {
        const px = Math.round(x1 + ((x2 - x1) * i) / steps);
        const py = Math.round(y1 + ((y2 - y1) * i) / steps);
        blendPixel(px, py, rgbColor, 1);
      }
    },
    clip(x, y, w, h) {
      clipStack.push(clip);
      clip = {
        x0: Math.max(clip.x0, Math.floor(x)),
        y0: Math.max(clip.y0, Math.floor(y)),
        x1: Math.min(clip.x1, Math.ceil(x + w)),
        y1: Math.min(clip.y1, Math.ceil(y + h)),
      };
    },
    unclip() {
      clip = clipStack.pop() || { x0: 0, y0: 0, x1: width, y1: height };
    },
  };

  return {
    painter,
    toPng() {
      return encodePng(rgb, width, height);
    },
  };
}
