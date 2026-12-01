const test = require('node:test');
const assert = require('node:assert/strict');
const ratesApi = require('./rates-api');

const STATION_XML = `
  <Network code="KG">
    <Station code="AJD">
      <Channel code="HHZ" locationCode="" startDate="2026-01-01T00:00:00Z" endDate="2026-01-01T12:00:00Z"/>
    </Station>
  </Network>`;

const AVAILABILITY = {
  datasources: [
    {
      network: 'KG',
      station: 'AJD',
      location: '',
      channel: 'HHZ',
      timespans: [['2026-01-01T00:00:00Z', '2026-01-01T06:00:00Z']],
    },
  ],
};

function fdsnDeps(groups) {
  return {
    readGroups: () => ({
      groups: groups || [
        {
          id: 'kg1',
          name: '테스트',
          members: [{ network: 'KG', station: 'AJD', location: '', channel: 'HHZ' }],
        },
      ],
    }),
    fetchText: async (url) => {
      const href = String(url);
      if (href.includes('/station/')) return { status: 200, text: STATION_XML };
      return { status: 200, text: JSON.stringify(AVAILABILITY) };
    },
  };
}

test('fdsn json matches the station average and leaves a closed month empty', async () => {
  const result = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=fdsn&year=2026&period=1&group=kg1',
    fdsnDeps()
  );
  assert.equal(result.status, 200);
  const body = JSON.parse(result.body);
  assert.deepEqual(body.columns, ['Jan', 'Feb', 'Mar', 'Q1']);
  assert.equal(body.groups[0].stations[0].station, 'KG.AJD');
  assert.deepEqual(body.groups[0].stations[0].cells, [50, null, null, 50]);
  assert.equal(body.groups[0].groupAverage, 50);
  assert.equal(body.groups[0].stations[0].timespans, undefined);
});

test('csv puts the average row before the station and xls keeps the summary sheet', async () => {
  const csv = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=fdsn&year=2026&period=1&group=kg1&format=csv',
    fdsnDeps()
  );
  assert.match(csv.body, /Group,Station,Jan,Feb,Mar,Q1/);
  const rows = csv.body.trim().split('\n').slice(1);
  assert.match(rows[0], /Average,50\.00/);
  assert.match(rows[1], /KG\.AJD,50\.00/);
  const xls = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=fdsn&year=2026&period=1&group=kg1&format=xls',
    fdsnDeps()
  );
  assert.match(xls.body, /ss:Name="Summary"/);
  assert.match(xls.body, />Average</);
  assert.match(decodeURIComponent(xls.disposition), /quarterly-availability_2026_Q1\.xls/);
});

test('chart svg uses the station bar color and png has a png signature', async () => {
  const svg = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/chart',
    '?product=fdsn&year=2026&period=1&group=kg1&format=svg',
    fdsnDeps()
  );
  assert.equal(svg.status, 200);
  assert.match(svg.body, /#1d4ed8/);
  assert.match(svg.body, /KG\.AJD/);
  assert.match(svg.body, /Availability \(%\)/);
  assert.match(svg.body, /rotate\(-90\)/);
  assert.match(svg.body, /rx="3"/);
  const png = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/chart',
    '?product=fdsn&year=2026&period=1&group=kg1&format=png&labels=0',
    fdsnDeps()
  );
  assert.equal(png.body[0], 0x89);
  assert.equal(png.body[1], 0x50);
  assert.equal(png.body[2], 0x4e);
  assert.equal(png.body[3], 0x47);
});

test('a chart with two groups is rejected', async () => {
  const deps = fdsnDeps([
    { id: 'kg1', name: '하나', members: [{ network: 'KG', station: 'AJD', location: '', channel: 'HHZ' }] },
    { id: 'kg2', name: '둘', members: [{ network: 'KG', station: 'AJD', location: '', channel: 'HHZ' }] },
  ]);
  const result = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/chart',
    '?product=fdsn&year=2026&period=1&group=kg1,kg2&format=svg',
    deps
  );
  assert.equal(result.status, 400);
  assert.match(JSON.parse(result.body).message, /exactly one group/);
});

test('timeline keeps the operating gap and leaves the closed epoch out', async () => {
  const result = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/timeline',
    '?product=fdsn&year=2026&period=1&group=kg1&station=KG.AJD&scope=month&month=1',
    fdsnDeps()
  );
  assert.equal(result.status, 200);
  const body = JSON.parse(result.body);
  assert.deepEqual(body.complete, [
    { label: 'KG AJD -- HHZ', start: '2026-01-01T00:00:00', end: '2026-01-01T06:00:00' },
  ]);
  assert.deepEqual(body.partial, []);
  assert.deepEqual(body.gap, [
    { label: 'KG AJD -- HHZ', start: '2026-01-01T06:00:00', end: '2026-01-01T12:00:00' },
  ]);
  const unlabeled = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/timeline',
    '?product=fdsn&year=2026&period=1&group=kg1&scope=month&month=1',
    fdsnDeps()
  );
  assert.equal(JSON.parse(unlabeled.body).complete[0].label, 'KG AJD -- HHZ');
  const png = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/timeline',
    '?product=fdsn&year=2026&period=1&group=kg1&scope=period&format=png',
    fdsnDeps()
  );
  assert.equal(png.body.slice(0, 4).toString('hex'), '89504e47');
});

