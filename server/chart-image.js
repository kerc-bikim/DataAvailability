/**
 * 관측소 막대 차트와 가용성 타임라인.
 * 화면 ApexCharts와 같은 세로 막대·축·범례를 그린다.
 * 한글은 Noto Sans KR 윤곽으로 SVG와 PNG에 같이 넣는다.
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const opentype = require('opentype.js');

const PNG_SCALE = 2;
const MAX_LAYOUT_WIDTH = 2048;
const MAX_LAYOUT_HEIGHT = 2048;
const MAX_PNG_WIDTH = MAX_LAYOUT_WIDTH * PNG_SCALE;
const MAX_PNG_HEIGHT = MAX_LAYOUT_HEIGHT * PNG_SCALE;

const BLUE = [29, 78, 216];
const COMPLETE = [34, 197, 94];
const PARTIAL = [245, 158, 11];
const GAP = [239, 68, 68];
const AXIS = [100, 116, 139];
const INK = [15, 23, 42];
const GRID = [226, 232, 240];

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const name = Buffer.from(type);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([name, data])), 0);
  return Buffer.concat([length, name, data, crc]);
}

function encodePng(width, height, rgb) {
  if (width < 1 || height < 1 || width > MAX_PNG_WIDTH || height > MAX_PNG_HEIGHT) {
    throw new Error('그림 크기가 한도를 넘습니다.');
  }
  const stride = width * 3;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y += 1) {
    const row = y * (stride + 1);
    raw[row] = 0;
    rgb.copy(raw, row + 1, y * stride, y * stride + stride);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

const FONT_FILES = {
  korean: 'noto-sans-kr-korean-400-normal.woff',
  latin: 'noto-sans-kr-latin-400-normal.woff',
  latinBold: 'noto-sans-kr-latin-700-normal.woff',
};

let fontSet;
const maskCache = new Map();

function readFont(name) {
  const file = path.join(__dirname, 'fonts', FONT_FILES[name]);
  return opentype.parse(fs.readFileSync(file));
}

function fonts() {
  if (!fontSet) {
    const korean = readFont('korean');
    const latin = readFont('latin');
    const latinBold = readFont('latinBold');
    fontSet = {
      regular: [korean, latin],
      bold: [korean, latinBold],
    };
  }
  return fontSet;
}

function pickGlyph(list, ch) {
  const code = ch.codePointAt(0);
  for (const font of list) {
    const glyph = font.charToGlyph(ch);
    if (glyph && glyph.unicode === code) return { font, glyph };
  }
  return { font: list[0], glyph: list[0].charToGlyph(ch) };
}

function textWidth(text, size, weight) {
  const list = fonts()[weight === 'bold' ? 'bold' : 'regular'];
  let width = 0;
  for (const ch of String(text)) {
    const { font, glyph } = pickGlyph(list, ch);
    width += ((glyph.advanceWidth || 0) * size) / font.unitsPerEm;
  }
  return width;
}

function flattenPath(pathData) {
  const contours = [];
  let current = [];
  let cx = 0;
  let cy = 0;
  let sx = 0;
  let sy = 0;
  const steps = 5;
  for (const cmd of pathData.commands) {
    if (cmd.type === 'M') {
      if (current.length) contours.push(current);
      current = [{ x: cmd.x, y: cmd.y }];
      cx = sx = cmd.x;
      cy = sy = cmd.y;
    } else if (cmd.type === 'L') {
      current.push({ x: cmd.x, y: cmd.y });
      cx = cmd.x;
      cy = cmd.y;
    } else if (cmd.type === 'Q') {
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * cx + 2 * mt * t * cmd.x1 + t * t * cmd.x,
          y: mt * mt * cy + 2 * mt * t * cmd.y1 + t * t * cmd.y,
        });
      }
      cx = cmd.x;
      cy = cmd.y;
    } else if (cmd.type === 'C') {
      for (let i = 1; i <= steps; i += 1) {
        const t = i / steps;
        const mt = 1 - t;
        current.push({
          x: mt * mt * mt * cx + 3 * mt * mt * t * cmd.x1 + 3 * mt * t * t * cmd.x2 + t * t * t * cmd.x,
          y: mt * mt * mt * cy + 3 * mt * mt * t * cmd.y1 + 3 * mt * t * t * cmd.y2 + t * t * t * cmd.y,
        });
      }
      cx = cmd.x;
      cy = cmd.y;
    } else if (cmd.type === 'Z') {
      if (current.length) {
        current.push({ x: sx, y: sy });
        contours.push(current);
      }
      current = [];
      cx = sx;
      cy = sy;
    }
  }
  if (current.length) contours.push(current);
  return contours;
}

function fillContours(canvas, contours, color) {
  let minY = Infinity;
  let maxY = -Infinity;
  for (const contour of contours) {
    for (const point of contour) {
      if (point.y < minY) minY = point.y;
      if (point.y > maxY) maxY = point.y;
    }
  }
  if (!Number.isFinite(minY)) return;
  const y0 = Math.max(0, Math.floor(minY));
  const y1 = Math.min(canvas.height - 1, Math.ceil(maxY));
  for (let y = y0; y <= y1; y += 1) {
    const scan = y + 0.5;
    const xs = [];
    for (const contour of contours) {
      for (let i = 0; i < contour.length - 1; i += 1) {
        const a = contour[i];
        const b = contour[i + 1];
        if ((a.y <= scan && b.y > scan) || (b.y <= scan && a.y > scan)) {
          const t = (scan - a.y) / (b.y - a.y);
          xs.push(a.x + t * (b.x - a.x));
        }
      }
    }
    xs.sort((left, right) => left - right);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xStart = Math.max(0, Math.ceil(xs[i]));
      const xEnd = Math.min(canvas.width - 1, Math.floor(xs[i + 1]));
      for (let x = xStart; x <= xEnd; x += 1) canvas.pixel(x, y, color);
    }
  }
}

function glyphMask(weight, font, glyph, size) {
  const key = `${weight}:${glyph.index}:${size}:${font.unitsPerEm}`;
  const cached = maskCache.get(key);
  if (cached) return cached;
  const sample = 2;
  const advance = ((glyph.advanceWidth || 0) * size) / font.unitsPerEm;
  const box = glyph.getBoundingBox();
  if (!Number.isFinite(box.x1) || !(box.x2 > box.x1) || !(box.y2 > box.y1)) {
    const empty = { mask: new Uint8Array(0), width: 0, height: 0, left: 0, top: 0, advance };
    maskCache.set(key, empty);
    return empty;
  }
  const scale = (size * sample) / font.unitsPerEm;
  const left = Math.floor(box.x1 * scale) - sample;
  const top = Math.floor(-box.y2 * scale) - sample;
  const right = Math.ceil(box.x2 * scale) + sample;
  const bottom = Math.ceil(-box.y1 * scale) + sample;
  const bigW = Math.max(1, right - left);
  const bigH = Math.max(1, bottom - top);
  const canvas = Canvas(bigW, bigH);
  fillContours(canvas, flattenPath(glyph.getPath(-left, -top, size * sample)), [0, 0, 0]);
  const width = Math.max(1, Math.ceil(bigW / sample));
  const height = Math.max(1, Math.ceil(bigH / sample));
  const mask = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let sum = 0;
      let count = 0;
      for (let oy = 0; oy < sample; oy += 1) {
        for (let ox = 0; ox < sample; ox += 1) {
          const sx = x * sample + ox;
          const sy = y * sample + oy;
          if (sx >= bigW || sy >= bigH) continue;
          count += 1;
          if (canvas.rgb[(sy * bigW + sx) * 3] < 128) sum += 1;
        }
      }
      mask[y * width + x] = count ? Math.round((255 * sum) / count) : 0;
    }
  }
  const packed = { mask, width, height, left: left / sample, top: top / sample, advance };
  maskCache.set(key, packed);
  return packed;
}

function blendPixel(canvas, x, y, color, alpha) {
  if (alpha <= 0 || x < 0 || y < 0 || x >= canvas.width || y >= canvas.height) return;
  const i = (y * canvas.width + x) * 3;
  const t = alpha;
  const rgb = canvas.rgb;
  rgb[i] = Math.round(rgb[i] * (1 - t) + color[0] * t);
  rgb[i + 1] = Math.round(rgb[i + 1] * (1 - t) + color[1] * t);
  rgb[i + 2] = Math.round(rgb[i + 2] * (1 - t) + color[2] * t);
}

function blitMask(canvas, packed, dx, dy, color) {
  if (!packed.width || !packed.height) return;
  const x0 = Math.round(dx + packed.left);
  const y0 = Math.round(dy + packed.top);
  for (let y = 0; y < packed.height; y += 1) {
    const yy = y0 + y;
    if (yy < 0 || yy >= canvas.height) continue;
    for (let x = 0; x < packed.width; x += 1) {
      const alpha = packed.mask[y * packed.width + x] / 255;
      if (alpha < 0.04) continue;
      const xx = x0 + x;
      blendPixel(canvas, xx, yy, color, alpha);
    }
  }
}

function drawFontLine(canvas, text, x, baseline, size, color, weight) {
  const list = fonts()[weight === 'bold' ? 'bold' : 'regular'];
  let cursor = x;
  for (const ch of String(text)) {
    const { font, glyph } = pickGlyph(list, ch);
    const packed = glyphMask(weight || 'regular', font, glyph, size);
    blitMask(canvas, packed, cursor, baseline, color);
    cursor += packed.advance;
  }
}

function textPathData(text, x, baseline, size, weight) {
  const list = fonts()[weight === 'bold' ? 'bold' : 'regular'];
  const parts = [];
  let cursor = x;
  for (const ch of String(text)) {
    const { font, glyph } = pickGlyph(list, ch);
    const data = glyph.getPath(cursor, baseline, size).toPathData(1);
    if (data) parts.push(data);
    cursor += ((glyph.advanceWidth || 0) * size) / font.unitsPerEm;
  }
  return parts.join(' ');
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

let embeddedFontCss;

function fontCss() {
  if (embeddedFontCss) return embeddedFontCss;
  const file = (name) => fs.readFileSync(path.join(__dirname, 'fonts', FONT_FILES[name])).toString('base64');
  const face = (weight, name, range) =>
    `@font-face{font-family:'Noto Sans KR';font-style:normal;font-weight:${weight};src:url(data:font/woff;base64,${file(name)}) format('woff');unicode-range:${range};}`;
  embeddedFontCss = [
    face(400, 'korean', 'U+1100-11FF,U+3130-318F,U+AC00-D7A3'),
    face(400, 'latin', 'U+0000-00FF'),
    face(700, 'latinBold', 'U+0000-00FF'),
  ].join('');
  return embeddedFontCss;
}

function svgText(shape) {
  const size = shape.size || 12;
  const weight = shape.weight === 'bold' ? 700 : 400;
  const anchor = shape.anchor === 'middle' ? 'middle' : shape.anchor === 'end' ? 'end' : 'start';
  const fill = shape.fill || '#0f172a';
  const rotate = shape.rotate ? ` rotate(${shape.rotate})` : '';
  return (
    `<text x="0" y="0" fill="${fill}" font-family="Noto Sans KR, Malgun Gothic, sans-serif" ` +
    `font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" ` +
    `transform="translate(${shape.x} ${shape.y})${rotate}">${xmlEscape(shape.text)}</text>`
  );
}

function sceneToSvg(width, height, shapes) {
  const notes = shapes
    .filter((shape) => shape.kind === 'text')
    .map((shape) => xmlEscape(shape.text))
    .join(' ');
  const body = shapes
    .map((shape) => {
      if (shape.kind === 'rect') {
        const radius = shape.radius ? ` rx="${shape.radius}" ry="${shape.radius}"` : '';
        return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${shape.fill}"${radius}/>`;
      }
      if (shape.kind === 'line') {
        return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" stroke="${shape.stroke}" stroke-width="1"/>`;
      }
      return svgText(shape);
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<desc>${notes}</desc>` +
    `<defs><style type="text/css"><![CDATA[${fontCss()}]]></style></defs>` +
    `<rect width="100%" height="100%" fill="#ffffff"/>${body}</svg>`
  );
}

function Canvas(width, height) {
  const rgb = Buffer.alloc(Math.max(1, width) * Math.max(1, height) * 3, 255);
  return {
    width: Math.max(1, width),
    height: Math.max(1, height),
    rgb,
    rect(x, y, w, h, color) {
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(this.width, Math.ceil(x + w));
      const y1 = Math.min(this.height, Math.ceil(y + h));
      for (let yy = y0; yy < y1; yy += 1) {
        for (let xx = x0; xx < x1; xx += 1) {
          const i = (yy * this.width + xx) * 3;
          rgb[i] = color[0];
          rgb[i + 1] = color[1];
          rgb[i + 2] = color[2];
        }
      }
    },
    pixel(x, y, color) {
      if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
      const i = (y * this.width + x) * 3;
      rgb[i] = color[0];
      rgb[i + 1] = color[1];
      rgb[i + 2] = color[2];
    },
  };
}

function fillRoundTop(canvas, x, y, w, h, radius, color) {
  const r = Math.max(0, Math.min(radius || 0, w / 2, h / 2));
  if (!r) {
    canvas.rect(x, y, w, h, color);
    return;
  }
  const y0 = Math.floor(y);
  const y1 = Math.ceil(y + h);
  for (let yy = y0; yy < y1; yy += 1) {
    const fromTop = yy + 0.5 - y;
    let inset = 0;
    if (fromTop < r) {
      const dy = r - fromTop;
      inset = r - Math.sqrt(Math.max(0, r * r - dy * dy));
    }
    canvas.rect(x + inset, yy, Math.max(0, w - inset * 2), 1, color);
  }
}

function paintText(canvas, shape, color) {
  const size = shape.size || 12;
  const weight = shape.weight || 'regular';
  const width = Math.ceil(textWidth(shape.text, size, weight)) + 4;
  const height = Math.ceil(size * 1.5) + 4;
  const local = Canvas(Math.max(2, width), Math.max(2, height));
  const baseline = size;
  drawFontLine(local, shape.text, 2, baseline, size, [0, 0, 0], weight);
  const anchor = shape.anchor || 'start';
  let ox = shape.x;
  if (anchor === 'middle') ox = shape.x - width / 2;
  else if (anchor === 'end') ox = shape.x - width;
  const oy = shape.y - baseline;
  const rad = ((shape.rotate || 0) * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  for (let y = 0; y < local.height; y += 1) {
    for (let x = 0; x < local.width; x += 1) {
      const i = (y * local.width + x) * 3;
      const alpha = 1 - (local.rgb[i] + local.rgb[i + 1] + local.rgb[i + 2]) / (255 * 3);
      if (alpha < 0.04) continue;
      const px = ox + x;
      const py = oy + y;
      const xx = shape.rotate ? shape.x + (px - shape.x) * cos - (py - shape.y) * sin : px;
      const yy = shape.rotate ? shape.y + (px - shape.x) * sin + (py - shape.y) * cos : py;
      blendPixel(canvas, Math.round(xx), Math.round(yy), color, alpha);
    }
  }
}

function blitCanvas(dest, source, dx, dy) {
  const x0 = Math.round(dx);
  const y0 = Math.round(dy);
  for (let y = 0; y < source.height; y += 1) {
    const yy = y0 + y;
    if (yy < 0 || yy >= dest.height) continue;
    for (let x = 0; x < source.width; x += 1) {
      const xx = x0 + x;
      if (xx < 0 || xx >= dest.width) continue;
      const i = (y * source.width + x) * 3;
      if (source.rgb[i] > 250 && source.rgb[i + 1] > 250 && source.rgb[i + 2] > 250) continue;
      dest.pixel(xx, yy, [source.rgb[i], source.rgb[i + 1], source.rgb[i + 2]]);
    }
  }
}

function scaleShape(shape, scale) {
  if (scale === 1) return shape;
  const next = { ...shape };
  for (const key of ['x', 'y', 'w', 'h', 'x1', 'y1', 'x2', 'y2', 'size', 'radius']) {
    if (typeof next[key] === 'number') next[key] *= scale;
  }
  return next;
}

function paintScene(width, height, shapes, scale = PNG_SCALE) {
  const canvas = Canvas(Math.round(width * scale), Math.round(height * scale));
  const stroke = Math.max(1, Math.round(scale));
  for (const shape of shapes.map((item) => scaleShape(item, scale))) {
    if (shape.kind === 'rect') {
      const color = parseHex(shape.fill);
      if (shape.radius) fillRoundTop(canvas, shape.x, shape.y, shape.w, shape.h, shape.radius, color);
      else canvas.rect(shape.x, shape.y, shape.w, shape.h, color);
    } else if (shape.kind === 'line') {
      const color = parseHex(shape.stroke);
      const x1 = Math.round(shape.x1);
      const y1 = Math.round(shape.y1);
      const x2 = Math.round(shape.x2);
      const y2 = Math.round(shape.y2);
      if (y1 === y2) canvas.rect(Math.min(x1, x2), y1, Math.abs(x2 - x1) || stroke, stroke, color);
      else canvas.rect(x1, Math.min(y1, y2), stroke, Math.abs(y2 - y1) || stroke, color);
    } else if (shape.kind === 'text') {
      paintText(canvas, shape, parseHex(shape.fill || '#0f172a'));
    }
  }
  return encodePng(canvas.width, canvas.height, canvas.rgb);
}

function parseHex(value) {
  const hex = String(value || '#0f172a').replace('#', '');
  return [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
}

function hex(color) {
  return `#${color.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function textInk(text, size) {
  const width = Math.ceil(textWidth(text, size || 16)) + 4;
  const height = Math.ceil((size || 16) * 1.4) + 4;
  const canvas = Canvas(width, height);
  drawFontLine(canvas, text, 1, size || 16, size || 16, INK, 'regular');
  let count = 0;
  for (let i = 0; i < canvas.rgb.length; i += 3) {
    if (canvas.rgb[i] < 250) count += 1;
  }
  return count;
}

function axisTicks(min, max) {
  const span = max - min;
  const rough = span / 10;
  const magnitude = 10 ** Math.floor(Math.log10(rough || 1));
  const error = rough / magnitude;
  const step = error >= 7.5 ? 10 * magnitude : error >= 3.5 ? 5 * magnitude : error >= 1.5 ? 2 * magnitude : magnitude;
  const ticks = [];
  const start = Math.ceil((min - step * 0.001) / step) * step;
  for (let value = start; value <= max + step * 0.001; value += step) {
    ticks.push(Number(value.toFixed(6)));
  }
  if (!ticks.length || ticks[0] > min) ticks.unshift(min);
  if (ticks[ticks.length - 1] < max) ticks.push(max);
  return ticks;
}

function barChart(model) {
  const categories = model.categories || [];
  const values = model.values || [];
  const count = Math.max(categories.length, 1);
  const yMin = Number.isFinite(model.yMin) ? model.yMin : 0;
  let yMax = Number.isFinite(model.yMax) ? model.yMax : 100;
  if (!(yMax > yMin)) yMax = yMin + 1;
  const height = Math.min(MAX_LAYOUT_HEIGHT, Math.max(360, Math.min(720, 120 + count * 28)));
  const width = Math.min(MAX_LAYOUT_WIDTH, Math.max(640, 96 + count * (count > 20 ? 26 : 40)));
  const left = 96;
  const right = 20;
  const top = 46;
  const bottom = Math.min(160, Math.max(96, height * 0.38));
  const plotW = width - left - right;
  const plotH = Math.max(80, height - top - bottom);
  const legend = model.legend || 'Availability';
  const shapes = [
    { kind: 'rect', x: left, y: 16, w: 14, h: 10, fill: hex(BLUE), radius: 2 },
    { kind: 'text', x: left + 20, y: 26, text: legend, fill: hex(INK), size: 12 },
    {
      kind: 'text',
      x: 48,
      y: top + plotH / 2,
      text: model.yTitle || 'Availability (%)',
      fill: hex(INK),
      size: 12,
      rotate: -90,
      anchor: 'middle',
    },
  ];
  for (const value of axisTicks(yMin, yMax)) {
    const y = top + plotH - ((value - yMin) / (yMax - yMin)) * plotH;
    shapes.push({ kind: 'line', x1: left, y1: y, x2: left + plotW, y2: y, stroke: hex(GRID) });
    shapes.push({
      kind: 'text',
      x: left - 10,
      y: y + 4,
      text: Number(value).toFixed(0),
      fill: hex(AXIS),
      size: 12,
      anchor: 'end',
    });
  }
  shapes.push({ kind: 'line', x1: left, y1: top, x2: left, y2: top + plotH, stroke: hex(AXIS) });
  shapes.push({ kind: 'line', x1: left, y1: top + plotH, x2: left + plotW, y2: top + plotH, stroke: hex(AXIS) });
  const slot = plotW / count;
  const barW = Math.max(4, Math.min(28, slot * (count > 20 ? 0.8 : 0.55)));
  categories.forEach((name, index) => {
    const value = values[index];
    const cx = left + slot * index + slot / 2;
    if (value != null && Number.isFinite(value)) {
      const clamped = Math.max(yMin, Math.min(yMax, value));
      const barH = ((clamped - yMin) / (yMax - yMin)) * plotH;
      const drawn = Math.max(barH, value > yMin ? 1 : 0);
      shapes.push({
        kind: 'rect',
        x: cx - barW / 2,
        y: top + plotH - drawn,
        w: barW,
        h: drawn,
        fill: hex(BLUE),
        radius: 3,
      });
      if (model.showLabels !== false && drawn > 0) {
        const label = Number(value).toFixed(2);
        const labelSize = 11;
        const pillLong = textWidth(label, labelSize, 'bold') + 8;
        const pillShort = labelSize + 6;
        const inset = Math.max(pillLong / 2 + 2, Math.round(drawn * 0.12));
        let labelCenter = top + plotH - drawn + inset;
        if (labelCenter + pillLong / 2 > top + plotH - 2) {
          labelCenter = top + plotH - drawn - pillLong / 2 - 3;
        }
        shapes.push({
          kind: 'rect',
          x: cx - pillShort / 2,
          y: labelCenter - pillLong / 2,
          w: pillShort,
          h: pillLong,
          fill: '#ffffff',
          radius: 3,
        });
        shapes.push({
          kind: 'text',
          x: cx,
          y: labelCenter,
          text: label,
          fill: hex(INK),
          size: labelSize,
          weight: 'bold',
          anchor: 'middle',
          rotate: -90,
        });
      }
    }
    shapes.push({
      kind: 'text',
      x: cx,
      y: top + plotH + 10,
      text: String(name),
      fill: hex(INK),
      size: 11,
      rotate: -90,
      anchor: 'end',
    });
  });
  return { svg: sceneToSvg(width, height, shapes), png: paintScene(width, height, shapes) };
}

function nextUtcMonth(ms) {
  const date = new Date(ms);
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 1);
}

function timeTicks(startMs, endMs) {
  const span = Math.max(1, endMs - startMs);
  const day = 86400000;
  if (span > 62 * day) {
    const ticks = [startMs];
    let cursor = nextUtcMonth(startMs);
    while (cursor < endMs) {
      ticks.push(cursor);
      cursor = nextUtcMonth(cursor);
    }
    if (endMs - ticks[ticks.length - 1] > day) ticks.push(endMs);
    return ticks;
  }
  const steps = [3600000, 3 * 3600000, 6 * 3600000, 12 * 3600000, day, 2 * day, 7 * day, 14 * day, 30 * day];
  const raw = span / 4;
  let step = steps[steps.length - 1];
  for (const candidate of steps) {
    if (candidate >= raw * 0.75) {
      step = candidate;
      break;
    }
  }
  const ticks = [startMs];
  let cursor = Math.ceil((startMs + 1) / step) * step;
  while (cursor < endMs) {
    if (cursor - ticks[ticks.length - 1] >= step * 0.5) ticks.push(cursor);
    cursor += step;
  }
  if (endMs - ticks[ticks.length - 1] >= step * 0.45) ticks.push(endMs);
  return ticks;
}

function formatTick(ms, span) {
  const date = new Date(ms);
  const pad = (value) => String(value).padStart(2, '0');
  const month = pad(date.getUTCMonth() + 1);
  const day = pad(date.getUTCDate());
  if (span <= 2 * 86400000) return `${month}-${day} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  return `${date.getUTCFullYear()}-${month}-${day}`;
}

function timelineChart(model) {
  const lanes = model.lanes || [];
  const startMs = model.startMs;
  const endMs = model.endMs;
  const span = Math.max(1, endMs - startMs);
  const labels = model.labels || {};
  const width = Math.min(760, MAX_LAYOUT_WIDTH);
  const left = 148;
  const top = 28;
  const bottom = 46;
  const room = MAX_LAYOUT_HEIGHT - top - bottom;
  const rowH = lanes.length > 80 ? Math.max(4, Math.min(12, Math.floor(room / Math.max(lanes.length, 1)))) : 22;
  const capacity = Math.max(1, Math.floor(room / rowH));
  const drawn = lanes.slice(0, capacity);
  const axisY = top + drawn.length * rowH;
  const height = Math.min(MAX_LAYOUT_HEIGHT, Math.max(110, axisY + bottom));
  const plotW = width - left - 16;
  const colors = { complete: hex(COMPLETE), partial: hex(PARTIAL), gap: hex(GAP) };
  const shapes = [
    { kind: 'text', x: 8, y: 16, text: labels.complete || 'Complete', fill: colors.complete, size: 12 },
    { kind: 'text', x: 78, y: 16, text: labels.partial || 'Partial', fill: colors.partial, size: 12 },
    { kind: 'text', x: 140, y: 16, text: labels.gap || 'Gap', fill: colors.gap, size: 12 },
    { kind: 'line', x1: left, y1: axisY, x2: left + plotW, y2: axisY, stroke: hex(AXIS) },
  ];
  for (const tick of timeTicks(startMs, endMs)) {
    const x = left + ((tick - startMs) / span) * plotW;
    const text = formatTick(tick, span);
    let anchor = 'middle';
    if (x < left + 40) anchor = 'start';
    else if (x > left + plotW - 40) anchor = 'end';
    shapes.push({ kind: 'line', x1: x, y1: axisY, x2: x, y2: axisY + 5, stroke: hex(AXIS) });
    shapes.push({
      kind: 'text',
      x,
      y: axisY + 18,
      text,
      fill: hex(AXIS),
      size: 11,
      anchor,
    });
  }
  drawn.forEach((lane, index) => {
    const y = top + index * rowH;
    shapes.push({ kind: 'text', x: 6, y: y + 14, text: lane.label, fill: hex(INK), size: 11 });
    shapes.push({ kind: 'rect', x: left, y: y + 4, w: plotW, h: Math.max(6, rowH - 8), fill: '#f8fafc' });
    for (const segment of lane.segments || []) {
      const x = left + ((segment.startMs - startMs) / span) * plotW;
      const w = Math.max(1, ((segment.endMs - segment.startMs) / span) * plotW);
      shapes.push({
        kind: 'rect',
        x,
        y: y + 4,
        w,
        h: Math.max(6, rowH - 8),
        fill: colors[segment.kind] || colors.gap,
      });
    }
  });
  return { svg: sceneToSvg(width, height, shapes), png: paintScene(width, height, shapes) };
}

module.exports = {
  barChart,
  timelineChart,
  encodePng,
  textInk,
  textWidth,
  PNG_SCALE,
  MAX_PNG_WIDTH,
  MAX_PNG_HEIGHT,
};
