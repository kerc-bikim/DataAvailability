/** Group stored hourly values into bars and gaps. */

const { stationPattern } = require('./stations');
const { asUnix, formatTime } = require('./timeutil');

const ORDER_STATION = 'station';
const ORDER_VALUE = 'value';
const ORDER_GAPS = 'gaps';

function qualityOf(value, threshold) {
  return value >= threshold ? 'C' : 'P';
}

function normalizeOrderby(orderby) {
  const key = String(orderby || ORDER_STATION).trim().toLowerCase();
  const aliases = {
    station: ORDER_STATION,
    sta: ORDER_STATION,
    code: ORDER_STATION,
    value: ORDER_VALUE,
    rate: ORDER_VALUE,
    reception: ORDER_VALUE,
    gaps: ORDER_GAPS,
    gap: ORDER_GAPS,
    gap_count: ORDER_GAPS,
  };
  if (!Object.prototype.hasOwnProperty.call(aliases, key)) {
    throw new Error('orderby must be station, value, or gaps');
  }
  return aliases[key];
}

function buildRows(stations, points, options) {
  const pattern = stationPattern(options.sta);
  const names = new Set(stations);
  for (const name of Object.keys(points)) names.add(name);
  const chosen = [];
  for (const name of names) {
    if (pattern && !pattern.test(name)) continue;
    if (pattern && name.length && !fullMatch(pattern, name)) continue;
    chosen.push(name);
  }
  const rows = chosen.map((name) =>
    stationRow(name, points[name] || [], options)
  );
  return sortRows(rows, options.orderby);
}

