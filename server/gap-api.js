/**
 * 공개 공백 API. 지진/공중음파와 GNSS가 같은 /api/gaps, /api/groups 를 쓴다.
 */
const http = require('http');
const https = require('https');
const config = require('./config');
const stationGroups = require('./station-groups');
require('../public/js/core/time.js');
const FdsnBatch = require('../public/js/fdsn-batch.js');

const AvailTime = global.AvailTime;

function periodRange(year, period) {
  const text = String(period || '').trim().toLowerCase();
  if (!Number.isInteger(year) || year < 1970 || year > 2100) {
    throw new Error('year는 1970부터 2100까지입니다.');
  }
  if (text === 'all') {
    return {
      year,
      period: 'all',
      startMs: Date.UTC(year, 0, 1, 0, 0, 0),
      endMs: Date.UTC(year + 1, 0, 1, 0, 0, 0),
    };
  }
  if (!['1', '2', '3', '4'].includes(text)) {
    throw new Error('period는 1, 2, 3, 4 또는 all 입니다.');
  }
  const quarter = Number(text);
  const startMonth = (quarter - 1) * 3;
  return {
    year,
    period: text,
    startMs: Date.UTC(year, startMonth, 1, 0, 0, 0),
    endMs: Date.UTC(year, startMonth + 3, 1, 0, 0, 0),
  };
}

