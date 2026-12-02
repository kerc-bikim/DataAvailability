const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');

const publicJs = path.join(__dirname, '..', 'public', 'js');
const time = require(path.join(publicJs, 'core', 'time'));
const format = require(path.join(publicJs, 'lib', 'format'));
const groups = require(path.join(publicJs, 'lib', 'groups'));
const rateTable = require(path.join(publicJs, 'lib', 'rate-table'));
const excel = require(path.join(publicJs, 'lib', 'excel'));
const rangeSeries = require(path.join(publicJs, 'lib', 'range-series'));
const fixtures = require(path.join(publicJs, 'lib', 'fixtures'));
const api = require(path.join(publicJs, 'lib', 'api'));

function closeTo(actual, expected, digits) {
  const delta = 10 ** -digits / 2;
  assert.ok(Math.abs(actual - expected) < delta, `${actual} is not close to ${expected}`);
}

test('UTC day of year and calendar quarters', () => {
  const start = Date.parse(fixtures.DEMO_START);
  assert.equal(start / 1000, 1793059200);
  assert.equal(time.dayOfYear(start), 300);
  assert.equal(time.dayOfYear(Date.parse('2026-10-27T23:00:00Z')), 300);
  assert.equal(time.dayOfYear(Date.parse(fixtures.DEMO_END)), 301);
  assert.equal(time.doyLabel(fixtures.DEMO_START, fixtures.DEMO_END), 'DOY 300');
  assert.deepEqual(time.rangeEndingNow(24 * 7, Date.parse('2026-11-16T07:39:00Z')), {
    start: '2026-11-09T07:39',
    end: '2026-11-16T07:39',
  });
  assert.deepEqual(time.quarterRange(2026, 1), { start: '2026-01-01T00:00', end: '2026-04-01T00:00' });
  assert.deepEqual(time.quarterRange(2026, 2), { start: '2026-04-01T00:00', end: '2026-07-01T00:00' });
  assert.deepEqual(time.quarterRange(2026, 3), { start: '2026-07-01T00:00', end: '2026-10-01T00:00' });
  assert.deepEqual(time.quarterRange(2026, 4), { start: '2026-10-01T00:00', end: '2027-01-01T00:00' });
  assert.equal(time.fromUtcInput(time.quarterRange(2026, 4).start), '2026-10-01T00:00:00Z');
  assert.equal(time.fromUtcInput(time.quarterRange(2026, 4).end), '2027-01-01T00:00:00Z');
  assert.deepEqual(time.rangeQuarter('2026-10-01T00:00', '2027-01-01T00:00'), { year: 2026, quarter: 4 });
  assert.equal(time.rangeQuarter('2026-10-27T00:00', '2026-10-28T00:00'), null);
  assert.deepEqual(time.currentQuarter(Date.parse('2026-11-19T07:34:00Z')), { year: 2026, quarter: 4 });
  assert.deepEqual(time.yearOptions(Date.parse('2026-11-19T07:34:00Z')), [
    2019, 2020, 2021, 2022, 2023, 2024, 2025, 2026, 2027, 2028,
  ]);
  assert.deepEqual(time.currentQuarter(Date.parse('2026-01-01T00:00:00Z')), { year: 2026, quarter: 1 });
  assert.deepEqual(time.periodRange(2026, 'all'), { start: '2026-01-01T00:00', end: '2027-01-01T00:00' });
  assert.deepEqual(time.rangePeriod('2026-01-01T00:00', '2027-01-01T00:00'), { year: 2026, period: 'all' });
  assert.deepEqual(time.rangePeriod('2026-10-01T00:00', '2027-01-01T00:00'), { year: 2026, period: 4 });
});

test('stored value labels', () => {
  assert.equal(format.formatStored(100, 100), '100%');
  assert.equal(format.formatStored(50, 100), '50% ~ 100%');
  assert.equal(format.formatStored(null, null), '—');
  assert.equal(format.formatDuration(3600, 1), '1시간');
  assert.equal(format.formatDuration(0, 0), '—');
  assert.equal(format.formatDateDoy(Date.parse('2026-10-27T00:00:00Z')), '2026-10-27 (DOY 300)');
  assert.equal(format.formatDateDoy(Date.parse('2026-10-27T02:00:00Z')), '2026-10-27 02:00 (DOY 300)');
  assert.equal(format.formatDateDoy(Date.parse('2026-10-27T00:00:00Z'), true), '2026-10-27 00:00 (DOY 300)');
});

