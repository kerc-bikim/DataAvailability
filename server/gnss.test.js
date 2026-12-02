const test = require('node:test');
const assert = require('node:assert/strict');
const { dispatch } = require('./api');
const { InfluxQueryError } = require('./influx');
const { qualityOf } = require('./service');
const { stationInfluxRegex, stationPattern } = require('./stations');

const EPOCH = 1793059200;
const START = '2026-10-27T00:00:00Z';
const END = '2026-10-28T00:00:00Z';
const SLOT = 3600;

const settings = {
  influxUrl: 'http://influx.example:8086',
  database: 'telegraf',
  measurement: 'Data_availability',
  user: '',
  password: '',
  threshold: 99,
  slotSeconds: 3600,
};

function hourly(values, start = EPOCH) {
  const rows = [];
  values.forEach((value, index) => {
    if (value == null) return;
    rows.push([start + index * SLOT, value]);
  });
  return rows;
}

class FakeInflux {
  constructor(stations, points) {
    this.stations = stations;
    this.points = points;
    this.queries = [];
  }

  async query(influxql) {
    this.queries.push(influxql);
    if (String(influxql).startsWith('SHOW')) {
      return {
        results: [
          {
            series: [
              {
                columns: ['key', 'value'],
                values: this.stations.map((station) => ['station', station]),
              },
            ],
          },
        ],
      };
    }
    return {
      results: [
        {
          series: Object.entries(this.points).map(([station, values]) => ({
            tags: { station },
            columns: ['time', 'value'],
            values,
          })),
        },
      ],
    };
  }
}

function memoryStore(initial) {
  let doc = initial || { groups: [] };
  return {
    load() {
      return doc;
    },
    save(next) {
      doc = next;
      return doc;
    },
  };
}

function call(path, params, fake, extra = {}) {
  const search = new URLSearchParams(params).toString();
  return dispatch({
    method: extra.method || 'GET',
    path,
    search: search ? `?${search}` : '',
    body: extra.body,
    client: fake,
    settings,
    store: extra.store,
  });
}

test('sample epoch is 2026-10-27', () => {
  assert.equal(Math.trunc(Date.UTC(2026, 9, 27) / 1000), EPOCH);
});

test('station regex matches the plan', () => {
  assert.equal(stationInfluxRegex('HDBG,SUWN'), '/^(HDBG|SUWN)$/');
  assert.equal(stationInfluxRegex('H*'), '/^(H.*)$/');
  assert.equal(stationInfluxRegex(''), null);
  assert.equal(stationInfluxRegex('*'), null);
  const pattern = stationPattern('H*');
  assert.equal(pattern.test('HDBG'), true);
  assert.equal(pattern.test('SUWN'), false);
});

test('quality uses the stored value', () => {
  assert.equal(qualityOf(100, 99), 'C');
  assert.equal(qualityOf(99, 99), 'C');
  assert.equal(qualityOf(50, 99), 'P');
  assert.equal(qualityOf(0, 99), 'P');
  assert.equal(qualityOf(50, 50), 'C');
});

test('full day is one green span', async () => {
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(Array(24).fill(100)) });
  const response = await call('/api/availability/query', { start: START, end: END, sta: 'HDBG' }, fake);
  assert.equal(response.status, 200);
  const body = response.json;
  assert.equal(body.threshold, 99);
  assert.equal(body.slot_seconds, 3600);
  assert.equal(body.orderby, 'station');
  assert.equal(body.start, START);
  assert.equal(body.end, END);
  assert.deepEqual(body.stations, [
    {
      station: 'HDBG',
      value_min: 100,
      value_max: 100,
      gap_count: 0,
      longest_gap_s: 0,
      timespans: [
        {
          start: '2026-10-27T00:00:00Z',
          end: '2026-10-28T00:00:00Z',
          quality: 'C',
          hours: 24,
          value: 100,
        },
      ],
      gaps: [],
    },
  ]);
  const select = fake.queries.find((query) => query.startsWith('SELECT'));
  assert.equal(
    select,
    "SELECT value FROM Data_availability WHERE time >= '2026-10-27T00:00:00Z' AND time < '2026-10-28T00:00:00Z' AND station =~ /^(HDBG)$/ GROUP BY station"
  );
  const show = fake.queries.find((query) => query.startsWith('SHOW'));
  assert.equal(show, 'SHOW TAG VALUES FROM Data_availability WITH KEY = "station" WHERE station =~ /^(HDBG)$/');
});