function formatIso(ms) {
  if (!Number.isFinite(ms)) return '';
  const date = new Date(ms);
  const pad = (part) => String(part).padStart(2, '0');
  return (
    `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
  );
}

function isoFromMs(ms) {
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function channelCode(member) {
  return member && member.channel ? String(member.channel) : '';
}

/** 화면과 같다. 채널마다, 그 채널의 운영 시간 중 수신이 없는 구간. */
function collectStationGaps(entries, startMs, endMs) {
  const byStation = new Map();
  for (const cached of entries || []) {
    const station = cached && cached.station;
    if (!station) continue;
    if (!byStation.has(station)) byStation.set(station, []);
    for (const channel of cached.channels || []) byStation.get(station).push(channel);
  }
  const rows = [];
  for (const station of Array.from(byStation.keys()).sort((a, b) => a.localeCompare(b))) {
    const seen = new Set();
    for (const channel of byStation.get(station)) {
      const member = channel && channel.member;
      const key = member ? FdsnBatch.memberKey(member) : '';
      if (key && seen.has(key)) continue;
      if (key) seen.add(key);
      const operating = AvailTime.clipEpochsToRange(channel.epochs, startMs, endMs);
      const available = AvailTime.availableInsideEpochs(channel.timespans, operating);
      for (const [gapStart, gapEnd] of AvailTime.gapsInsideEpochs(available, operating)) {
        const start = formatIso(gapStart);
        const end = formatIso(gapEnd);
        if (!start || !end || gapEnd <= gapStart) continue;
        rows.push({
          station,
          channel: channelCode(member),
          start,
          end,
          seconds: Math.round((gapEnd - gapStart) / 1000),
        });
      }
    }
  }
  rows.sort(
    (a, b) => a.station.localeCompare(b.station) || a.channel.localeCompare(b.channel) || a.start.localeCompare(b.start)
  );
  return rows;
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function gapLine(row) {
  return [row.station, row.channel || '', row.start, row.end, row.seconds];
}

function gapsCsv(rows) {
  const lines = ['관측소명,채널명,공백시작시간,공백끝시간,공백기간(초)'];
  for (const row of rows) lines.push(gapLine(row).map(csvCell).join(','));
  return `\uFEFF${lines.join('\n')}\n`;
}

function groupsCsv(groups) {
  const lines = ['id,name,count'];
  for (const group of groups) {
    lines.push([group.id, group.name, group.count].map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\n')}\n`;
}

function textCell(value) {
  return value == null ? '' : String(value).replace(/[\t\r\n]/g, ' ');
}

function textTable(header, rows) {
  const lines = [header.map(textCell).join('\t')];
  for (const row of rows) lines.push(row.map(textCell).join('\t'));
  return `${lines.join('\n')}\n`;
}

function gapsText(rows) {
  return textTable(
    ['관측소명', '채널명', '공백시작시간', '공백끝시간', '공백기간(초)'],
    (rows || []).map(gapLine)
  );
}

function groupsText(groups) {
  return textTable(
    ['id', 'name', 'count'],
    (groups || []).map((group) => [group.id, group.name, group.count])
  );
}

function parseSearch(search) {
  const text = search && search.startsWith('?') ? search.slice(1) : search || '';
  return new URLSearchParams(text);
}

function readFormat(params) {
  let format = (params.get('format') || 'json').trim().toLowerCase();
  if (format === 'txt') format = 'text';
  if (format !== 'json' && format !== 'csv' && format !== 'text') {
    throw Object.assign(new Error('format은 json, csv 또는 text 입니다.'), { status: 400, code: 'BAD_FORMAT' });
  }
  return format;
}

function readProduct(params) {
  const product = (params.get('product') || '').trim().toLowerCase();
  if (product !== 'fdsn' && product !== 'gnss') {
    throw Object.assign(new Error('product는 fdsn 또는 gnss 입니다.'), { status: 400, code: 'BAD_PRODUCT' });
  }
  return product;
}

function asTimespans(spans) {
  const pairs = [];
  for (const span of spans || []) {
    if (Array.isArray(span) && span.length >= 2) pairs.push([span[0], span[1]]);
    else if (span && span.start && span.end) pairs.push([span.start, span.end]);
  }
  return pairs;
}

function locationParam(loc) {
  const normalized = FdsnBatch.normalizeLocation(loc);
  return normalized === '' ? '--' : normalized;
}

function fdsnUrl(kind, job, startIso, endIso) {
  const path = kind === 'station' ? config.stationPath : config.availabilityPath;
  const action = kind === 'station' ? 'query' : 'query';
  const url = new URL(`${config.fdsnwsTarget}/${path}/${action}`);
  if (kind === 'station') {
    url.searchParams.set('format', 'xml');
    url.searchParams.set('level', 'channel');
    url.searchParams.set('nodata', String(config.stationNodata));
  } else {
    url.searchParams.set('format', 'json');
    if (config.availabilityMerge) url.searchParams.set('merge', config.availabilityMerge);
    url.searchParams.set('start', startIso);
    url.searchParams.set('end', endIso);
  }
  url.searchParams.set('network', job.network);
  url.searchParams.set('station', job.stations.join(','));
  url.searchParams.set('location', locationParam(job.location));
  url.searchParams.set('channel', job.channels.join(','));
  return url;
}

function parseStationXml(xml) {
  if (!xml || typeof xml !== 'string') return [];
  const channels = [];
  const stack = [];
  const tag = /<\/?([A-Za-z0-9:_-]+)([^>]*)\/?>/g;
  let match;
  while ((match = tag.exec(xml))) {
    const closing = match[0].startsWith('</');
    const local = match[1].split(':').pop();
    const attrs = match[2] || '';
    if (closing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].local === local) {
          stack.splice(i, 1);
          break;
        }
      }
      continue;
    }
    const selfClosing = match[0].endsWith('/>');
    const node = { local, attrs };
    if (local === 'Channel') {
      const network = [...stack].reverse().find((item) => item.local === 'Network');
      const station = [...stack].reverse().find((item) => item.local === 'Station');
      channels.push({
        network: attr(network && network.attrs, 'code'),
        station: attr(station && station.attrs, 'code'),
        location: FdsnBatch.normalizeLocation(attr(attrs, 'locationCode')),
        channel: attr(attrs, 'code'),
        startDate: attr(attrs, 'startDate') || null,
        endDate: attr(attrs, 'endDate') || null,
      });
    }
    if (!selfClosing) stack.push(node);
  }
  return channels;
}

function attr(source, name) {
  if (!source) return '';
  const found = new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(source);
  return found ? found[1] : '';
}

