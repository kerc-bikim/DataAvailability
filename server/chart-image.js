/**
 * 관측소 막대 차트와 가용성 타임라인.
 * SVG를 만들고, 같은 도형을 순수 JS로 PNG에 그린다.
 */
const zlib = require('zlib');

const MAX_PNG_WIDTH = 2048;
const MAX_PNG_HEIGHT = 2048;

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

function parseBits(rows) {
  return rows.map((row) => Number.parseInt(row, 2));
}

const FONT = {};
function defineGlyph(ch, rows) {
  FONT[ch] = parseBits(rows);
}

[
  ['0', ['01110', '10001', '10011', '10101', '11001', '10001', '01110']],
  ['1', ['00100', '01100', '00100', '00100', '00100', '00100', '01110']],
  ['2', ['01110', '10001', '00001', '00010', '00100', '01000', '11111']],
  ['3', ['11110', '00001', '00001', '01110', '00001', '00001', '11110']],
  ['4', ['00010', '00110', '01010', '10010', '11111', '00010', '00010']],
  ['5', ['11111', '10000', '11110', '00001', '00001', '10001', '01110']],
  ['6', ['00110', '01000', '10000', '11110', '10001', '10001', '01110']],
  ['7', ['11111', '00001', '00010', '00100', '01000', '01000', '01000']],
  ['8', ['01110', '10001', '10001', '01110', '10001', '10001', '01110']],
  ['9', ['01110', '10001', '10001', '01111', '00001', '00010', '01100']],
  ['A', ['01110', '10001', '10001', '11111', '10001', '10001', '10001']],
  ['B', ['11110', '10001', '10001', '11110', '10001', '10001', '11110']],
  ['C', ['01110', '10001', '10000', '10000', '10000', '10001', '01110']],
  ['D', ['11110', '10001', '10001', '10001', '10001', '10001', '11110']],
  ['E', ['11111', '10000', '10000', '11110', '10000', '10000', '11111']],
  ['F', ['11111', '10000', '10000', '11110', '10000', '10000', '10000']],
  ['G', ['01110', '10001', '10000', '10111', '10001', '10001', '01110']],
  ['H', ['10001', '10001', '10001', '11111', '10001', '10001', '10001']],
  ['I', ['01110', '00100', '00100', '00100', '00100', '00100', '01110']],
  ['J', ['00111', '00010', '00010', '00010', '00010', '10010', '01100']],
  ['K', ['10001', '10010', '10100', '11000', '10100', '10010', '10001']],
  ['L', ['10000', '10000', '10000', '10000', '10000', '10000', '11111']],
  ['M', ['10001', '11011', '10101', '10101', '10001', '10001', '10001']],
  ['N', ['10001', '11001', '10101', '10011', '10001', '10001', '10001']],
  ['O', ['01110', '10001', '10001', '10001', '10001', '10001', '01110']],
  ['P', ['11110', '10001', '10001', '11110', '10000', '10000', '10000']],
  ['Q', ['01110', '10001', '10001', '10001', '10101', '10010', '01101']],
  ['R', ['11110', '10001', '10001', '11110', '10100', '10010', '10001']],
  ['S', ['01111', '10000', '10000', '01110', '00001', '00001', '11110']],
  ['T', ['11111', '00100', '00100', '00100', '00100', '00100', '00100']],
  ['U', ['10001', '10001', '10001', '10001', '10001', '10001', '01110']],
  ['V', ['10001', '10001', '10001', '10001', '10001', '01010', '00100']],
  ['W', ['10001', '10001', '10001', '10101', '10101', '10101', '01010']],
  ['X', ['10001', '10001', '01010', '00100', '01010', '10001', '10001']],
  ['Y', ['10001', '10001', '01010', '00100', '00100', '00100', '00100']],
  ['Z', ['11111', '00001', '00010', '00100', '01000', '10000', '11111']],
  ['%', ['11001', '11010', '00100', '00100', '01011', '10011', '00000']],
  ['(', ['00010', '00100', '01000', '01000', '01000', '00100', '00010']],
  [')', ['01000', '00100', '00010', '00010', '00010', '00100', '01000']],
  ['.', ['00000', '00000', '00000', '00000', '00000', '01100', '01100']],
  ['-', ['00000', '00000', '00000', '11111', '00000', '00000', '00000']],
  ['_', ['00000', '00000', '00000', '00000', '00000', '00000', '11111']],
  ['/', ['00001', '00010', '00010', '00100', '01000', '01000', '10000']],
  [':', ['00000', '01100', '01100', '00000', '01100', '01100', '00000']],
  [' ', ['00000', '00000', '00000', '00000', '00000', '00000', '00000']],
].forEach(([ch, rows]) => defineGlyph(ch, rows));