test('channel table matches the final availability numbers', async () => {
  const result = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/channels',
    '?product=fdsn&start=2026-01-01&end=2026-01-01&network=KG&station=AJD&channel=HHZ',
    fdsnDeps()
  );
  assert.equal(result.status, 200);
  const body = JSON.parse(result.body);
  assert.equal(body.channels[0].channel, 'KG AJD -- HHZ');
  assert.equal(body.channels[0].rate, 50);
  assert.equal(body.channels[0].availableHours, 6);
  const gnss = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/channels',
    '?product=gnss&start=2026-01-01&end=2026-01-02',
    fdsnDeps()
  );
  assert.equal(gnss.status, 400);
});

test('gnss json rounds like the table and timeline marks a zero hour as a gap', async () => {
  const upstream = {
    status: 200,
    body: {
      year: 2026,
      period: '4',
      group: 'west',
      groupName: '서해',
      start: '2026-10-01T00:00:00Z',
      end: '2026-10-01T04:00:00Z',
      columns: ['10월', 'Q4'],
      columnRanges: [
        { label: '10월', start: '2026-10-01T00:00:00Z', end: '2026-10-01T04:00:00Z' },
        { label: 'Q4', start: '2026-10-01T00:00:00Z', end: '2026-10-01T04:00:00Z' },
      ],
      periodTitle: '그룹 평균 분기 수신율',
      average: [75.063],
      groupAverage: 75.063,
      stations: [
        {
          station: 'HDBG',
          cells: [50.126, 75.063],
          timespans: [
            { start: '2026-10-01T00:00:00Z', end: '2026-10-01T02:00:00Z', quality: 'C', value: 100, hours: 2 },
            { start: '2026-10-01T02:00:00Z', end: '2026-10-01T03:00:00Z', quality: 'P', value: 0, hours: 1 },
            { start: '2026-10-01T03:00:00Z', end: '2026-10-01T04:00:00Z', quality: 'P', value: 50, hours: 1 },
          ],
        },
      ],
    },
  };
  const deps = { fetchJson: async () => upstream };
  const json = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=gnss&year=2026&period=4&group=west',
    deps
  );
  const body = JSON.parse(json.body);
  assert.deepEqual(body.groups[0].stations[0].cells, [50.13, 75.06]);
  assert.equal(body.groups[0].stations[0].timespans, undefined);
  const xls = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=gnss&year=2026&period=4&group=west&format=xls',
    deps
  );
  assert.match(xls.body, /ss:Name="Availability"/);
  assert.deepEqual(JSON.parse(json.body).columns, ['Oct', 'Q4']);
  assert.match(decodeURIComponent(xls.disposition), /gnss-availability_2026_Q4\.xls/);
  const timeline = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/timeline',
    '?product=gnss&year=2026&period=4&group=west&station=HDBG&scope=month&month=10',
    deps
  );
  const bars = JSON.parse(timeline.body);
  assert.deepEqual(bars.complete, [{ label: 'HDBG', start: '2026-10-01T00:00:00', end: '2026-10-01T02:00:00' }]);
  assert.deepEqual(bars.partial, [{ label: 'HDBG', start: '2026-10-01T03:00:00', end: '2026-10-01T04:00:00' }]);
  assert.deepEqual(bars.gap, [{ label: 'HDBG', start: '2026-10-01T02:00:00', end: '2026-10-01T03:00:00' }]);
});

test('text format is a tab-separated table and txt is the same', async () => {
  const text = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=fdsn&year=2026&period=1&group=kg1&format=text',
    fdsnDeps()
  );
  assert.equal(text.status, 200);
  assert.equal(text.contentType, 'text/plain; charset=utf-8');
  assert.match(text.body, /^Group\tStation\tJan\tFeb\tMar\tQ1\n/);
  assert.match(text.body, /KG\.AJD\t50\.00\t\t\t50\.00/);
  const alias = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/timeline',
    '?product=fdsn&year=2026&period=1&group=kg1&station=KG.AJD&scope=month&month=1&format=txt',
    fdsnDeps()
  );
  assert.equal(alias.status, 200);
  assert.match(alias.body, /label\tkind\tstart\tend/);
  assert.match(alias.body, /KG AJD -- HHZ\tcomplete\t2026-01-01T00:00:00\t2026-01-01T06:00:00/);
  assert.match(alias.body, /KG AJD -- HHZ\tgap\t2026-01-01T06:00:00\t2026-01-01T12:00:00/);
});

test('missing product is rejected', async () => {
  const result = await ratesApi.handle({ method: 'GET' }, null, '/api/rates', '');
  assert.equal(result.status, 400);
});