function requestText(url) {
  const lib = url.protocol === 'https:' ? https : http;
  return new Promise((resolve, reject) => {
    const req = lib.request(url, { method: 'GET' }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        resolve({
          status: res.statusCode || 0,
          text: Buffer.concat(chunks).toString('utf8'),
        });
      });
    });
    req.setTimeout(config.proxyTimeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

async function fetchGnss(url) {
  const response = await requestText(typeof url === 'string' ? new URL(url) : url);
  let body = null;
  if (response.text) {
    try {
      body = JSON.parse(response.text);
    } catch {
      body = null;
    }
  }
  return { status: response.status, body };
}

async function loadFdsnEntries(members, startMs, endMs, fetchText) {
  const usable = (members || []).filter((member) => FdsnBatch.isUsableMember(member));
  const jobs = FdsnBatch.buildJobs(usable);
  const timespans = new Map();
  const epochs = new Map();
  for (const member of usable) {
    const key = FdsnBatch.memberKey(member);
    timespans.set(key, []);
    epochs.set(key, []);
  }
  const startIso = isoFromMs(startMs);
  const endIso = isoFromMs(endMs);
  let networkFailure = false;
  await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
    const wanted = new Set(job.members.map((member) => FdsnBatch.memberKey(member)));
    try {
      const availability = await fetchText(fdsnUrl('availability', job, startIso, endIso));
      if (availability.status === 204) {
        wanted.forEach((key) => timespans.set(key, []));
      } else if (availability.status >= 200 && availability.status < 300) {
        const data = availability.text ? JSON.parse(availability.text) : { datasources: [] };
        const indexed = FdsnBatch.indexDatasources(data.datasources, wanted);
        wanted.forEach((key) => timespans.set(key, asTimespans(indexed.get(key) || [])));
      } else {
        networkFailure = true;
      }
    } catch {
      networkFailure = true;
    }
    try {
      const station = await fetchText(fdsnUrl('station', job, startIso, endIso));
      if (station.status >= 200 && station.status < 300 && station.text) {
        const indexed = FdsnBatch.indexEpochs(parseStationXml(station.text), wanted);
        wanted.forEach((key) => epochs.set(key, indexed.get(key) || []));
      }
    } catch {
      networkFailure = true;
    }
  });
  if (networkFailure && jobs.length > 0 && [...timespans.values()].every((spans) => spans.length === 0)) {
    const error = new Error('FDSNWS에 연결할 수 없습니다.');
    error.status = 502;
    error.code = 'FDSN_UPSTREAM_ERROR';
    throw error;
  }
  const byStation = new Map();
  for (const member of usable) {
    const station = `${member.network}.${member.station}`;
    const key = FdsnBatch.memberKey(member);
    if (!byStation.has(station)) byStation.set(station, { station, channels: [] });
    byStation.get(station).channels.push({
      member,
      timespans: timespans.get(key) || [],
      epochs: epochs.get(key) || [],
    });
  }
  return Array.from(byStation.values());
}

function mapFdsnGroups(doc) {
  return ((doc && doc.groups) || []).map((group) => ({
    id: group.id,
    name: group.name,
    count: Array.isArray(group.members) ? group.members.length : 0,
  }));
}

function fdsnGroups(readGroups) {
  return mapFdsnGroups(readGroups());
}

function findFdsnGroup(id, readGroups) {
  const doc = readGroups();
  return ((doc && doc.groups) || []).find((group) => group.id === id) || null;
}

async function gnssGroups(fetchJson) {
  const response = await fetchJson(`${config.gnssApiUrl}/api/station-groups`);
  if (response.status < 200 || response.status >= 300 || !response.body) {
    const error = new Error('GNSS 그룹을 읽지 못했습니다.');
    error.status = response.status >= 400 && response.status < 600 ? response.status : 502;
    error.code = 'GNSS_UPSTREAM_ERROR';
    throw error;
  }
  return (response.body.groups || []).map((group) => ({
    id: group.id,
    name: group.name,
    count: Array.isArray(group.stations) ? group.stations.length : 0,
  }));
}