const CHO = [
  ['00000000', '01111110', '00000010', '00000010', '00000010', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '00000010', '01111110', '00000010', '00000000', '00000000', '00000000'],
  ['00000000', '01000000', '01000000', '01000000', '01111110', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '01000000', '01000000', '01111110', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '01000000', '01111110', '01000000', '01111110', '00000000', '00000000'],
  ['00000000', '01111100', '01000000', '01111100', '00000100', '01111100', '00000000', '00000000'],
  ['00000000', '01111110', '01000010', '01000010', '01111110', '00000000', '00000000', '00000000'],
  ['00000000', '01101110', '01001010', '01101110', '01001010', '01101110', '00000000', '00000000'],
  ['00000000', '01101110', '01001010', '01111110', '01001010', '01101110', '00000000', '00000000'],
  ['00000000', '00011000', '00100100', '01000010', '00000000', '00000000', '00000000', '00000000'],
  ['00000000', '00011000', '00100100', '01011010', '00000000', '00000000', '00000000', '00000000'],
  ['00000000', '00111100', '01000010', '01000010', '00111100', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '00011000', '00100100', '01000010', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '00111100', '01100110', '01000010', '00000000', '00000000', '00000000'],
  ['00000000', '00011000', '01111110', '00100100', '01000010', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '00010010', '00010010', '00010010', '00000000', '00000000', '00000000'],
  ['00000000', '01111110', '01000000', '01111110', '01000000', '01111110', '00000000', '00000000'],
  ['00000000', '01111110', '01000010', '01000010', '01111110', '00010000', '00000000', '00000000'],
  ['00000000', '01000010', '00100100', '00011000', '00100100', '00000000', '00000000', '00000000'],
].map(parseBits);

const JUNG = [
  ['00010000', '00010000', '00010000', '00011100', '00010000', '00010000', '00010000', '00000000'],
  ['00010000', '00010100', '00010000', '00011100', '00010000', '00010000', '00010000', '00000000'],
  ['00010100', '00010000', '00010000', '00011100', '00010000', '00010000', '00010000', '00000000'],
  ['00010100', '00010100', '00010000', '00011100', '00010000', '00010000', '00010000', '00000000'],
  ['00100000', '00100000', '00100000', '11100000', '00100000', '00100000', '00100000', '00000000'],
  ['00100000', '00101000', '00100000', '11100000', '00100000', '00100000', '00100000', '00000000'],
  ['00101000', '00100000', '00100000', '11100000', '00100000', '00100000', '00100000', '00000000'],
  ['00101000', '00101000', '00100000', '11100000', '00100000', '00100000', '00100000', '00000000'],
  ['00000000', '00000000', '00000000', '01111100', '00010000', '00010000', '00010000', '00000000'],
  ['00010000', '00010000', '00010000', '01111100', '00011100', '00010000', '00010000', '00000000'],
  ['00010000', '00010100', '00010000', '01111100', '00011100', '00010000', '00010000', '00000000'],
  ['00010000', '00010000', '00010000', '01111100', '00010000', '00010000', '00010000', '00000000'],
  ['00000000', '00010000', '00010000', '01111100', '00010000', '00010000', '00010000', '00000000'],
  ['00010000', '00010000', '00010000', '01111100', '00000000', '00000000', '00000000', '00000000'],
  ['00100000', '00100000', '00100000', '11111100', '00111000', '00100000', '00100000', '00000000'],
  ['00100000', '00101000', '00100000', '11111100', '00111000', '00100000', '00100000', '00000000'],
  ['00010000', '00010000', '00010000', '01111100', '00010000', '00010000', '00010000', '00000000'],
  ['00010000', '00010000', '00010000', '01111100', '00010000', '00000000', '00000000', '00000000'],
  ['00000000', '00000000', '00000000', '01111100', '00000000', '00000000', '00000000', '00000000'],
  ['00100000', '00100000', '00100000', '11111100', '00010000', '00010000', '00010000', '00000000'],
  ['00010000', '00010000', '00010000', '00010000', '00010000', '00010000', '00010000', '00000000'],
].map(parseBits);

const JONG_AS_CHO = {
  1: 0,
  2: 1,
  4: 2,
  7: 3,
  8: 5,
  16: 6,
  17: 7,
  19: 9,
  20: 10,
  21: 11,
  22: 12,
  23: 14,
  24: 15,
  25: 16,
  26: 17,
  27: 18,
};

function isVerticalJung(index) {
  return index <= 7 || index === 20 || [9, 10, 11, 14, 15, 16, 19].includes(index);
}

function isHorizontalJung(index) {
  return [8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19].includes(index);
}