test('stationsInGroups keeps the first-seen order', () => {
  const sample = [
    { id: 'a', name: '서해', stations: ['HDBG', 'SUWN'] },
    { id: 'b', name: '남해', stations: ['SUWN', 'PART'] },
  ];
  assert.deepEqual(groups.stationsInGroups(sample, ['b', 'a']), ['HDBG', 'SUWN', 'PART']);
  assert.deepEqual(groups.stationsInGroups(sample, []), []);
});

test('buildRateTable uses the whole month as the denominator', () => {
  const table = rateTable.buildRateTable(fixtures.DEMO_QUERY_ROWS, '2026-10-27T00:00:00Z', '2026-10-28T00:00:00Z');
  assert.deepEqual(table.columns.map((column) => column.label), ['10월', '구간']);
  assert.equal(table.periodTitle, '그룹 평균 수신율');
  const hdbg = table.stations.find((station) => station.station === 'HDBG');
  const suwn = table.stations.find((station) => station.station === 'SUWN');
  const part = table.stations.find((station) => station.station === 'PART');
  assert.equal(hdbg.cells[0], 100);
  closeTo(suwn.cells[0], (23 * 100) / 24, 5);
  closeTo(part.cells[0], (23 * 100 + 50) / 24, 5);
  closeTo(table.groupAverage, (100 + (23 * 100) / 24 + (23 * 100 + 50) / 24) / 3, 5);

  const quarter = rateTable.buildRateTable(fixtures.DEMO_QUERY_ROWS, '2026-10-01T00:00:00Z', '2027-01-01T00:00:00Z');
  assert.deepEqual(quarter.columns.map((column) => column.label), ['10월', '11월', '12월', 'Q4']);
  assert.equal(quarter.periodTitle, '그룹 평균 분기 수신율');
  const quarterHdbg = quarter.stations.find((station) => station.station === 'HDBG');
  closeTo(quarterHdbg.cells[0], 100 / 31, 5);
  assert.equal(quarterHdbg.cells[1], 0);
  assert.equal(quarterHdbg.cells[2], 0);
  closeTo(quarterHdbg.cells[3], 100 / 92, 5);

  const december = {
    station: 'BOGG',
    timespans: [
      { start: '2026-12-01T00:00:00Z', end: '2026-12-02T02:00:00Z', value: 100 },
      { start: '2026-12-02T02:00:00Z', end: '2026-12-03T00:00:00Z', value: 0 },
    ],
  };
  closeTo(
    rateTable.storedMean(december, Date.parse('2026-12-01T00:00:00Z'), Date.parse('2027-01-01T00:00:00Z')),
    (26 * 100) / (31 * 24),
    5,
  );
  const currentQuarter = rateTable.buildRateTable([december], '2026-10-01T00:00:00Z', '2027-01-01T00:00:00Z');
  assert.equal(currentQuarter.stations[0].cells[0], 0);
  assert.equal(currentQuarter.stations[0].cells[1], 0);
  closeTo(currentQuarter.stations[0].cells[2], (26 * 100) / (31 * 24), 5);
  closeTo(currentQuarter.stations[0].cells[3], (26 * 100) / (92 * 24), 5);

  const year = rateTable.buildRateTable(fixtures.DEMO_QUERY_ROWS, '2026-01-01T00:00:00Z', '2027-01-01T00:00:00Z');
  assert.deepEqual(year.columns.map((column) => column.label), [
    '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월', '전체',
  ]);
  assert.equal(year.periodTitle, '그룹 평균 연간 수신율');

  const missing = fixtures.DEMO_QUERY_ROWS.find((row) => row.station === 'SUWN');
  closeTo(
    rateTable.storedMean(missing, Date.parse('2026-10-27T00:00:00Z'), Date.parse('2026-10-28T00:00:00Z')),
    (23 * 100) / 24,
    5,
  );
});