async function gnssGaps(params, fetchJson) {
  const query = new URLSearchParams();
  for (const key of ['year', 'period', 'start', 'end', 'sta', 'group']) {
    const value = params.get(key);
    if (value) query.set(key, value);
  }
  const response = await fetchJson(`${config.gnssApiUrl}/api/availability/gaps?${query}`);
  if (response.status < 200 || response.status >= 300 || !response.body) {
    const detail = response.body && response.body.detail ? String(response.body.detail) : 'GNSS 공백을 조회하지 못했습니다.';
    const error = new Error(detail);
    error.status = response.status >= 400 && response.status < 600 ? response.status : 502;
    error.code = 'GNSS_UPSTREAM_ERROR';
    throw error;
  }
  return { product: 'gnss', ...response.body };
}

async function fdsnGaps(params, fetchText, readGroups) {
  const year = Number(params.get('year'));
  const period = params.get('period');
  const groupId = (params.get('group') || '').trim();
  if (params.get('start') || params.get('end') || params.get('sta')) {
    throw Object.assign(new Error('지진/공중음파는 year, period, group만 사용합니다.'), {
      status: 400,
      code: 'BAD_QUERY',
    });
  }
  if (!groupId) {
    throw Object.assign(new Error('group이 필요합니다.'), { status: 400, code: 'BAD_QUERY' });
  }
  let range;
  try {
    range = periodRange(year, period);
  } catch (error) {
    throw Object.assign(error, { status: 400, code: 'BAD_QUERY' });
  }
  const group = findFdsnGroup(groupId, readGroups);
  if (!group) {
    throw Object.assign(new Error('그룹을 찾지 못했습니다.'), { status: 404, code: 'GROUP_NOT_FOUND' });
  }
  const entries = await loadFdsnEntries(group.members, range.startMs, range.endMs, fetchText);
  return {
    product: 'fdsn',
    year: range.year,
    period: range.period,
    group: group.id,
    groupName: group.name,
    start: formatIso(range.startMs),
    end: formatIso(range.endMs),
    gaps: collectStationGaps(entries, range.startMs, range.endMs),
  };
}

async function handle(req, res, pathname, search, deps = {}) {
  if (req.method === 'OPTIONS') return { status: 204, body: '', contentType: 'text/plain' };
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return errorResult(405, 'GET만 허용됩니다.', 'METHOD_NOT_ALLOWED');
  }
  const fetchJson = deps.fetchJson || fetchGnss;
  const fetchText = deps.fetchText || requestText;
  const readGroups = deps.readGroups || (() => stationGroups.readGroupsSync());
  try {
    const params = parseSearch(search);
    const product = readProduct(params);
    const format = readFormat(params);
    if (pathname === '/api/groups') {
      const groups = product === 'gnss' ? await gnssGroups(fetchJson) : fdsnGroups(readGroups);
      if (format === 'csv') return { status: 200, body: groupsCsv(groups), contentType: 'text/csv; charset=utf-8' };
      if (format === 'text') {
        return { status: 200, body: groupsText(groups), contentType: 'text/plain; charset=utf-8' };
      }
      return { status: 200, body: JSON.stringify({ product, groups }), contentType: 'application/json; charset=utf-8' };
    }
    if (pathname === '/api/gaps') {
      const payload = product === 'gnss' ? await gnssGaps(params, fetchJson) : await fdsnGaps(params, fetchText, readGroups);
      if (format === 'csv') return { status: 200, body: gapsCsv(payload.gaps || []), contentType: 'text/csv; charset=utf-8' };
      if (format === 'text') {
        return { status: 200, body: gapsText(payload.gaps || []), contentType: 'text/plain; charset=utf-8' };
      }
      return { status: 200, body: JSON.stringify(payload), contentType: 'application/json; charset=utf-8' };
    }
    return errorResult(404, '요청한 리소스가 없습니다.', 'NOT_FOUND');
  } catch (error) {
    const status = error.status >= 400 && error.status < 600 ? error.status : 500;
    return errorResult(status, error.message || '공백을 조회하지 못했습니다.', error.code || 'GAP_QUERY_ERROR');
  }
}

function errorResult(status, message, code) {
  return {
    status,
    body: JSON.stringify({ status, message, code }),
    contentType: 'application/json; charset=utf-8',
  };
}

module.exports = {
  handle,
  periodRange,
  formatIso,
  collectStationGaps,
  gapsCsv,
  groupsCsv,
  gapsText,
  groupsText,
  parseStationXml,
  loadFdsnEntries,
};