function blit(rows, glyph, x, y) {
  if (!glyph) return;
  for (let r = 0; r < 8; r += 1) {
    const yy = y + r;
    if (yy < 0 || yy > 15) continue;
    for (let c = 0; c < 8; c += 1) {
      if ((glyph[r] & (1 << (7 - c))) === 0) continue;
      const xx = x + c;
      if (xx < 0 || xx > 15) continue;
      rows[yy] |= 1 << (15 - xx);
    }
  }
}

function hangulRows(code) {
  const syllable = code - 0xac00;
  if (syllable < 0 || syllable > 11171) return null;
  const cho = Math.floor(syllable / 588);
  const jung = Math.floor((syllable % 588) / 28);
  const jong = syllable % 28;
  const rows = new Array(16).fill(0);
  const vertical = isVerticalJung(jung);
  const horizontal = isHorizontalJung(jung);
  const top = jong ? 0 : 2;
  if (horizontal && vertical) {
    blit(rows, CHO[cho], 0, top);
    blit(rows, JUNG[jung], 6, top + 2);
  } else if (vertical) {
    blit(rows, CHO[cho], 0, top);
    blit(rows, JUNG[jung], 8, top);
  } else {
    blit(rows, CHO[cho], 2, top);
    blit(rows, JUNG[jung], 2, top + 5);
  }
  if (jong) blit(rows, CHO[JONG_AS_CHO[jong] == null ? 0 : JONG_AS_CHO[jong]], 4, 8);
  return rows;
}

function xmlEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sceneToSvg(width, height, shapes) {
  const body = shapes
    .map((shape) => {
      if (shape.kind === 'rect') {
        return `<rect x="${shape.x}" y="${shape.y}" width="${shape.w}" height="${shape.h}" fill="${shape.fill}"/>`;
      }
      if (shape.kind === 'line') {
        return `<line x1="${shape.x1}" y1="${shape.y1}" x2="${shape.x2}" y2="${shape.y2}" stroke="${shape.stroke}" stroke-width="1"/>`;
      }
      return `<text x="${shape.x}" y="${shape.y}" fill="${shape.fill}" font-family="sans-serif" font-size="${shape.size || 12}" text-anchor="${shape.anchor || 'start'}">${xmlEscape(shape.text)}</text>`;
    })
    .join('');
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect width="100%" height="100%" fill="#ffffff"/>${body}</svg>`
  );
}

function Canvas(width, height) {
  const rgb = Buffer.alloc(width * height * 3, 255);
  return {
    width,
    height,
    rgb,
    rect(x, y, w, h, color) {
      const x0 = Math.max(0, Math.floor(x));
      const y0 = Math.max(0, Math.floor(y));
      const x1 = Math.min(width, Math.ceil(x + w));
      const y1 = Math.min(height, Math.ceil(y + h));
      for (let yy = y0; yy < y1; yy += 1) {
        for (let xx = x0; xx < x1; xx += 1) {
          const i = (yy * width + xx) * 3;
          rgb[i] = color[0];
          rgb[i + 1] = color[1];
          rgb[i + 2] = color[2];
        }
      }
    },
    pixel(x, y, color) {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const i = (y * width + x) * 3;
      rgb[i] = color[0];
      rgb[i + 1] = color[1];
      rgb[i + 2] = color[2];
    },
  };
}

function paintGlyph(canvas, rows, x, y, color, widthBits) {
  rows.forEach((bits, row) => {
    for (let col = 0; col < widthBits; col += 1) {
      const mask = 1 << (widthBits - 1 - col);
      if (bits & mask) canvas.pixel(x + col, y + row, color);
    }
  });
}

function drawText(canvas, text, x, y, color) {
  let cursor = Math.round(x);
  const top = Math.round(y);
  for (const ch of String(text)) {
    const code = ch.codePointAt(0);
    if (code >= 0xac00 && code <= 0xd7a3) {
      const rows = hangulRows(code);
      if (rows) paintGlyph(canvas, rows, cursor, top, color, 16);
      cursor += 16;
      continue;
    }
    const glyph = FONT[ch] || FONT[ch.toUpperCase()];
    if (glyph) paintGlyph(canvas, glyph, cursor, top + 4, color, 5);
    cursor += 6;
  }
  return cursor;
}

function paintScene(width, height, shapes) {
  const canvas = Canvas(width, height);
  for (const shape of shapes) {
    if (shape.kind === 'rect') {
      const hex = shape.fill.replace('#', '');
      const color = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
      canvas.rect(shape.x, shape.y, shape.w, shape.h, color);
    } else if (shape.kind === 'line') {
      const hex = shape.stroke.replace('#', '');
      const color = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
      const x1 = Math.round(shape.x1);
      const y1 = Math.round(shape.y1);
      const x2 = Math.round(shape.x2);
      const y2 = Math.round(shape.y2);
      if (y1 === y2) canvas.rect(Math.min(x1, x2), y1, Math.abs(x2 - x1) || 1, 1, color);
      else canvas.rect(x1, Math.min(y1, y2), 1, Math.abs(y2 - y1) || 1, color);
    } else if (shape.kind === 'text') {
      const hex = (shape.fill || '#0f172a').replace('#', '');
      const color = [0, 2, 4].map((offset) => Number.parseInt(hex.slice(offset, offset + 2), 16));
      const size = shape.size || 12;
      drawText(canvas, shape.text, shape.x, shape.y - size, color);
    }
  }
  return encodePng(width, height, canvas.rgb);
}

function hex(color) {
  return `#${color.map((part) => part.toString(16).padStart(2, '0')).join('')}`;
}

