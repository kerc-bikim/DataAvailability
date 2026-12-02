/** GNSS availability HTTP API. The browser calls /api/gnss, which maps onto these /api routes. */

const { gapListResponse, periodWindow } = require('./gaps');
const { normalizeGnssDocument } = require('./groups');
const { InfluxQLClient, InfluxQueryError, listAllStations, loadWindow } = require('./influx');
const { buildRateTable } = require('./rates-api');
const { availabilityResponse, buildRows, normalizeOrderby, summarize } = require('./service');
const { asUnix, formatTime, parseWindow } = require('./timeutil');

function httpError(status, detail) {
  const error = new Error(detail);
  error.status = status;
  return error;
}

function fail(error) {
  const status = error && error.status >= 400 && error.status < 600 ? error.status : 500;
  return { status, json: { detail: error && error.message ? error.message : 'GNSS 조회에 실패했습니다.' } };
}

function gnssSettings() {
  const gnss = require('./app-db').getSettings().gnss;
  return {
    influxUrl: gnss.influxUrl,
    database: gnss.database,
    measurement: gnss.measurement,
    user: gnss.user || '',
    password: gnss.password || '',
    threshold: Number(gnss.threshold),
    slotSeconds: Number(gnss.slotSeconds),
  };
}

function defaultStore() {
  const db = require('./app-db');
  return {
    load() {
      try {
        return normalizeGnssDocument(db.getGnssGroups());
      } catch (error) {
        throw httpError(500, error.message || 'saved groups could not be read');
      }
    },
    save(document) {
      const normalized = normalizeGnssDocument(document);
      db.putGnssGroups(normalized);
      return normalized;
    },
  };
}

function searchParams(search) {
  const text = search && String(search).startsWith('?') ? String(search).slice(1) : String(search || '');
  return new URLSearchParams(text);
}

function readFilters(params, settings) {
  try {
    const start = params.get('start');
    const end = params.get('end');
    if (start == null || end == null) throw new Error('start and end are required');
    const [startDt, endDt] = parseWindow(start, end);
    let threshold = settings.threshold;
    if (params.get('threshold') != null && params.get('threshold') !== '') {
      threshold = Number(params.get('threshold'));
      if (!Number.isFinite(threshold)) throw new Error('threshold must be a finite number');
    }
    const orderby = normalizeOrderby(params.get('orderby') || 'station');
    return {
      sta: params.get('sta') || '',
      start: startDt,
      end: endDt,
      threshold,
      orderby,
    };
  } catch (error) {
    if (error.status) throw error;
    throw httpError(400, error.message);
  }
}

async function rowsFor(filters, settings, client, extent) {
  try {
    const [stations, points] = await loadWindow(client, settings, filters.sta, filters.start, filters.end);
    return buildRows(stations, points, {
      sta: filters.sta,
      threshold: filters.threshold,
      slotSeconds: settings.slotSeconds,
      orderby: filters.orderby,
      extent,
      windowStart: asUnix(filters.start),
      windowEnd: asUnix(filters.end),
    });
  } catch (error) {
    if (error instanceof InfluxQueryError) throw httpError(502, error.message);
    if (error.status) throw error;
    throw httpError(400, error.message);
  }
}

function respond(filters, settings, rows) {
  return availabilityResponse(rows, {
    start: formatTime(filters.start),
    end: formatTime(filters.end),
    threshold: filters.threshold,
    slotSeconds: settings.slotSeconds,
    orderby: filters.orderby,
  });
}

function gapWindow(params) {
  const yearText = params.get('year');
  const period = params.get('period');
  const start = params.get('start');
  const end = params.get('end');
  const hasPeriod = (yearText != null && yearText !== '') || (period != null && period !== '');
  const hasRange = Boolean(start || end);
  if (hasPeriod && hasRange) throw httpError(400, 'year와 period, 또는 start와 end 중 하나만 보내세요.');
  if (hasPeriod) {
    if (yearText == null || yearText === '' || period == null || period === '') {
      throw httpError(400, 'year와 period가 모두 필요합니다.');
    }
    const year = Number(yearText);
    if (!Number.isInteger(year)) throw httpError(400, 'year는 1970부터 2100까지입니다.');
    try {
      const window = periodWindow(year, period);
      return { start: window.start, end: window.end, year, period: window.period };
    } catch (error) {
      throw httpError(400, error.message);
    }
  }
  if (start && end) {
    try {
      const [startDt, endDt] = parseWindow(start, end);
      return { start: startDt, end: endDt, year: null, period: null };
    } catch (error) {
      throw httpError(400, error.message);
    }
  }
  throw httpError(400, 'year와 period, 또는 start와 end가 필요합니다.');
}

