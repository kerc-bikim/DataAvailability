/** InfluxQL client for InfluxDB 1.x. Reads stored points; it does not write. */

const { stationInfluxRegex } = require('./stations');
const { asUnix, formatTime } = require('./timeutil');

const TAG_STATION = 'station';
const FIELD_VALUE = 'value';

class InfluxQueryError extends Error {
  constructor(message) {
    super(message);
    this.name = 'InfluxQueryError';
  }
}

class InfluxQLClient {
  constructor(settings) {
    this.settings = settings;
  }

  async query(influxql) {
    const url = new URL(`${String(this.settings.influxUrl).replace(/\/+$/, '')}/query`);
    url.searchParams.set('db', this.settings.database);
    url.searchParams.set('q', influxql);
    url.searchParams.set('epoch', 's');
    const headers = {};
    if (this.settings.user && this.settings.password) {
      headers.Authorization = `Basic ${Buffer.from(`${this.settings.user}:${this.settings.password}`).toString('base64')}`;
    }
    let response;
    try {
      response = await fetch(url, { headers, signal: AbortSignal.timeout(30000) });
    } catch {
      throw new InfluxQueryError('InfluxDB query failed');
    }
    if (!response.ok) throw new InfluxQueryError(`InfluxDB returned HTTP ${response.status}`);
    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new InfluxQueryError('InfluxDB returned non-JSON');
    }
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      throw new InfluxQueryError('InfluxDB returned non-JSON');
    }
    for (const result of payload.results || []) {
      if (result && typeof result === 'object' && result.error) {
        throw new InfluxQueryError(String(result.error));
      }
    }
    return payload;
  }
}

async function listAllStations(client, settings) {
  const show = `SHOW TAG VALUES FROM ${settings.measurement} WITH KEY = "${TAG_STATION}"`;
  return [...new Set(parseStations(await client.query(show)))].sort();
}

async function loadWindow(client, settings, sta, start, end) {
  const regex = stationInfluxRegex(sta);
  const measurement = settings.measurement;
  const whereTime = `time >= '${formatTime(start)}' AND time < '${formatTime(end)}'`;
  let where = whereTime;
  if (regex) where += ` AND ${TAG_STATION} =~ ${regex}`;
  const select = `SELECT ${FIELD_VALUE} FROM ${measurement} WHERE ${where} GROUP BY ${TAG_STATION}`;
  let show = `SHOW TAG VALUES FROM ${measurement} WITH KEY = "${TAG_STATION}"`;
  if (regex) show += ` WHERE ${TAG_STATION} =~ ${regex}`;
  const stations = parseStations(await client.query(show));
  const points = parsePoints(await client.query(select));
  return [stations, points];
}

function parseStations(payload) {
  const stations = [];
  for (const result of payload.results || []) {
    for (const series of result.series || []) {
      const columns = series.columns || [];
      const index = columns.indexOf('value');
      if (index < 0) continue;
      for (const row of series.values || []) {
        if (row[index] != null) stations.push(String(row[index]));
      }
    }
  }
  return stations;
}

function parsePoints(payload) {
  const grouped = {};
  for (const result of payload.results || []) {
    for (const series of result.series || []) {
      const station = series.tags && series.tags[TAG_STATION];
      if (!station) continue;
      const columns = series.columns || [];
      const timeIndex = columns.indexOf('time');
      const valueIndex = columns.indexOf(FIELD_VALUE);
      if (timeIndex < 0 || valueIndex < 0) continue;
      const bucket = grouped[String(station)] || [];
      grouped[String(station)] = bucket;
      for (const row of series.values || []) {
        if (!isFiniteValue(row[valueIndex])) continue;
        bucket.push([asUnix(row[timeIndex]), Number(row[valueIndex])]);
      }
    }
  }
  return grouped;
}

function isFiniteValue(value) {
  if (typeof value === 'boolean' || value == null) return false;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'string') {
    const n = Number(value);
    return Number.isFinite(n);
  }
  return false;
}

module.exports = {
  InfluxQueryError,
  InfluxQLClient,
  listAllStations,
  loadWindow,
  parseStations,
  parsePoints,
};