function fullMatch(pattern, name) {
  const flags = pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}`;
  const re = new RegExp(pattern.source, flags);
  const match = re.exec(name);
  return Boolean(match && match[0] === name);
}

function availabilityResponse(rows, meta) {
  return {
    start: meta.start,
    end: meta.end,
    threshold: meta.threshold,
    slot_seconds: meta.slotSeconds,
    orderby: meta.orderby,
    stations: rows,
  };
}

function summarize(rows, meta) {
  return {
    start: meta.start,
    end: meta.end,
    threshold: meta.threshold,
    station_count: rows.length,
    stations_with_data: rows.filter((row) => row.value_min != null).length,
    stations_below_threshold: rows.filter((row) => row.value_min != null && row.value_min < meta.threshold).length,
    gap_count: rows.reduce((sum, row) => sum + row.gap_count, 0),
  };
}

function emptyRow(station) {
  return {
    station,
    value_min: null,
    value_max: null,
    gap_count: 0,
    longest_gap_s: 0,
    timespans: [],
    gaps: [],
  };
}

function stationRow(station, points, options) {
  const slots = indexSlots(points, options.slotSeconds, options.windowStart, options.windowEnd);
  const keys = Object.keys(slots);
  if (!keys.length) return emptyRow(station);
  const walked = walk(slots, options.threshold, options.slotSeconds);
  const gaps = receptionGaps(walked.spans, walked.missing, options.slotSeconds);
  const values = keys.map((key) => slots[key]);
  const valueMin = Math.min(...values);
  const valueMax = Math.max(...values);
  const timespans = options.extent ? [extentSpan(slots, options.threshold, options.slotSeconds)] : walked.spans;
  const longest = gaps.reduce((max, gap) => Math.max(max, gap.hours * options.slotSeconds), 0);
  return {
    station,
    value_min: valueMin,
    value_max: valueMax,
    gap_count: gaps.length,
    longest_gap_s: longest,
    timespans,
    gaps,
  };
}

function indexSlots(points, slotSeconds, windowStart, windowEnd) {
  const chosen = new Map();
  for (const [timestamp, value] of points) {
    if (timestamp < windowStart || timestamp >= windowEnd) continue;
    const slot = timestamp - (timestamp % slotSeconds);
    const previous = chosen.get(slot);
    if (!previous || timestamp >= previous[0]) chosen.set(slot, [timestamp, value]);
  }
  const slots = {};
  for (const [slot, pair] of chosen) slots[slot] = pair[1];
  return slots;
}

function walk(slots, threshold, slotSeconds) {
  const keys = Object.keys(slots).map(Number);
  const first = Math.min(...keys);
  const last = Math.max(...keys);
  const spans = [];
  const missing = [];
  let spanStart = null;
  let spanValue = null;
  let spanHours = 0;
  let gapStart = null;
  let gapHours = 0;

  function finishSpan() {
    if (spanStart == null || spanValue == null) return;
    spans.push({
      start: formatTime(spanStart),
      end: formatTime(spanStart + spanHours * slotSeconds),
      quality: qualityOf(spanValue, threshold),
      hours: spanHours,
      value: spanValue,
    });
    spanStart = null;
    spanValue = null;
    spanHours = 0;
  }

  function finishGap() {
    if (gapStart == null) return;
    missing.push({
      start: formatTime(gapStart),
      end: formatTime(gapStart + gapHours * slotSeconds),
      hours: gapHours,
    });
    gapStart = null;
    gapHours = 0;
  }

  for (let moment = first; moment <= last; moment += slotSeconds) {
    if (Object.prototype.hasOwnProperty.call(slots, moment)) {
      finishGap();
      const value = slots[moment];
      if (spanStart != null && value === spanValue) spanHours += 1;
      else {
        finishSpan();
        spanStart = moment;
        spanValue = value;
        spanHours = 1;
      }
    } else {
      finishSpan();
      if (gapStart == null) {
        gapStart = moment;
        gapHours = 1;
      } else gapHours += 1;
    }
  }
  finishSpan();
  finishGap();
  return { spans, missing };
}

function receptionGaps(timespans, missing, slotSeconds) {
  const intervals = [];
  for (const gap of missing) intervals.push([asUnix(gap.start), asUnix(gap.end)]);
  for (const span of timespans) {
    if (span.value === 0) intervals.push([asUnix(span.start), asUnix(span.end)]);
  }
  intervals.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [];
  for (const [start, end] of intervals) {
    if (end <= start) continue;
    if (merged.length && start <= merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = Math.max(merged[merged.length - 1][1], end);
    } else merged.push([start, end]);
  }
  const gaps = [];
  for (const [start, end] of merged) {
    const hours = Math.trunc((end - start) / slotSeconds);
    if (hours <= 0) continue;
    gaps.push({ start: formatTime(start), end: formatTime(end), hours });
  }
  return gaps;
}

function extentSpan(slots, threshold, slotSeconds) {
  const keys = Object.keys(slots).map(Number);
  const first = Math.min(...keys);
  const last = Math.max(...keys);
  const values = keys.map((key) => slots[key]);
  const valueMin = Math.min(...values);
  const valueMax = Math.max(...values);
  const hours = Math.trunc((last - first) / slotSeconds) + 1;
  return {
    start: formatTime(first),
    end: formatTime(last + slotSeconds),
    quality: qualityOf(valueMin, threshold),
    hours,
    value: valueMin === valueMax ? valueMin : null,
  };
}

function compareStation(a, b) {
  if (a.station < b.station) return -1;
  if (a.station > b.station) return 1;
  return 0;
}

function sortRows(rows, orderby) {
  const copy = rows.slice();
  if (orderby === ORDER_VALUE) {
    copy.sort((a, b) => {
      const aMissing = a.value_min == null;
      const bMissing = b.value_min == null;
      if (aMissing !== bMissing) return aMissing ? 1 : -1;
      if (a.value_min !== b.value_min) return a.value_min - b.value_min;
      const aMax = a.value_max == null ? 0 : a.value_max;
      const bMax = b.value_max == null ? 0 : b.value_max;
      if (aMax !== bMax) return aMax - bMax;
      return compareStation(a, b);
    });
    return copy;
  }
  if (orderby === ORDER_GAPS) {
    copy.sort((a, b) => a.gap_count - b.gap_count || a.longest_gap_s - b.longest_gap_s || compareStation(a, b));
    return copy;
  }
  copy.sort(compareStation);
  return copy;
}

module.exports = {
  qualityOf,
  normalizeOrderby,
  buildRows,
  availabilityResponse,
  summarize,
};
