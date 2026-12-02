/**
 * 가용성 rangeBar 시리즈.
 * 저장값이 있는 구간은 가용, 저장값 0과 빈 구간은 Gap입니다.
 * 조회한 달 1일부터 말일까지 비어 있는 시간은 Gap입니다.
 */
(function (global) {
  const SERIES_AVAILABLE = '가용 구간';
  const SERIES_GAP = 'Gap (비가용)';

  function clip(start, end, winStart, winEnd) {
    const left = Math.max(start, winStart);
    const right = Math.min(end, winEnd);
    if (!(right > left)) return null;
    return [left, right];
  }

  function merge(intervals) {
    const sorted = [...intervals].sort((left, right) => left[0] - right[0] || left[1] - right[1]);
    const merged = [];
    for (const interval of sorted) {
      const last = merged[merged.length - 1];
      if (!last || interval[0] > last[1]) merged.push([interval[0], interval[1]]);
      else last[1] = Math.max(last[1], interval[1]);
    }
    return merged;
  }

  function uncovered(covered, winStart, winEnd) {
    const gaps = [];
    let cursor = winStart;
    for (const [start, end] of merge(covered)) {
      if (start > cursor) gaps.push([cursor, start]);
      cursor = Math.max(cursor, end);
    }
    if (cursor < winEnd) gaps.push([cursor, winEnd]);
    return gaps;
  }

  function buildRangeSeries(rows, startMs, endMs) {
    const available = [];
    const gap = [];
    if (!(endMs > startMs)) {
      return [
        { name: SERIES_AVAILABLE, data: available },
        { name: SERIES_GAP, data: gap },
      ];
    }

    for (const row of rows) {
      const covered = [];
      for (const span of row.timespans) {
        if (span.value === 0) continue;
        const clipped = clip(Date.parse(span.start), Date.parse(span.end), startMs, endMs);
        if (!clipped) continue;
        covered.push(clipped);
        available.push({ x: row.station, y: clipped, value: span.value });
      }
      for (const [start, end] of uncovered(covered, startMs, endMs)) {
        gap.push({ x: row.station, y: [start, end], value: null });
      }
    }

    return [
      { name: SERIES_AVAILABLE, data: available },
      { name: SERIES_GAP, data: gap },
    ];
  }

  const api = { SERIES_AVAILABLE, SERIES_GAP, buildRangeSeries };
  global.GnssRange = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