test('missing hour is a gap and not zero', async () => {
  const values = Array(24).fill(100);
  values[2] = null;
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const row = (await call('/api/availability/query', { start: START, end: END, sta: 'HDBG' }, fake)).json.stations[0];
  assert.equal(row.gap_count, 1);
  assert.equal(row.longest_gap_s, 3600);
  assert.equal(row.timespans[0].end, '2026-10-27T02:00:00Z');
  assert.equal(row.timespans[1].start, '2026-10-27T03:00:00Z');
  assert.deepEqual(row.gaps, [{ start: '2026-10-27T02:00:00Z', end: '2026-10-27T03:00:00Z', hours: 1 }]);
  const summary = await call('/api/availability/summary', { start: START, end: END, sta: 'HDBG' }, fake);
  assert.equal(summary.json.gap_count, 1);
  assert.equal(summary.json.stations_below_threshold, 0);
});

test('stored 50 is its own partial span', async () => {
  const values = Array(24).fill(100);
  values[5] = 50;
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const row = (await call('/api/availability/query', { start: START, end: END, sta: 'HDBG', threshold: '99' }, fake)).json.stations[0];
  assert.deepEqual(row.gaps, []);
  assert.equal(row.value_min, 50);
  assert.equal(row.timespans[1].quality, 'P');
  assert.equal(row.timespans[1].value, 50);
  const lowered = await call('/api/availability/query', { start: START, end: END, sta: 'HDBG', threshold: '50' }, fake);
  assert.equal(lowered.json.stations[0].timespans[1].quality, 'C');
});

test('stored zero is a gap and stays in the rate span', async () => {
  const values = Array(24).fill(100);
  values[5] = 0;
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const row = (await call('/api/availability/query', { start: START, end: END, sta: 'HDBG' }, fake)).json.stations[0];
  assert.equal(row.gap_count, 1);
  assert.equal(row.timespans[1].value, 0);
  assert.equal(row.timespans[1].quality, 'P');
});

test('zero hour joins a neighboring missing hour', async () => {
  const values = Array(24).fill(100);
  values[4] = null;
  values[5] = 0;
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const row = (await call('/api/availability/query', { start: START, end: END, sta: 'HDBG' }, fake)).json.stations[0];
  assert.deepEqual(row.gaps, [{ start: '2026-10-27T04:00:00Z', end: '2026-10-27T06:00:00Z', hours: 2 }]);
});

test('extent hides the internal gap without filling zero', async () => {
  const values = Array(24).fill(100);
  values[2] = null;
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const row = (await call('/api/availability/extent', { start: START, end: END, sta: 'HDBG' }, fake)).json.stations[0];
  assert.equal(row.timespans.length, 1);
  assert.equal(row.timespans[0].hours, 24);
  assert.equal(row.timespans[0].value, 100);
  assert.equal(row.gap_count, 1);
});

test('extent mixed values report null value', async () => {
  const values = Array(24).fill(100);
  values[5] = 50;
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const span = (await call('/api/availability/extent', { start: START, end: END, sta: 'HDBG' }, fake)).json.stations[0].timespans[0];
  assert.equal(span.value, null);
  assert.equal(span.quality, 'P');
});

test('tag without points is an empty lane', async () => {
  const fake = new FakeInflux(['HDBG', 'SUWN'], { HDBG: hourly(Array(24).fill(100)) });
  const body = (await call('/api/availability/query', { start: START, end: END }, fake)).json;
  const byStation = Object.fromEntries(body.stations.map((row) => [row.station, row]));
  assert.deepEqual(Object.keys(byStation).sort(), ['HDBG', 'SUWN']);
  assert.equal(byStation.SUWN.value_min, null);
  assert.equal(byStation.SUWN.gap_count, 0);
});