function barChart(model) {
  const categories = model.categories || [];
  const values = model.values || [];
  const yMin = Number.isFinite(model.yMin) ? model.yMin : 0;
  let yMax = Number.isFinite(model.yMax) ? model.yMax : 100;
  if (!(yMax > yMin)) yMax = yMin + 1;
  const width = Math.min(MAX_PNG_WIDTH, Math.max(420, 128 + categories.length * 36));
  const height = 340;
  const left = 58;
  const right = 16;
  const top = 36;
  const bottom = 78;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const shapes = [
    { kind: 'text', x: 8, y: 18, text: '수신율 (%)', fill: hex(INK), size: 12 },
    { kind: 'text', x: left, y: 18, text: model.legend || '수신율', fill: hex(BLUE), size: 12 },
  ];
  for (let tick = 0; tick <= 4; tick += 1) {
    const value = yMin + ((yMax - yMin) * tick) / 4;
    const y = top + plotH - ((value - yMin) / (yMax - yMin)) * plotH;
    shapes.push({ kind: 'line', x1: left, y1: y, x2: left + plotW, y2: y, stroke: hex(GRID) });
    shapes.push({ kind: 'text', x: 4, y: y + 4, text: String(Math.round(value)), fill: hex(AXIS), size: 11 });
  }
  shapes.push({ kind: 'line', x1: left, y1: top, x2: left, y2: top + plotH, stroke: hex(AXIS) });
  shapes.push({ kind: 'line', x1: left, y1: top + plotH, x2: left + plotW, y2: top + plotH, stroke: hex(AXIS) });
  const slot = categories.length ? plotW / categories.length : plotW;
  const barW = Math.max(4, Math.min(28, slot * 0.55));
  categories.forEach((name, index) => {
    const value = values[index];
    const cx = left + slot * index + slot / 2;
    if (value != null && Number.isFinite(value)) {
      const clamped = Math.max(yMin, Math.min(yMax, value));
      const barH = ((clamped - yMin) / (yMax - yMin)) * plotH;
      shapes.push({
        kind: 'rect',
        x: cx - barW / 2,
        y: top + plotH - barH,
        w: barW,
        h: Math.max(barH, value > yMin ? 1 : 0),
        fill: hex(BLUE),
      });
      if (model.showLabels !== false) {
        shapes.push({
          kind: 'text',
          x: cx - 12,
          y: top + plotH - barH - 4,
          text: Number(value).toFixed(2),
          fill: hex(INK),
          size: 11,
        });
      }
    }
    shapes.push({ kind: 'text', x: cx - 10, y: top + plotH + 16, text: String(name), fill: hex(INK), size: 11 });
  });
  return { svg: sceneToSvg(width, height, shapes), png: paintScene(width, height, shapes) };
}

function timelineChart(model) {
  const lanes = model.lanes || [];
  const startMs = model.startMs;
  const endMs = model.endMs;
  const span = Math.max(1, endMs - startMs);
  const width = Math.min(760, MAX_PNG_WIDTH);
  const left = 132;
  const top = 28;
  const room = MAX_PNG_HEIGHT - top - 28;
  const rowH = lanes.length > 80 ? Math.max(4, Math.min(12, Math.floor(room / Math.max(lanes.length, 1)))) : 22;
  const capacity = Math.max(1, Math.floor(room / rowH));
  const drawn = lanes.slice(0, capacity);
  const height = Math.min(MAX_PNG_HEIGHT, Math.max(80, top + drawn.length * rowH + 28));
  const plotW = width - left - 16;
  const colors = { complete: hex(COMPLETE), partial: hex(PARTIAL), gap: hex(GAP) };
  const shapes = [
    { kind: 'text', x: 8, y: 16, text: '완전', fill: colors.complete, size: 12 },
    { kind: 'text', x: 48, y: 16, text: '부분', fill: colors.partial, size: 12 },
    { kind: 'text', x: 88, y: 16, text: 'Gap', fill: colors.gap, size: 12 },
  ];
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

module.exports = { barChart, timelineChart, encodePng, MAX_PNG_WIDTH, MAX_PNG_HEIGHT };
