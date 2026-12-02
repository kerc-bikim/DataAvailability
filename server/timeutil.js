/** UTC parsing and formatting for hourly availability windows. */

function parseTime(value) {
  let text = String(value == null ? '' : value).trim();
  if (!text) throw new Error('start and end are required');
  if (text.endsWith('Z')) text = `${text.slice(0, -1)}+00:00`;
  if (!/(?:[zZ]|[+-]\d{2}:?\d{2})$/.test(text)) text = `${text}+00:00`;
  const ms = Date.parse(text);
  if (Number.isNaN(ms)) throw new Error(`invalid time: ${value}`);
  return new Date(ms);
}

function parseWindow(start, end) {
  const startDt = parseTime(start);
  const endDt = parseTime(end);
  if (endDt.getTime() <= startDt.getTime()) throw new Error('end must be after start');
  return [startDt, endDt];
}

function formatTime(value) {
  const moment = typeof value === 'number' ? new Date(value * 1000) : value;
  return moment.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function asUnix(value) {
  if (typeof value === 'boolean') throw new Error('invalid timestamp');
  if (value instanceof Date) return Math.trunc(value.getTime() / 1000);
  if (typeof value === 'number') return Math.trunc(value);
  if (typeof value === 'string') {
    const text = value.trim();
    if (/^-?\d+$/.test(text)) return Number.parseInt(text, 10);
    return Math.trunc(parseTime(text).getTime() / 1000);
  }
  throw new Error('invalid timestamp');
}

module.exports = { parseTime, parseWindow, formatTime, asUnix };