test('channels omit location as a wildcard and refuse a network-wide default', async () => {
  const urls = [];
  const deps = fdsnDeps();
  const fetchText = deps.fetchText;
  deps.fetchText = async (url) => {
    urls.push(String(url));
    return fetchText(url);
  };
  const open = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/channels',
    '?product=fdsn&start=2026-01-01&end=2026-01-01&network=KG&station=AJD&channel=HHZ',
    deps
  );
  assert.equal(open.status, 200);
  assert.match(urls[0], /location=\*/);
  assert.doesNotMatch(urls[0], /location=--/);
  const bare = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/channels',
    '?product=fdsn&start=2026-01-01&end=2026-01-01&station=AJD',
    fdsnDeps()
  );
  assert.equal(bare.status, 400);
  assert.match(JSON.parse(bare.body).message, /group or network/);
});

test('channels can use one group without widening the network', async () => {
  const urls = [];
  const deps = fdsnDeps();
  const fetchText = deps.fetchText;
  deps.fetchText = async (url) => {
    urls.push(String(url));
    return fetchText(url);
  };
  const result = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates/channels',
    '?product=fdsn&start=2026-01-01&end=2026-01-01&group=kg1',
    deps
  );
  assert.equal(result.status, 200);
  assert.equal(JSON.parse(result.body).channels[0].channel, 'KG AJD -- HHZ');
  assert.ok(urls.some((href) => href.includes('network=KG')));
  assert.equal(urls.some((href) => href.includes('network=*')), false);
});

test('more than eight groups is rejected before fan-out', async () => {
  const ids = Array.from({ length: ratesApi.MAX_GROUP_FANOUT + 1 }, (_, index) => `g${index}`).join(',');
  const result = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    `?product=fdsn&year=2026&period=1&group=${ids}`,
    fdsnDeps()
  );
  assert.equal(result.status, 400);
  assert.match(JSON.parse(result.body).message, /at most 8/);
});

test('requestText stops reading after the body cap', async () => {
  const http = require('http');
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('x'.repeat(2048));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    await assert.rejects(
      ratesApi.requestText(`http://127.0.0.1:${port}/wide`, { maxBytes: 64 }),
      (error) => error.code === 'UPSTREAM_TOO_LARGE'
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('korean chart text is drawn from the font outlines', () => {
  const chartImage = require('./chart-image');
  assert.ok(chartImage.textInk('수', 16) > 20);
  assert.ok(chartImage.textWidth('수신율 (%)', 12) > 40);
  const image = chartImage.barChart({
    categories: ['AJD'],
    values: [80],
    legend: 'Q4 수신율',
    yMin: 0,
    yMax: 100,
  });
  assert.match(image.svg, /Q4 수신율/);
  assert.match(image.svg, /@font-face/);
  assert.match(image.svg, /<text /);
  assert.match(image.svg, /font-family="Noto Sans KR/);
  const svgWidth = Number(/width="(\d+)"/.exec(image.svg)[1]);
  assert.equal(image.png.readUInt32BE(16), svgWidth * chartImage.PNG_SCALE);
});

test('png width and height stay inside the bitmap cap', () => {
  const chartImage = require('./chart-image');
  const names = Array.from({ length: 400 }, (_, index) => `S${index}`);
  const bars = chartImage.barChart({ categories: names, values: names.map(() => 50), yMin: 0, yMax: 100 });
  assert.ok(bars.png.readUInt32BE(16) <= chartImage.MAX_PNG_WIDTH);
  assert.ok(bars.png.readUInt32BE(20) <= chartImage.MAX_PNG_HEIGHT);
  const lanes = names.map((label) => ({
    label,
    segments: [{ startMs: 0, endMs: 1000, kind: 'complete' }],
  }));
  const timeline = chartImage.timelineChart({ lanes, startMs: 0, endMs: 1000 });
  assert.ok(timeline.png.readUInt32BE(16) <= chartImage.MAX_PNG_WIDTH);
  assert.ok(timeline.png.readUInt32BE(20) <= chartImage.MAX_PNG_HEIGHT);
  const quarter = chartImage.timelineChart({
    lanes: [{ label: 'KG.AJD', segments: [{ startMs: Date.UTC(2026, 0, 1), endMs: Date.UTC(2026, 1, 1), kind: 'complete' }] }],
    startMs: Date.UTC(2026, 0, 1),
    endMs: Date.UTC(2026, 3, 1),
  });
  assert.match(quarter.svg, /2026-01-01/);
  assert.match(quarter.svg, /2026-04-01/);
  assert.match(quarter.svg, /Complete/);
});

test('lang=ko keeps Korean labels and lang defaults to English', async () => {
  const korean = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=fdsn&year=2026&period=1&group=kg1&format=csv&lang=ko',
    fdsnDeps()
  );
  assert.match(korean.body, /그룹,관측소,1월,2월,3월,Q1/);
  const rejected = await ratesApi.handle(
    { method: 'GET' },
    null,
    '/api/rates',
    '?product=fdsn&year=2026&period=1&group=kg1&lang=fr',
    fdsnDeps()
  );
  assert.equal(rejected.status, 400);
  assert.match(JSON.parse(rejected.body).message, /lang must be en or ko/);
});