test('workbooks keep the on-screen rates and gap rows', () => {
  const xml = excel.buildRateWorkbook({
    title: '그룹 평균 분기 수신율',
    columns: ['10월', 'Q4'],
    average: [99.31, null],
    stations: [{ station: 'HDBG', cells: [100, 97.916] }],
  });
  assert.match(xml, /<\?mso-application progid="Excel.Sheet"\?>/);
  assert.match(xml, /그룹 평균 분기 수신율/);
  assert.match(xml, />10월</);
  assert.match(xml, />Q4</);
  assert.match(xml, />평균</);
  assert.match(xml, />HDBG</);
  assert.match(xml, />99\.31</);
  assert.match(xml, />100\.00</);
  assert.match(xml, />97\.92</);
  assert.match(xml, /<Row><\/Row>/);

  const escaped = excel.buildRateWorkbook({
    title: 'A & B',
    columns: [],
    average: [],
    stations: [{ station: 'H<D>', cells: [] }],
  });
  assert.match(escaped, /A &amp; B/);
  assert.match(escaped, /H&lt;D&gt;/);

  const rows = excel.gapRows([
    { ...fixtures.HDBG_MISSING_HOUR, station: 'SUWN' },
    fixtures.HDBG_FULL,
    fixtures.HDBG_MISSING_HOUR,
  ]);
  assert.deepEqual(rows, [
    { station: 'HDBG', channel: '', start: '2026-10-27T02:00:00', end: '2026-10-27T03:00:00', seconds: 3600 },
    { station: 'SUWN', channel: '', start: '2026-10-27T02:00:00', end: '2026-10-27T03:00:00', seconds: 3600 },
  ]);
  const gaps = excel.buildGapWorkbook(rows);
  assert.match(gaps, /ss:Name="공백"/);
  assert.match(gaps, />관측소명</);
  assert.match(gaps, />채널명</);
  assert.match(gaps, />공백시작시간</);
  assert.match(gaps, />공백끝시간</);
  assert.match(gaps, />공백기간\(초\)</);
  assert.match(gaps, /ss:Type="Number">3600</);
  assert.match(gaps, />2026-10-27T02:00:00</);
  assert.equal(gaps.includes('2026-10-27T02:00:00Z'), false);
});

test('range series uses the seismic legend across the whole window', () => {
  const start = Date.parse(fixtures.DEMO_START);
  const end = Date.parse(fixtures.DEMO_END);
  const full = rangeSeries.buildRangeSeries([fixtures.HDBG_FULL], start, end);
  assert.deepEqual(full.map((item) => item.name), [rangeSeries.SERIES_AVAILABLE, rangeSeries.SERIES_GAP]);
  assert.equal(rangeSeries.SERIES_AVAILABLE, '가용 구간');
  assert.equal(rangeSeries.SERIES_GAP, 'Gap (비가용)');
  assert.deepEqual(full.find((item) => item.name === rangeSeries.SERIES_AVAILABLE).data, [
    { x: 'HDBG', y: [start, end], value: 100 },
  ]);
  assert.deepEqual(full.find((item) => item.name === rangeSeries.SERIES_GAP).data, []);

  const missing = rangeSeries.buildRangeSeries([fixtures.HDBG_MISSING_HOUR], start, end);
  assert.equal(missing.find((item) => item.name === rangeSeries.SERIES_AVAILABLE).data.length, 2);
  assert.deepEqual(missing.find((item) => item.name === rangeSeries.SERIES_GAP).data, [
    {
      x: 'HDBG',
      y: [Date.parse('2026-10-27T02:00:00Z'), Date.parse('2026-10-27T03:00:00Z')],
      value: null,
    },
  ]);

  const partial = rangeSeries.buildRangeSeries([fixtures.HDBG_VALUE_50], start, end);
  const partialBars = partial.find((item) => item.name === rangeSeries.SERIES_AVAILABLE).data;
  assert.deepEqual(
    partialBars.find((point) => point.value === 50),
    {
      x: 'HDBG',
      y: [Date.parse('2026-10-27T05:00:00Z'), Date.parse('2026-10-27T06:00:00Z')],
      value: 50,
    },
  );
  assert.equal(partialBars.length, 3);
  assert.deepEqual(partial.find((item) => item.name === rangeSeries.SERIES_GAP).data, []);

  const futureZero = rangeSeries.buildRangeSeries(
    [
      {
        station: 'BOGG',
        timespans: [
          { start: '2026-12-01T00:00:00Z', end: '2026-12-02T02:00:00Z', value: 100 },
          { start: '2026-12-02T02:00:00Z', end: '2026-12-03T00:00:00Z', value: 0 },
        ],
      },
    ],
    Date.parse('2026-12-01T00:00:00Z'),
    Date.parse('2027-01-01T00:00:00Z'),
  );
  assert.deepEqual(futureZero.find((item) => item.name === rangeSeries.SERIES_GAP).data, [
    {
      x: 'BOGG',
      y: [Date.parse('2026-12-02T02:00:00Z'), Date.parse('2027-01-01T00:00:00Z')],
      value: null,
    },
  ]);
});

