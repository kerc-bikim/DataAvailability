/**
 * 시간 유틸. 브라우저 전역 AvailTime, Node에서는 module.exports.
 * 날짜 구간·구간 병합·채널 표시는 지진 화면, DOY·분기는 GNSS 화면이 씁니다.
 * datetime-local 값은 UTC로 읽습니다.
 */
(function (global) {
  function parseIsoMs(value) {
    if (value == null || value === '') return NaN;
    const t = new Date(value).getTime();
    return Number.isFinite(t) ? t : NaN;
  }

  /** YYYY-MM-DD → 해당일 00:00:00Z (ms) */
  function startOfUtcDayMs(ymd) {
    if (!ymd || typeof ymd !== 'string') return NaN;
    return Date.parse(ymd + 'T00:00:00Z');
  }

  /**
   * 조회 기간 [startYmd, endYmd] (날짜 포함) → [startMs, endMs)
   * endMs 는 endYmd 다음날 00:00:00Z (배타적 종료)
   */
  function utcDayRangeMs(startYmd, endYmd) {
    const startMs = startOfUtcDayMs(startYmd);
    const endDayStart = startOfUtcDayMs(endYmd);
    if (!Number.isFinite(startMs) || !Number.isFinite(endDayStart)) {
      return { startMs: NaN, endMs: NaN };
    }
    const endMs = endDayStart + 24 * 60 * 60 * 1000;
    return { startMs, endMs };
  }

  /** API용 배타적 종료 시각 ISO (초 단위) */
  function utcExclusiveEndIso(endYmd) {
    const { endMs } = utcDayRangeMs(endYmd, endYmd);
    if (!Number.isFinite(endMs)) return '';
    return new Date(endMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  }

  /**
   * 이미 ms 단위인 [[start,end], ...] 정렬·병합 (겹침/인접)
   * end 는 배타적. Infinity 허용.
   */
  function mergeMsIntervals(intervals) {
    const pairs = [];
    for (const span of intervals || []) {
      if (!Array.isArray(span) || span.length < 2) continue;
      const a = Number(span[0]);
      const b = Number(span[1]);
      if (!Number.isFinite(a) || !(b > a)) continue;
      pairs.push([a, b]);
    }
    pairs.sort((x, y) => x[0] - y[0]);
    const merged = [];
    for (const [a, b] of pairs) {
      const last = merged[merged.length - 1];
      if (!last || a > last[1]) {
        merged.push([a, b]);
      } else {
        last[1] = Math.max(last[1], b);
      }
    }
    return merged;
  }

  /**
   * [[start,end], ...] 를 밀리초 구간으로 정규화·정렬·병합 (겹침/인접 병합)
   * @param {Array} timespans ISO 또는 Date 가능
   * @param {number} [clipStart]
   * @param {number} [clipEnd] 배타적
   */
  function mergeTimeSpans(timespans, clipStart, clipEnd) {
    const pairs = [];
    for (const span of timespans || []) {
      if (!Array.isArray(span) || span.length < 2) continue;
      let a = parseIsoMs(span[0]);
      let b = parseIsoMs(span[1]);
      if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) continue;
      if (clipStart != null && Number.isFinite(clipStart)) a = Math.max(a, clipStart);
      if (clipEnd != null && Number.isFinite(clipEnd)) b = Math.min(b, clipEnd);
      if (b > a) pairs.push([a, b]);
    }
    return mergeMsIntervals(pairs);
  }

  function totalMergedMs(timespans, clipStart, clipEnd) {
    return mergeTimeSpans(timespans, clipStart, clipEnd).reduce((sum, [a, b]) => sum + (b - a), 0);
  }

  /**
   * StationXML epoch 목록 → 조회 구간으로 clip된 운영 구간
   * epochs: [{startMs, endMs}] endMs null = 개구간(계속 운영)
   * 메타데이터 없으면 조회 기간 전체를 운영으로 본다.
   */
  function clipEpochsToRange(epochs, rangeStart, rangeEnd) {
    if (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart >= rangeEnd) {
      return [];
    }
    if (!epochs || epochs.length === 0) {
      return [[rangeStart, rangeEnd]];
    }
    const pairs = [];
    for (const ep of epochs) {
      if (!ep || typeof ep !== 'object') continue;
      let a = ep.startMs != null && Number.isFinite(ep.startMs) ? ep.startMs : rangeStart;
      let b = ep.endMs != null && Number.isFinite(ep.endMs) ? ep.endMs : rangeEnd;
      a = Math.max(a, rangeStart);
      b = Math.min(b, rangeEnd);
      if (b > a) pairs.push([a, b]);
    }
    return mergeMsIntervals(pairs);
  }

  /** range 안에서 covered 밖 구간 (비운영) */
  function gapsOutside(covered, rangeStart, rangeEnd) {
    if (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart >= rangeEnd) {
      return [];
    }
    const gaps = [];
    let prevEnd = rangeStart;
    for (const [s, e] of covered || []) {
      if (s > prevEnd) gaps.push([prevEnd, Math.min(s, rangeEnd)]);
      prevEnd = Math.max(prevEnd, e);
    }
    if (prevEnd < rangeEnd) gaps.push([prevEnd, rangeEnd]);
    return gaps;
  }

  /**
   * 가용 timespan을 운영 구간 교집합으로 clip 후 병합
   */
  function availableInsideEpochs(timespans, opIntervals) {
    if (!opIntervals || opIntervals.length === 0) return [];
    const clipped = [];
    for (const span of timespans || []) {
      if (!Array.isArray(span) || span.length < 2) continue;
      const a0 = parseIsoMs(span[0]);
      const b0 = parseIsoMs(span[1]);
      if (!Number.isFinite(a0) || !Number.isFinite(b0) || b0 <= a0) continue;
      for (const [oa, ob] of opIntervals) {
        const a = Math.max(a0, oa);
        const b = Math.min(b0, ob);
        if (b > a) clipped.push([a, b]);
      }
    }
    return mergeMsIntervals(clipped);
  }

  /** 운영 구간 합 − 가용 구간 = Gap */
  function gapsInsideEpochs(availableMerged, opIntervals) {
    const gaps = [];
    for (const [oa, ob] of opIntervals || []) {
      gaps.push(...gapsOutside(availableMerged.filter(([s, e]) => e > oa && s < ob).map(([s, e]) => [Math.max(s, oa), Math.min(e, ob)]), oa, ob));
    }
    return mergeMsIntervals(gaps);
  }

  function totalMs(intervals) {
    return (intervals || []).reduce((sum, [a, b]) => sum + Math.max(0, b - a), 0);
  }

  /**
   * 수신율(%) 소수점 3자리에서 반올림 → 2자리 값
   * 예: 98.125 → 98.13, 98.124 → 98.12
   */
  function roundRatePercent(rate) {
    if (rate == null || !Number.isFinite(rate)) return null;
    return Math.round((Number(rate) + Number.EPSILON) * 100) / 100;
  }

  /** 표시용 문자열 (항상 소수점 2자리) */
  function formatRatePercent(rate) {
    const rounded = roundRatePercent(rate);
    if (rounded == null) return '—';
    return rounded.toFixed(2);
  }

  /** FDSN 빈 location: '' 과 '--' 동일, '00' 등은 별도 코드 */
  function normalizeLocation(loc) {
    const raw = loc == null ? '' : String(loc).trim();
    if (raw === '' || raw === '--') return '';
    return raw;
  }

  function locationLabel(loc) {
    const n = normalizeLocation(loc);
    return n === '' ? '--' : n;
  }

  function nslcLabel(network, station, location, channel) {
    return [network, station, locationLabel(location), channel].filter(Boolean).join(' ');
  }

  const DAY_MS = 86400000;

  function dayOfYear(ms) {
    const date = new Date(ms);
    const start = Date.UTC(date.getUTCFullYear(), 0, 1);
    const current = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
    return Math.floor((current - start) / DAY_MS) + 1;
  }

  function doyLabel(startIso, endIso) {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return '';
    const last = Math.max(startMs, endMs - 1);
    const startDoy = dayOfYear(startMs);
    const endDoy = dayOfYear(last);
    const startYear = new Date(startMs).getUTCFullYear();
    const endYear = new Date(last).getUTCFullYear();
    if (startYear === endYear && startDoy === endDoy) return `DOY ${startDoy}`;
    if (startYear === endYear) return `DOY ${startDoy}–${endDoy}`;
    return `${startYear} DOY ${startDoy} – ${endYear} DOY ${endDoy}`;
  }

  function instantDoy(iso) {
    const ms = Date.parse(iso);
    if (Number.isNaN(ms)) return '';
    return `DOY ${dayOfYear(ms)}`;
  }

  function toUtcInput(ms) {
    const date = new Date(ms);
    const pad = (value) => String(value).padStart(2, '0');
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  }

  function fromUtcInput(value) {
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
    if (!match) return null;
    const iso = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:00Z`;
    if (Number.isNaN(Date.parse(iso))) return null;
    return iso;
  }

  function rangeEndingNow(hours, now = Date.now()) {
    return {
      start: toUtcInput(now - hours * 3600000),
      end: toUtcInput(now),
    };
  }

  function yearFromStart(start) {
    const match = /^(\d{4})-/.exec(start);
    if (!match) return 2026;
    const year = Number(match[1]);
    return Number.isInteger(year) ? year : 2026;
  }

  function quarterContaining(start) {
    const match = /^\d{4}-(\d{2})-/.exec(start);
    if (!match) return null;
    const month = Number(match[1]);
    if (month < 1 || month > 12) return null;
    return Math.floor((month - 1) / 3) + 1;
  }

  function currentQuarter(now = Date.now()) {
    const date = new Date(now);
    return {
      year: date.getUTCFullYear(),
      quarter: Math.floor(date.getUTCMonth() / 3) + 1,
    };
  }

  function yearOptions(now = Date.now()) {
    const year = new Date(now).getUTCFullYear();
    const years = [];
    for (let value = year - 7; value <= year + 2; value += 1) years.push(value);
    return years;
  }

  function quarterRange(year, quarter) {
    const startMonth = (quarter - 1) * 3;
    return {
      start: toUtcInput(Date.UTC(year, startMonth, 1)),
      end: toUtcInput(Date.UTC(year, startMonth + 3, 1)),
    };
  }

  function yearRange(year) {
    return {
      start: toUtcInput(Date.UTC(year, 0, 1)),
      end: toUtcInput(Date.UTC(year + 1, 0, 1)),
    };
  }

  function periodRange(year, period) {
    if (period === 'all') return yearRange(year);
    return quarterRange(year, period);
  }

  function rangeQuarter(start, end) {
    const quarter = quarterContaining(start);
    if (quarter == null) return null;
    const year = yearFromStart(start);
    const range = quarterRange(year, quarter);
    if (range.start !== start || range.end !== end) return null;
    return { year, quarter };
  }

  function rangePeriod(start, end) {
    const quarter = rangeQuarter(start, end);
    if (quarter) return { year: quarter.year, period: quarter.quarter };
    const year = yearFromStart(start);
    const range = yearRange(year);
    if (range.start === start && range.end === end) return { year, period: 'all' };
    return null;
  }

  function coverage(row) {
    if (!row || !Array.isArray(row.timespans) || row.timespans.length === 0) return { first: null, last: null };
    let first = row.timespans[0] ? row.timespans[0].start : null;
    let last = row.timespans[0] ? row.timespans[0].end : null;
    let firstMs = first == null ? Number.POSITIVE_INFINITY : Date.parse(first);
    let lastMs = last == null ? Number.NEGATIVE_INFINITY : Date.parse(last);
    for (const span of row.timespans) {
      const startMs = Date.parse(span.start);
      const endMs = Date.parse(span.end);
      if (startMs < firstMs) {
        firstMs = startMs;
        first = span.start;
      }
      if (endMs > lastMs) {
        lastMs = endMs;
        last = span.end;
      }
    }
    return { first, last };
  }

  global.AvailTime = {
    parseIsoMs,
    startOfUtcDayMs,
    utcDayRangeMs,
    utcExclusiveEndIso,
    mergeMsIntervals,
    mergeTimeSpans,
    totalMergedMs,
    clipEpochsToRange,
    gapsOutside,
    availableInsideEpochs,
    gapsInsideEpochs,
    totalMs,
    roundRatePercent,
    formatRatePercent,
    normalizeLocation,
    locationLabel,
    nslcLabel,
    dayOfYear,
    doyLabel,
    instantDoy,
    toUtcInput,
    fromUtcInput,
    rangeEndingNow,
    yearFromStart,
    quarterContaining,
    currentQuarter,
    yearOptions,
    quarterRange,
    yearRange,
    periodRange,
    rangeQuarter,
    rangePeriod,
    coverage,
  };
})(typeof window !== 'undefined' ? window : globalThis);

if (typeof module === 'object' && module.exports) {
  module.exports = (typeof window !== 'undefined' ? window : globalThis).AvailTime;
}
