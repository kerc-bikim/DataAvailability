/**
 * 데모 모드(?demo=1)와 계산 테스트가 같이 쓰는 샘플 행.
 */
(function (global) {
  const DEMO_START = '2026-10-27T00:00:00Z';
  const DEMO_END = '2026-10-28T00:00:00Z';
  const DEMO_START_INPUT = '2026-10-27T00:00';
  const DEMO_END_INPUT = '2026-10-28T00:00';

  const HDBG_FULL = {
    station: 'HDBG',
    value_min: 100,
    value_max: 100,
    gap_count: 0,
    longest_gap_s: 0,
    timespans: [
      {
        start: DEMO_START,
        end: DEMO_END,
        quality: 'C',
        hours: 24,
        value: 100,
      },
    ],
    gaps: [],
  };

  const HDBG_MISSING_HOUR = {
    station: 'HDBG',
    value_min: 100,
    value_max: 100,
    gap_count: 1,
    longest_gap_s: 3600,
    timespans: [
      {
        start: '2026-10-27T00:00:00Z',
        end: '2026-10-27T02:00:00Z',
        quality: 'C',
        hours: 2,
        value: 100,
      },
      {
        start: '2026-10-27T03:00:00Z',
        end: DEMO_END,
        quality: 'C',
        hours: 21,
        value: 100,
      },
    ],
    gaps: [
      {
        start: '2026-10-27T02:00:00Z',
        end: '2026-10-27T03:00:00Z',
        hours: 1,
      },
    ],
  };

  const HDBG_VALUE_50 = {
    station: 'HDBG',
    value_min: 50,
    value_max: 100,
    gap_count: 0,
    longest_gap_s: 0,
    timespans: [
      {
        start: '2026-10-27T00:00:00Z',
        end: '2026-10-27T05:00:00Z',
        quality: 'C',
        hours: 5,
        value: 100,
      },
      {
        start: '2026-10-27T05:00:00Z',
        end: '2026-10-27T06:00:00Z',
        quality: 'P',
        hours: 1,
        value: 50,
      },
      {
        start: '2026-10-27T06:00:00Z',
        end: DEMO_END,
        quality: 'C',
        hours: 18,
        value: 100,
      },
    ],
    gaps: [],
  };

  const DEMO_QUERY_ROWS = [
    HDBG_FULL,
    { ...HDBG_MISSING_HOUR, station: 'SUWN' },
    { ...HDBG_VALUE_50, station: 'PART' },
  ];

  const api = {
    DEMO_START,
    DEMO_END,
    DEMO_START_INPUT,
    DEMO_END_INPUT,
    HDBG_FULL,
    HDBG_MISSING_HOUR,
    HDBG_VALUE_50,
    DEMO_QUERY_ROWS,
  };
  global.GnssFixtures = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