test('availability URL and response parsing', () => {
  const params = {
    sta: 'H*,SUWN',
    start: '2026-10-27T00:00:00Z',
    end: '2026-10-28T00:00:00Z',
    threshold: 99,
    orderby: 'gaps',
  };
  for (const kind of ['query', 'extent', 'summary']) {
    const url = new URL(api.availabilityUrl(kind, params), 'http://127.0.0.1:3000');
    assert.equal(url.pathname, `/api/gnss/availability/${kind}`);
    assert.equal(url.searchParams.get('sta'), 'H*,SUWN');
    assert.equal(url.searchParams.get('start'), '2026-10-27T00:00:00Z');
    assert.equal(url.searchParams.get('end'), '2026-10-28T00:00:00Z');
    assert.equal(url.searchParams.get('threshold'), '99');
    assert.equal(url.searchParams.get('orderby'), 'gaps');
  }
  const rows = api.parseRows({
    start: '2026-10-27T00:00:00Z',
    end: '2026-10-28T00:00:00Z',
    threshold: 99,
    slot_seconds: 3600,
    orderby: 'station',
    stations: [fixtures.HDBG_FULL],
  });
  assert.deepEqual(rows, [fixtures.HDBG_FULL]);
  assert.deepEqual(
    api.parseSummary({
      start: '2026-10-27T00:00:00Z',
      end: '2026-10-28T00:00:00Z',
      threshold: 99,
      station_count: 1,
      stations_with_data: 1,
      stations_below_threshold: 0,
      gap_count: 0,
    }),
    {
      station_count: 1,
      stations_with_data: 1,
      stations_below_threshold: 0,
      gap_count: 0,
    },
  );
  const partial = api.parseRows({
    stations: [
      {
        station: 'PART',
        value_min: 50,
        value_max: 100,
        gap_count: 0,
        longest_gap_s: 0,
        timespans: [
          {
            start: '2026-10-27T00:00:00Z',
            end: '2026-10-28T00:00:00Z',
            quality: 'P',
            hours: 24,
            value: null,
          },
        ],
        gaps: [],
      },
    ],
  });
  assert.equal(partial[0].timespans[0].value, null);
});

test('GNSS page shares the static shell and time helpers live with FDSN helpers', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
  const timeSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'core', 'time.js'), 'utf8');
  assert.match(html, /분기 수신율/);
  assert.match(html, /\/js\/quarterly\.js/);
  assert.match(html, /\/vendor\/apexcharts\.min\.js/);
  assert.equal(html.includes('vite'), false);
  assert.equal(html.includes('react'), false);
  assert.match(timeSrc, /function dayOfYear/);
  assert.match(timeSrc, /function clipEpochsToRange/);
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', 'gnss')), false);
  assert.equal(typeof time.parseIsoMs, 'function');
  assert.equal(typeof time.dayOfYear, 'function');
});
