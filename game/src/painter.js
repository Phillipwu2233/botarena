// The painter: the one drawing API every BotArena screen is written against.
// In the browser it wraps a real CanvasRenderingContext2D; in Node, main.ts
// paints the screenshots with a software rasterizer (tools/raster.js) that
// implements the same calls. Text is measured with the baked DejaVu advance
// widths (fontmetrics.js) on both sides, so the layout is identical.
//
// Coordinates are plain pixels in a 1280x800 scene. y for text is the
// baseline. Colours are '#rrggbb' strings.

import { FONT_METRICS } from './fontmetrics.js';

const FONT_STACK = '"DejaVu Sans", system-ui, -apple-system, "Segoe UI", sans-serif';

/** Width of a string at a pixel size, from the baked advance widths. */
export function measureText(text, size, bold = false) {
  const metrics = FONT_METRICS[bold ? 'bold' : 'regular'];
  const scale = size / metrics.size;
  let width = 0;
  for (const ch of String(text)) {
    const advance = metrics.advances[ch.codePointAt(0)] ?? metrics.advances[63];
    width += advance * scale;
  }
  return width;
}

/** The CSS font string the browser backend uses for a size and weight. */
export function fontString(size, bold = false) {
  return `${bold ? '700 ' : ''}${size}px ${FONT_STACK}`;
}

/**
 * Wrap a CanvasRenderingContext2D as a painter. The context is expected to
 * already be scaled so that one unit is one scene pixel.
 */
export function createCanvasPainter(ctx, width, height) {
  let fontSize = 14;
  let fontBold = false;
  return {
    width,
    height,
    setFont(size, bold = false) {
      fontSize = size;
      fontBold = bold;
      ctx.font = fontString(size, bold);
    },
    measure(text) {
      return measureText(text, fontSize, fontBold);
    },
    text(text, x, y, color, align = 'left') {
      ctx.fillStyle = color;
      ctx.textAlign = align;
      ctx.textBaseline = 'alphabetic';
      ctx.fillText(String(text), x, y);
    },
    fillRect(x, y, w, h, color) {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    },
    strokeRect(x, y, w, h, color, lineWidth = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(x, y, w, h);
    },
    roundRect(x, y, w, h, r, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.fill();
    },
    strokeRoundRect(x, y, w, h, r, color, lineWidth = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, r);
      ctx.stroke();
    },
    circle(x, y, r, color) {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    },
    line(x1, y1, x2, y2, color, lineWidth = 1) {
      ctx.strokeStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    },
    clip(x, y, w, h) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
    },
    unclip() {
      ctx.restore();
    },
  };
}
