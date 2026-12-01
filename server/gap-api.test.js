const test = require('node:test');
const assert = require('node:assert/strict');
const gapApi = require('./gap-api');

const HOUR = 3600 * 1000;
const DAY = '2026-10-27T00:00:00Z';
const NEXT = '2026-10-28T00:00:00Z';

function member(station, channel) {
  return { network: 'KG', station, location: '--', channel };
}

test('one missing hour is 3600 seconds', () => {
  const start = Date.parse(DAY);
  const end = Date.parse(NEXT);
  const rows = gapApi.collectStationGaps(
    [
      {
        station: 'KG.AJD',
        channels: [
          {
            member: member('AJD', 'ELE'),
            epochs: [{ startMs: start, endMs: end }],
            timespans: [
              [DAY, '2026-10-27T02:00:00Z'],
              ['2026-10-27T03:00:00Z', NEXT],
            ],
          },
        ],
      },
    ],
    start,
    end
  );
  assert.deepEqual(rows, [
    {
      station: 'KG.AJD',
      channel: 'ELE',
      start: '2026-10-27T02:00:00',
      end: '2026-10-27T03:00:00',
      seconds: 3600,
    },
  ]);
  assert.equal(HOUR, 3600000);
});

test('each channel keeps its own gap', () => {
  const start = Date.parse(DAY);
  const end = Date.parse(NEXT);
  const rows = gapApi.collectStationGaps(
    [
      {
        station: 'KG.AJD',
        channels: [
          {
            member: member('AJD', 'ELE'),
            epochs: [{ startMs: start, endMs: end }],
            timespans: [
              [DAY, '2026-10-27T02:00:00Z'],
              ['2026-10-27T03:00:00Z', NEXT],
            ],
          },
          {
            member: member('AJD', 'HHZ'),
            epochs: [{ startMs: start, endMs: end }],
            timespans: [[DAY, NEXT]],
          },
        ],
      },
    ],
    start,
    end
  );
  assert.deepEqual(rows, [
    {
      station: 'KG.AJD',
      channel: 'ELE',
      start: '2026-10-27T02:00:00',
      end: '2026-10-27T03:00:00',
      seconds: 3600,
    },
  ]);
});

test('no epochs and no spans is one gap for the window', () => {
  const start = Date.parse('2026-01-01T00:00:00Z');
  const end = Date.parse('2026-01-02T00:00:00Z');
  const rows = gapApi.collectStationGaps(
    [{ station: 'KG.AJD', channels: [{ member: member('AJD', 'ELE'), epochs: [], timespans: [] }] }],
    start,
    end
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].seconds, 86400);
  assert.equal(rows[0].start, '2026-01-01T00:00:00');
  assert.equal(rows[0].channel, 'ELE');
});

test('station xml keeps channel identity', () => {
  const xml = `
    <Network code="KG">
      <Station code="AJD">
        <Channel code="ELE" locationCode="" startDate="2020-01-01T00:00:00Z" endDate="2027-01-01T00:00:00Z"/>
      </Station>
    </Network>`;
  const channels = gapApi.parseStationXml(xml);
  assert.equal(channels.length, 1);
  assert.equal(channels[0].network, 'KG');
  assert.equal(channels[0].station, 'AJD');
  assert.equal(channels[0].channel, 'ELE');
  assert.equal(channels[0].location, '');
});

test('csv quotes commas and keeps the gap header', () => {
  const csv = gapApi.gapsCsv([
    { station: 'KG.AJD', start: '2026-10-27T02:00:00', end: '2026-10-27T03:00:00', seconds: 3600 },
  ]);
  assert.match(csv, /station,channel,gap_start,gap_end,gap_seconds/);
  assert.match(csv, /KG\.AJD,,2026-10-27T02:00:00,2026-10-27T03:00:00,3600/);
});