test('wildcard and order', async () => {
  const fake = new FakeInflux(['AAAA', 'HDBG', 'SUWN'], {
    HDBG: hourly(Array(24).fill(100)),
    SUWN: [[EPOCH, 50], [EPOCH + 2 * SLOT, 50]],
    AAAA: [[EPOCH, 100]],
  });
  const wildcard = await call('/api/availability/query', { start: START, end: END, sta: 'H*' }, fake);
  assert.deepEqual(wildcard.json.stations.map((row) => row.station), ['HDBG']);
  const byValue = await call('/api/availability/query', { start: START, end: END, orderby: 'value' }, fake);
  assert.deepEqual(byValue.json.stations.map((row) => row.station), ['SUWN', 'AAAA', 'HDBG']);
  const byGaps = await call('/api/availability/query', { start: START, end: END, orderby: 'gaps' }, fake);
  assert.deepEqual(byGaps.json.stations.map((row) => row.station), ['AAAA', 'HDBG', 'SUWN']);
});

test('rejects a bad window and order before querying', async () => {
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly([100]) });
  const backwards = await call('/api/availability/query', { sta: 'HDBG', start: END, end: START }, fake);
  assert.equal(backwards.status, 400);
  assert.deepEqual(fake.queries, []);
  const invalid = await call('/api/availability/query', { start: START, end: END, orderby: 'network' }, fake);
  assert.equal(invalid.status, 400);
});

test('quarter mean counts the whole month and keeps a stored zero', async () => {
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly([0, 100]) });
  const store = memoryStore();
  store.save({ groups: [{ id: 'west', name: '서해', stations: ['HDBG'] }] });
  const response = await call('/api/availability/rates', { year: '2026', period: '4', group: 'west' }, fake, { store });
  assert.equal(response.status, 200);
  assert.deepEqual(response.json.columns, ['10월', '11월', '12월', 'Q4']);
  assert.equal(response.json.periodTitle, '그룹 평균 분기 수신율');
  assert.equal(response.json.groupName, '서해');
  const cells = response.json.stations[0].cells;
  assert.ok(Math.abs(cells[0] - 100 / 744) < 1e-9);
  assert.equal(cells[1], 0);
  assert.equal(cells[2], 0);
  assert.ok(Math.abs(cells[3] - 100 / 2208) < 1e-9);
  assert.ok(Math.abs(response.json.groupAverage - 100 / 2208) < 1e-9);
});

test('period gaps use plain timestamps', async () => {
  const values = [100, 100, null, 100];
  const fake = new FakeInflux(['HDBG'], { HDBG: hourly(values) });
  const store = memoryStore({ groups: [{ id: 'west', name: '서해', stations: ['HDBG'] }] });
  const response = await call('/api/availability/gaps', { year: '2026', period: '4', group: 'west' }, fake, { store });
  assert.equal(response.json.start, '2026-10-01T00:00:00');
  assert.equal(response.json.end, '2027-01-01T00:00:00');
  assert.deepEqual(response.json.gaps, [
    {
      station: 'HDBG',
      channel: '',
      start: '2026-10-27T02:00:00',
      end: '2026-10-27T03:00:00',
      seconds: 3600,
    },
  ]);
});

test('groups round trip drops duplicate stations', async () => {
  const store = memoryStore();
  const saved = await dispatch({
    method: 'PUT',
    path: '/api/station-groups',
    body: { groups: [{ id: 'west', name: '서해', stations: ['HDBG', 'HDBG', 'SUWN'] }] },
    settings,
    client: new FakeInflux([], {}),
    store,
  });
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.json.groups[0].stations, ['HDBG', 'SUWN']);
  const rejected = await dispatch({
    method: 'PUT',
    path: '/api/station-groups',
    body: { groups: [{ id: 'bad id', name: 'x', stations: ['HDBG'] }] },
    settings,
    client: new FakeInflux([], {}),
    store,
  });
  assert.equal(rejected.status, 400);
});

test('influx error is 502', async () => {
  const client = {
    async query() {
      throw new InfluxQueryError('database not found');
    },
  };
  const response = await dispatch({
    method: 'GET',
    path: '/api/stations',
    client,
    settings,
    store: memoryStore(),
  });
  assert.equal(response.status, 502);
  assert.equal(response.json.detail, 'database not found');
});