function gapStations(store, sta, group) {
  const chosenSta = String(sta || '').trim();
  const chosenGroup = String(group || '').trim();
  if (chosenSta && chosenGroup) throw httpError(400, 'group 또는 sta 중 하나만 보내세요.');
  if (chosenGroup) {
    const document = store.load();
    const match = document.groups.find((item) => item.id === chosenGroup);
    if (!match) throw httpError(404, '그룹을 찾지 못했습니다.');
    if (!match.stations.length) return { stations: '', groupId: match.id, groupName: match.name };
    return { stations: match.stations.join(','), groupId: match.id, groupName: match.name };
  }
  if (!chosenSta) throw httpError(400, 'group 또는 sta가 필요합니다.');
  return { stations: chosenSta, groupId: null, groupName: null };
}

async function rateOrGap(params, settings, client, store, kind) {
  const window = gapWindow(params);
  const chosen = gapStations(store, params.get('sta') || '', params.get('group') || '');
  let rows = [];
  if (!(chosen.stations === '' && chosen.groupId != null)) {
    const filters = {
      sta: chosen.stations,
      start: window.start,
      end: window.end,
      threshold: settings.threshold,
      orderby: 'station',
    };
    rows = await rowsFor(filters, settings, client, false);
  }
  if (kind === 'gaps') {
    return gapListResponse(rows, {
      start: window.start,
      end: window.end,
      year: window.year,
      period: window.period,
      group: chosen.groupId,
      groupName: chosen.groupName,
    });
  }
  const table = buildRateTable(rows, window.start, window.end);
  const name = chosen.groupName != null ? chosen.groupName : (String(params.get('sta') || '').trim() || null);
  return {
    year: window.year,
    period: window.period,
    group: chosen.groupId,
    groupName: name,
    start: formatTime(window.start),
    end: formatTime(window.end),
    columns: table.columns,
    columnRanges: table.columnRanges.map((item) => ({
      label: item.label,
      start: formatTime(item.start),
      end: formatTime(item.end),
    })),
    periodTitle: table.periodTitle,
    average: table.average,
    groupAverage: table.groupAverage,
    stations: table.stations.map((row, index) => ({
      station: row.station,
      cells: table.cells[index],
      timespans: row.timespans,
    })),
  };
}

async function dispatch(options) {
  const method = options.method || 'GET';
  const path = options.path || '/';
  const params = searchParams(options.search);
  const settings = options.settings || gnssSettings();
  const client = options.client || new InfluxQLClient(settings);
  const store = options.store || defaultStore();
  try {
    if (path === '/api/stations' && method === 'GET') {
      return { status: 200, json: { stations: await listAllStations(client, settings) } };
    }
    if (path === '/api/station-groups' && (method === 'GET' || method === 'HEAD')) {
      return { status: 200, json: store.load() };
    }
    if (path === '/api/station-groups' && method === 'PUT') {
      let normalized;
      try {
        normalized = normalizeGnssDocument(options.body);
      } catch (error) {
        throw httpError(400, error.message);
      }
      return { status: 200, json: store.save(normalized) };
    }
    if ((path === '/api/availability/query' || path === '/api/availability/extent') && method === 'GET') {
      const filters = readFilters(params, settings);
      const rows = await rowsFor(filters, settings, client, path.endsWith('/extent'));
      return { status: 200, json: respond(filters, settings, rows) };
    }
    if (path === '/api/availability/summary' && method === 'GET') {
      const filters = readFilters(params, settings);
      const rows = await rowsFor(filters, settings, client, false);
      return {
        status: 200,
        json: summarize(rows, {
          start: formatTime(filters.start),
          end: formatTime(filters.end),
          threshold: filters.threshold,
        }),
      };
    }
    if (path === '/api/availability/gaps' && method === 'GET') {
      return { status: 200, json: await rateOrGap(params, settings, client, store, 'gaps') };
    }
    if (path === '/api/availability/rates' && method === 'GET') {
      return { status: 200, json: await rateOrGap(params, settings, client, store, 'rates') };
    }
    return fail(httpError(404, '요청한 리소스가 없습니다.'));
  } catch (error) {
    if (error instanceof InfluxQueryError) return fail(httpError(502, error.message));
    return fail(error);
  }
}

module.exports = { dispatch, gnssSettings, defaultStore };