test('groups and gaps reject a missing product', async () => {
  const groups = await gapApi.handle({ method: 'GET' }, null, '/api/groups', '');
  const gaps = await gapApi.handle({ method: 'GET' }, null, '/api/gaps', '?product=other');
  assert.equal(groups.status, 400);
  assert.equal(gaps.status, 400);
});

test('gnss json and csv come from the same upstream body', async () => {
  const upstream = {
    status: 200,
    body: {
      year: 2026,
      period: '1',
      group: 'west',
      groupName: '서해',
      start: '2026-01-01T00:00:00',
      end: '2026-04-01T00:00:00',
      gaps: [{ station: 'HDBG', start: '2026-01-02T00:00:00', end: '2026-01-02T01:00:00', seconds: 3600 }],
    },
  };
  const json = await gapApi.handle(
    { method: 'GET' },
    null,
    '/api/gaps',
    '?product=gnss&year=2026&period=1&group=west&format=json',
    { fetchJson: async () => upstream }
  );
  const csv = await gapApi.handle(
    { method: 'GET' },
    null,
    '/api/gaps',
    '?product=gnss&year=2026&period=1&group=west&format=csv',
    { fetchJson: async () => upstream }
  );
  assert.equal(json.status, 200);
  assert.equal(JSON.parse(json.body).gaps[0].seconds, 3600);
  assert.match(csv.body, /HDBG,,2026-01-02T00:00:00,2026-01-02T01:00:00,3600/);
  const text = await gapApi.handle(
    { method: 'GET' },
    null,
    '/api/gaps',
    '?product=gnss&year=2026&period=1&group=west&format=text',
    { fetchJson: async () => upstream }
  );
  assert.equal(text.status, 200);
  assert.equal(text.contentType, 'text/plain; charset=utf-8');
  assert.match(text.body, /station\tchannel\tgap_start\tgap_end\tgap_seconds/);
  assert.match(text.body, /HDBG\t\t2026-01-02T00:00:00\t2026-01-02T01:00:00\t3600/);
});

test('fdsn gaps keep the channel that is missing data', async () => {
  const groups = {
    groups: [
      {
        id: 'kg1',
        name: 'KG1그룹',
        members: [member('AJD', 'ELE'), member('AJD', 'HHZ')],
      },
    ],
  };
  const fetchText = async (url) => {
    const kind = String(url).includes('availability') ? 'availability' : 'station';
    if (kind === 'station') {
      return {
        status: 200,
        text: `<Network code="KG"><Station code="AJD">
          <Channel code="ELE" locationCode="" startDate="2020-01-01T00:00:00Z"/>
          <Channel code="HHZ" locationCode="" startDate="2020-01-01T00:00:00Z"/>
        </Station></Network>`,
      };
    }
    return {
      status: 200,
      text: JSON.stringify({
        datasources: [
          {
            network: 'KG',
            station: 'AJD',
            location: '',
            channel: 'ELE',
            timespans: [
              ['2026-10-01T00:00:00Z', '2026-10-27T02:00:00Z'],
              ['2026-10-27T03:00:00Z', '2027-01-01T00:00:00Z'],
            ],
          },
          {
            network: 'KG',
            station: 'AJD',
            location: '',
            channel: 'HHZ',
            timespans: [['2026-10-01T00:00:00Z', '2027-01-01T00:00:00Z']],
          },
        ],
      }),
    };
  };
  const result = await gapApi.handle(
    { method: 'GET' },
    null,
    '/api/gaps',
    '?product=fdsn&year=2026&period=4&group=kg1',
    { fetchText, readGroups: () => groups }
  );
  assert.equal(result.status, 200);
  const body = JSON.parse(result.body);
  assert.equal(body.groupName, 'KG1그룹');
  assert.deepEqual(body.gaps, [
    {
      station: 'KG.AJD',
      channel: 'ELE',
      start: '2026-10-27T02:00:00',
      end: '2026-10-27T03:00:00',
      seconds: 3600,
    },
  ]);
});
