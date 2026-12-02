/**
 * 수신율 표, 차트, 타임라인, 채널 최종 표.
 * 지진/공중음파와 GNSS가 같은 /api/rates 를 쓴다.
 */
const config = require('./config');
const gapApi = require('./gap-api');
const chartImage = require('./chart-image');
const { parseTime } = require('./timeutil');
const { readLang, say, columnText, localizeTitle } = require('./api-text');
const FdsnBatch = require('../public/js/fdsn-batch.js');
require('../public/js/core/time.js');

const AvailTime = global.AvailTime;
const MAX_GROUP_FANOUT = 8;
const MAX_UPSTREAM_BYTES = 8 * 1024 * 1024;

function bad(message, status, code) {
  const error = new Error(message);
  error.status = status;
  error.code = code;
  return error;
}

function parseSearch(search) {
  const text = search && search.startsWith('?') ? search.slice(1) : search || '';
  return new URLSearchParams(text);
}

function readProduct(params) {
  const product = (params.get('product') || '').trim().toLowerCase();
  if (product !== 'fdsn' && product !== 'gnss') {
    throw bad(say(readLang(params), 'product'), 400, 'BAD_PRODUCT');
  }
  return product;
}

function readFormat(params, allowed, fallback) {
  let format = (params.get('format') || fallback).trim().toLowerCase();
  if (format === 'txt') format = 'text';
  if (!allowed.includes(format)) {
    throw bad(say(readLang(params), 'format', { list: allowed.join(', ') }), 400, 'BAD_FORMAT');
  }
  return format;
}

function textCell(value) {
  return value == null ? '' : String(value).replace(/[\t\r\n]/g, ' ');
}

function textTable(rows) {
  return `${rows.map((row) => row.map(textCell).join('\t')).join('\n')}\n`;
}

function roundRate(value) {
  if (value == null || !Number.isFinite(Number(value))) return null;
  return AvailTime.roundRatePercent(Number(value));
}

function plainTime(value) {
  return String(value || '')
    .replace(/\.\d{3}Z$/, '')
    .replace(/Z$/, '')
    .replace(/\+00:00$/, '');
}

function parseInstant(value) {
  const text = String(value || '').trim();
  if (!text) return NaN;
  const withZone = /(?:Z|[+-]\d{2}:\d{2})$/.test(text) ? text : `${text}Z`;
  return Date.parse(withZone);
}

function csvCell(value) {
  const text = value == null ? '' : String(value);
  if (/[",\n\r]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

function xmlEscape(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function excelCell(value, type) {
  if (type === 'Number' && (value === '' || value == null || !Number.isFinite(Number(value)))) {
    return '<Cell><Data ss:Type="String"></Data></Cell>';
  }
  if (type === 'Number') {
    return `<Cell ss:StyleID="Rate"><Data ss:Type="Number">${Number(value).toFixed(2)}</Data></Cell>`;
  }
  return `<Cell><Data ss:Type="String">${xmlEscape(value)}</Data></Cell>`;
}

function sheetNameSafe(name) {
  const cleaned = String(name || 'Sheet')
    .replace(/[\\/*?:[\]]/g, '_')
    .slice(0, 31);
  return cleaned || 'Sheet';
}

function workbook(sheets) {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<?mso-application progid="Excel.Sheet"?>\n` +
    `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
    `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
    `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
    `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
    `<Styles>` +
    `<Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Bottom"/></Style>` +
    `<Style ss:ID="Rate"><NumberFormat ss:Format="0.00"/></Style>` +
    `</Styles>` +
    sheets.join('') +
    `</Workbook>`
  );
}

function worksheet(name, rows) {
  return `<Worksheet ss:Name="${xmlEscape(sheetNameSafe(name))}"><Table>${rows}</Table></Worksheet>`;
}

function rateText(value) {
  return value == null ? '' : Number(value).toFixed(2);
}

function groupIds(params) {
  const ids = (params.get('group') || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  if (ids.length > MAX_GROUP_FANOUT) {
    throw bad(say(readLang(params), 'groupLimit', { max: MAX_GROUP_FANOUT }), 400, 'BAD_QUERY');
  }
  return ids;
}

function usesRange(params) {
  return Boolean((params.get('start') || '').trim() || (params.get('end') || '').trim());
}

function assertWindowStyle(product, params) {
  const ranged = usesRange(params);
  const periodic = Boolean((params.get('year') || '').trim() || (params.get('period') || '').trim());
  const sta = (params.get('sta') || '').trim();
  const groups = groupIds(params);
  if (product === 'fdsn') {
    const lang = readLang(params);
    if (ranged || sta) throw bad(say(lang, 'fdsnWindow'), 400, 'BAD_QUERY');
    if (!periodic || !(params.get('year') || '').trim() || !(params.get('period') || '').trim()) {
      throw bad(say(lang, 'needYearPeriod'), 400, 'BAD_QUERY');
    }
    if (!groups.length) throw bad(say(lang, 'needGroup'), 400, 'BAD_QUERY');
    return;
  }
  const lang = readLang(params);
  if (ranged && periodic) throw bad(say(lang, 'oneWindow'), 400, 'BAD_QUERY');
  if (groups.length && sta) throw bad(say(lang, 'oneTarget'), 400, 'BAD_QUERY');
  if (!groups.length && !sta) throw bad(say(lang, 'needTarget'), 400, 'BAD_QUERY');
  if (ranged && (!(params.get('start') || '').trim() || !(params.get('end') || '').trim())) {
    throw bad(say(lang, 'needStartEnd'), 400, 'BAD_QUERY');
  }
  if (!ranged && (!(params.get('year') || '').trim() || !(params.get('period') || '').trim())) {
    throw bad(say(lang, 'needWindow'), 400, 'BAD_QUERY');
  }
}

function fdsnColumns(range) {
  const months =
    range.period === 'all'
      ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]
      : [0, 1, 2].map((offset) => (Number(range.period) - 1) * 3 + 1 + offset);
  const lang = range.lang || 'en';
  const columns = months.map((month) => {
    const column = {
      month,
      startMs: Date.UTC(range.year, month - 1, 1),
      endMs: Date.UTC(range.year, month, 1),
    };
    column.label = columnText(column, lang);
    return column;
  });
  const periodColumn = {
    kind: range.period === 'all' ? 'all' : 'quarter',
    label: range.period === 'all' ? '' : `Q${range.period}`,
    month: null,
    startMs: range.startMs,
    endMs: range.endMs,
  };
  periodColumn.label = columnText(periodColumn, lang);
  columns.push(periodColumn);
  return columns;
}

function avg(values) {
  const nums = values.filter((value) => value != null && Number.isFinite(value));
  if (!nums.length) return null;
  return AvailTime.roundRatePercent(nums.reduce((sum, value) => sum + value, 0) / nums.length);
}

function rateForTimespans(timespans, epochs, startMs, endMs) {
  const operating = AvailTime.clipEpochsToRange(epochs, startMs, endMs);
  const total = AvailTime.totalMs(operating);
  if (total <= 0) return null;
  const available = AvailTime.availableInsideEpochs(timespans, operating);
  let rate = (AvailTime.totalMs(available) / total) * 100;
  if (!Number.isFinite(rate)) rate = 0;
  rate = Math.min(100, Math.max(0, rate));
  return AvailTime.roundRatePercent(rate);
}

function fdsnTableFromEntries(groups, entriesByGroup, columns) {
  return groups.map((group) => {
    const entries = entriesByGroup.get(group.id) || [];
    const byStation = new Map();
    for (const entry of entries) {
      byStation.set(entry.station, entry);
    }
    const stations = Array.from(byStation.values())
      .map((entry) => {
        const channelRates = columns.map((column) =>
          (entry.channels || []).map((channel) =>
            rateForTimespans(channel.timespans, channel.epochs, column.startMs, column.endMs)
          )
        );
        return {
          station: entry.station,
          cells: channelRates.map((rates) => avg(rates)),
          channels: entry.channels || [],
        };
      })
      .sort((a, b) => a.station.localeCompare(b.station));
    const average = columns.map((_, index) => avg(stations.map((station) => station.cells[index])));
    return {
      id: group.id,
      name: group.name,
      groupAverage: average.length ? average[average.length - 1] : null,
      average,
      stations,
    };
  });
}

async function loadFdsnGroups(params, fetchText, readGroups) {
  let range;
  try {
    range = gapApi.periodRange(Number(params.get('year')), params.get('period'), readLang(params));
  } catch (error) {
    throw bad(error.message, 400, 'BAD_QUERY');
  }
  range.lang = readLang(params);
  const ids = groupIds(params);
  const doc = readGroups();
  const groups = ids.map((id) => {
    const found = ((doc && doc.groups) || []).find((group) => group.id === id);
    if (!found) throw bad(say(range.lang, 'groupMissing'), 404, 'GROUP_NOT_FOUND');
    return found;
  });
  const entriesByGroup = new Map();
  for (const group of groups) {
    const entries = await gapApi.loadFdsnEntries(group.members, range.startMs, range.endMs, fetchText, range.lang);
    entriesByGroup.set(group.id, entries);
  }
  const columns = fdsnColumns(range);
  return {
    product: 'fdsn',
    year: range.year,
    period: range.period,
    start: gapApi.formatIso(range.startMs),
    end: gapApi.formatIso(range.endMs),
    columns,
    groups: fdsnTableFromEntries(groups, entriesByGroup, columns),
    lang: range.lang,
  };
}

async function fetchGnssOne(params, fetchJson, groupId) {
  const query = new URLSearchParams();
  if (usesRange(params)) {
    query.set('start', params.get('start'));
    query.set('end', params.get('end'));
    if (!groupId && params.get('sta')) query.set('sta', params.get('sta'));
  } else {
    query.set('year', params.get('year'));
    query.set('period', params.get('period'));
  }
  if (groupId) query.set('group', groupId);
  else if ((params.get('sta') || '').trim()) query.set('sta', params.get('sta'));
  const response = await fetchJson(`http://127.0.0.1/api/availability/rates?${query}`);
  if (!response || response.status < 200 || response.status >= 300 || !response.body) {
    const detail =
      response && response.body && response.body.detail
        ? String(response.body.detail)
        : say(readLang(params), 'gnssRates');
    throw bad(detail, response && response.status >= 400 && response.status < 600 ? response.status : 502, 'GNSS_UPSTREAM_ERROR');
  }
  return response.body;
}

function gnssColumns(body, lang) {
  const ranges = Array.isArray(body.columnRanges) ? body.columnRanges : [];
  return (body.columns || []).map((label, index) => {
    const range = ranges[index] || {};
    const column = {
      label,
      kind: label === '전체' || label === 'All' ? 'all' : '',
      month: /^\d+월$/.test(label) ? Number(label.replace('월', '')) : null,
      startMs: parseInstant(range.start),
      endMs: parseInstant(range.end),
    };
    column.label = columnText(column, lang);
    return column;
  });
}

function publishGnssGroup(body) {
  const stations = (body.stations || []).map((station) => ({
    station: station.station,
    cells: (station.cells || []).map(roundRate),
    timespans: station.timespans || [],
  }));
  const average = (body.average || []).map(roundRate);
  return {
    id: body.group,
    name: body.groupName || body.group || (body.sta || ''),
    groupAverage: roundRate(body.groupAverage),
    average,
    stations,
  };
}

async function loadGnss(params, fetchJson) {
  const ids = groupIds(params);
  const bodies = ids.length
    ? await Promise.all(ids.map((id) => fetchGnssOne(params, fetchJson, id)))
    : [await fetchGnssOne(params, fetchJson, '')];
  const first = bodies[0];
  const lang = readLang(params);
  return {
    product: 'gnss',
    year: first.year == null ? null : first.year,
    period: first.period || null,
    start: plainTime(first.start),
    end: plainTime(first.end),
    periodTitle: localizeTitle(first.periodTitle || '', lang),
    columns: gnssColumns(first, lang),
    groups: bodies.map(publishGnssGroup),
    lang,
  };
}

async function loadTable(params, deps) {
  const product = readProduct(params);
  assertWindowStyle(product, params);
  if (product === 'fdsn') return loadFdsnGroups(params, deps.fetchText, deps.readGroups);
  return loadGnss(params, deps.fetchJson);
}

function publicTable(table) {
  return {
    product: table.product,
    year: table.year,
    period: table.period,
    start: table.start,
    end: table.end,
    columns: table.columns.map((column) => column.label),
    groups: table.groups.map((group) => ({
      id: group.id,
      name: group.name,
      groupAverage: group.groupAverage,
      average: group.average,
      stations: group.stations.map((station) => ({
        station: station.station,
        cells: station.cells,
      })),
    })),
  };
}

function ratesCsv(table) {
  const lang = table.lang || 'en';
  const labels = table.columns.map((column) => column.label);
  const lines = [[say(lang, 'group'), say(lang, 'station'), ...labels].map(csvCell).join(',')];
  for (const group of table.groups) {
    if (group.stations.length) {
      lines.push([group.name, say(lang, 'average'), ...group.average.map(rateText)].map(csvCell).join(','));
    }
    for (const station of group.stations) {
      lines.push([group.name, station.station, ...station.cells.map(rateText)].map(csvCell).join(','));
    }
  }
  return `\uFEFF${lines.join('\n')}\n`;
}

function ratesText(table) {
  const lang = table.lang || 'en';
  const labels = table.columns.map((column) => column.label);
  const rows = [[say(lang, 'group'), say(lang, 'station'), ...labels]];
  for (const group of table.groups) {
    if (group.stations.length) rows.push([group.name, say(lang, 'average'), ...group.average.map(rateText)]);
    for (const station of group.stations) rows.push([group.name, station.station, ...station.cells.map(rateText)]);
  }
  return textTable(rows);
}

function timelineText(payload) {
  const rows = [['label', 'kind', 'start', 'end']];
  for (const kind of ['complete', 'partial', 'gap']) {
    for (const item of payload[kind] || []) rows.push([item.label || '', kind, item.start, item.end]);
  }
  return textTable(rows);
}

function rateRow(values) {
  return values.map((value) => excelCell(value, 'Number')).join('');
}

function fdsnWorkbook(table) {
  const lang = table.lang || 'en';
  const labels = table.columns.map((column) => column.label);
  const periodLabel = labels[labels.length - 1];
  const summaryHeader =
    excelCell(say(lang, 'group'), 'String') +
    excelCell(say(lang, 'station'), 'String') +
    labels.map((label) => excelCell(label, 'String')).join('');
  const summaryRows = [];
  for (const group of table.groups) {
    if (group.stations.length) {
      summaryRows.push(
        `<Row>${excelCell(group.name, 'String')}${excelCell(say(lang, 'average'), 'String')}${rateRow(group.average)}</Row>`
      );
    }
    for (const station of group.stations) {
      summaryRows.push(
        `<Row>${excelCell(group.name, 'String')}${excelCell(station.station, 'String')}${rateRow(station.cells)}</Row>`
      );
    }
  }
  const summary =
    `<Row>${excelCell(say(lang, 'rateTitle', { year: table.year, period: periodLabel }), 'String')}</Row><Row></Row>` +
    `<Row>${summaryHeader}</Row>${summaryRows.join('')}`;
  const sheets = [worksheet(say(lang, 'summary'), summary)];
  for (const group of table.groups) {
    const header = excelCell(say(lang, 'station'), 'String') + labels.map((label) => excelCell(label, 'String')).join('');
    const average = group.stations.length
      ? `<Row>${excelCell(say(lang, 'average'), 'String')}${rateRow(group.average)}</Row>`
      : '';
    const data = group.stations
      .map((station) => `<Row>${excelCell(station.station, 'String')}${rateRow(station.cells)}</Row>`)
      .join('');
    const meta =
      `<Row>${excelCell(say(lang, 'yearMeta', { year: table.year }), 'String')}</Row>` +
      `<Row>${excelCell(say(lang, 'periodMeta', { period: periodLabel }), 'String')}</Row>` +
      `<Row>${excelCell(say(lang, 'groupMeta', { name: group.name }), 'String')}</Row><Row></Row>` +
      `<Row>${header}</Row>${average}${data}`;
    sheets.push(worksheet(group.name, meta));
  }
  return workbook(sheets);
}

function gnssWorkbook(table) {
  const lang = table.lang || 'en';
  const labels = table.columns.map((column) => column.label);
  const sheets = table.groups.map((group, index) => {
    const title = table.periodTitle
      ? `${table.periodTitle}${group.name ? ` (${group.name})` : ''}`
      : group.name || say(lang, 'sheetRate');
    const header = excelCell(say(lang, 'station'), 'String') + labels.map((label) => excelCell(label, 'String')).join('');
    const average = `<Row>${excelCell(say(lang, 'average'), 'String')}${rateRow(group.average)}</Row>`;
    const data = group.stations
      .map((station) => `<Row>${excelCell(station.station, 'String')}${rateRow(station.cells)}</Row>`)
      .join('');
    const rows =
      `<Row>${excelCell(title, 'String')}</Row><Row></Row><Row>${header}</Row>${average}${data}`;
    const name = table.groups.length === 1 ? say(lang, 'sheetRate') : group.name || `${say(lang, 'sheetRate')}${index + 1}`;
    return worksheet(name, rows);
  });
  return workbook(sheets);
}

function periodFilePart(table) {
  const lang = table.lang || 'en';
  const period = table.period === 'all' ? say(lang, 'all') : table.period ? `Q${table.period}` : say(lang, 'rangeWord');
  return `${table.year || say(lang, 'periodWord')}_${period}`;
}

function fileName(table, ext) {
  const lang = table.lang || 'en';
  const prefix = table.product === 'gnss' ? say(lang, 'fileGnss') : say(lang, 'fileQuarter');
  return `${prefix}_${periodFilePart(table)}.${ext}`;
}

function chartFileName(table, ext) {
  return `${say(table.lang || 'en', 'fileChart')}_${periodFilePart(table)}.${ext}`;
}

function disposition(filename, inline) {
  const ascii = filename.replace(/[^\x20-\x7E]/g, '_');
  const kind = inline ? 'inline' : 'attachment';
  return `${kind}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}

function oneGroup(table, label) {
  if (table.groups.length !== 1) throw bad(say(table.lang || 'en', 'oneGroup', { name: label }), 400, 'BAD_QUERY');
  return table.groups[0];
}

function axisOption(params, name, fallback) {
  const raw = params.get(name);
  if (raw == null || raw === '') return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) throw bad(say(readLang(params), 'mustNumber', { name }), 400, 'BAD_QUERY');
  return value;
}

function defaultLegend(label, lang) {
  if (!label) return say(lang, 'sheetRate');
  return say(lang, 'legend', { label });
}

function columnForScope(table, params) {
  const lang = table.lang || readLang(params);
  const scope = (params.get('scope') || '').trim().toLowerCase();
  if (scope !== 'month' && scope !== 'period') throw bad(say(lang, 'scope'), 400, 'BAD_QUERY');
  if (scope === 'period') return table.columns[table.columns.length - 1];
  const month = Number(params.get('month'));
  if (!Number.isInteger(month) || month < 1 || month > 12) throw bad(say(lang, 'monthRange'), 400, 'BAD_QUERY');
  const found = table.columns.filter((column) => column.month === month);
  if (found.length !== 1) throw bad(say(lang, 'monthMissing'), 400, 'BAD_QUERY');
  return found[0];
}

function interval(startMs, endMs) {
  return { start: gapApi.formatIso(startMs), end: gapApi.formatIso(endMs) };
}

function fdsnLanes(group, stationName, startMs, endMs, lang) {
  const stations = stationName
    ? group.stations.filter((station) => station.station === stationName)
    : group.stations;
  if (stationName && !stations.length) throw bad(say(lang || 'en', 'stationMissing'), 404, 'NOT_FOUND');
  const lanes = [];
  for (const station of stations) {
    for (const channel of station.channels || []) {
      const member = channel.member || {};
      const label =
        AvailTime.nslcLabel(member.network, member.station, member.location, member.channel) || station.station;
      const operating = AvailTime.clipEpochsToRange(channel.epochs, startMs, endMs);
      const available = AvailTime.availableInsideEpochs(channel.timespans, operating);
      const gaps = AvailTime.gapsInsideEpochs(available, operating);
      lanes.push({
        label,
        segments: [
          ...available.map(([start, end]) => ({ startMs: start, endMs: end, kind: 'complete' })),
          ...gaps.map(([start, end]) => ({ startMs: start, endMs: end, kind: 'gap' })),
        ],
      });
    }
  }
  return lanes;
}

function gnssLanes(group, stationName, startMs, endMs, lang) {
  const stations = stationName
    ? group.stations.filter((station) => station.station === stationName)
    : group.stations;
  if (stationName && !stations.length) throw bad(say(lang || 'en', 'stationMissing'), 404, 'NOT_FOUND');
  return stations.map((station) => {
    const covered = [];
    const segments = [];
    for (const span of station.timespans || []) {
      if (span.value === 0 || span.value === 0.0) continue;
      const spanStart = parseInstant(span.start);
      const spanEnd = parseInstant(span.end);
      const left = Math.max(spanStart, startMs);
      const right = Math.min(spanEnd, endMs);
      if (!(right > left)) continue;
      covered.push([left, right]);
      segments.push({
        startMs: left,
        endMs: right,
        kind: span.quality === 'P' ? 'partial' : 'complete',
      });
    }
    let cursor = startMs;
    covered.sort((a, b) => a[0] - b[0]);
    for (const [start, end] of covered) {
      if (start > cursor) segments.push({ startMs: cursor, endMs: start, kind: 'gap' });
      cursor = Math.max(cursor, end);
    }
    if (cursor < endMs) segments.push({ startMs: cursor, endMs: endMs, kind: 'gap' });
    return { label: station.station, segments };
  });
}

function timelinePayload(table, group, column, params) {
  const station = (params.get('station') || '').trim();
  const lanes =
    table.product === 'fdsn'
      ? fdsnLanes(group, station, column.startMs, column.endMs, table.lang)
      : gnssLanes(group, station, column.startMs, column.endMs, table.lang);
  const complete = [];
  const partial = [];
  const gap = [];
  for (const lane of lanes) {
    for (const segment of lane.segments) {
      const item = { label: lane.label, ...interval(segment.startMs, segment.endMs) };
      if (segment.kind === 'complete') complete.push(item);
      else if (segment.kind === 'partial') partial.push(item);
      else gap.push(item);
    }
  }
  const sortItems = (items) =>
    items.sort((a, b) => a.label.localeCompare(b.label) || a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
  return {
    payload: {
      product: table.product,
      year: table.year,
      period: table.period,
      group: group.id,
      groupName: group.name,
      station: station || null,
      scope: (params.get('scope') || '').trim().toLowerCase(),
      month: column.month,
      start: gapApi.formatIso(column.startMs),
      end: gapApi.formatIso(column.endMs),
      complete: sortItems(complete),
      partial: sortItems(partial),
      gap: sortItems(gap),
    },
    lanes,
    startMs: column.startMs,
    endMs: column.endMs,
  };
}

function channelWindow(start, end, lang) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(start) && /^\d{4}-\d{2}-\d{2}$/.test(end)) {
    const range = AvailTime.utcDayRangeMs(start, end);
    if (!Number.isFinite(range.startMs) || !(range.endMs > range.startMs)) {
      throw bad(say(lang, 'badRange'), 400, 'BAD_QUERY');
    }
    return range;
  }
  const startMs = parseInstant(start);
  const endMs = parseInstant(end);
  if (!Number.isFinite(startMs) || !(endMs > startMs)) throw bad(say(lang, 'badRange'), 400, 'BAD_QUERY');
  return { startMs, endMs };
}

function channelUrl(kind, query, startIso, endIso) {
  const path = kind === 'station' ? config.stationPath : config.availabilityPath;
  const url = new URL(`${config.fdsnwsTarget}/${path}/query`);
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
  url.searchParams.set('network', query.network);
  url.searchParams.set('station', query.station);
  url.searchParams.set('location', query.location);
  url.searchParams.set('channel', query.channel);
  return url;
}

function channelLocation(params) {
  const raw = params.get('location');
  if (raw == null || raw.trim() === '') return '*';
  return raw.trim();
}

function memberMatches(member, filters) {
  if (filters.network && String(member.network) !== filters.network) return false;
  if (filters.station && String(member.station) !== filters.station) return false;
  if (filters.channel && String(member.channel) !== filters.channel) return false;
  if (filters.location !== '*') {
    const want = AvailTime.normalizeLocation(filters.location);
    const got = AvailTime.normalizeLocation(member.location);
    if (got !== want) return false;
  }
  return true;
}

function channelRate(epochs, timespans, range) {
  const operating = AvailTime.clipEpochsToRange(epochs, range.startMs, range.endMs);
  const available = AvailTime.availableInsideEpochs(timespans, operating);
  const availableMs = AvailTime.totalMs(available);
  const total = AvailTime.totalMs(operating);
  let rate = total > 0 ? (availableMs / total) * 100 : 0;
  if (!Number.isFinite(rate)) rate = 0;
  rate = AvailTime.roundRatePercent(Math.min(100, Math.max(0, rate)));
  return {
    rate: rate == null ? 0 : rate,
    availableHours: Math.round((availableMs / 3600000) * 100) / 100,
  };
}

function rowsFromEntries(entries, range) {
  const channels = [];
  for (const entry of entries || []) {
    for (const channel of entry.channels || []) {
      const member = channel.member || {};
      const numbers = channelRate(channel.epochs, channel.timespans, range);
      channels.push({
        channel: AvailTime.nslcLabel(member.network, member.station, member.location, member.channel),
        rate: numbers.rate,
        availableHours: numbers.availableHours,
      });
    }
  }
  channels.sort((a, b) => a.channel.localeCompare(b.channel));
  return channels;
}

async function loadChannels(params, fetchText, readGroups) {
  const product = readProduct(params);
  const lang = readLang(params);
  if (product !== 'fdsn') throw bad(say(lang, 'channelsProduct'), 400, 'BAD_QUERY');
  const start = (params.get('start') || '').trim();
  const end = (params.get('end') || '').trim();
  if (!start || !end) throw bad(say(lang, 'needStartEnd'), 400, 'BAD_QUERY');
  const network = (params.get('network') || '').trim();
  const station = (params.get('station') || '').trim();
  const channel = (params.get('channel') || '').trim();
  const location = channelLocation(params);
  const ids = groupIds(params);
  if (!ids.length && !network) throw bad(say(lang, 'channelsTarget'), 400, 'BAD_QUERY');
  if (ids.length > 1) throw bad(say(lang, 'channelsOneGroup'), 400, 'BAD_QUERY');
  const range = channelWindow(start, end, lang);
  if (ids.length === 1) {
    const doc = readGroups();
    const found = ((doc && doc.groups) || []).find((group) => group.id === ids[0]);
    if (!found) throw bad(say(lang, 'groupMissing'), 404, 'GROUP_NOT_FOUND');
    const members = (found.members || []).filter((member) =>
      memberMatches(member, { network, station, channel, location })
    );
    const entries = await gapApi.loadFdsnEntries(members, range.startMs, range.endMs, fetchText, lang);
    return {
      product: 'fdsn',
      start: gapApi.formatIso(range.startMs),
      end: gapApi.formatIso(range.endMs),
      channels: rowsFromEntries(entries, range),
    };
  }
  const query = {
    network,
    station: station || '*',
    channel: channel || '*',
    location,
  };
  const startIso = new Date(range.startMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  const endIso = new Date(range.endMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
  let availability;
  let stationXml;
  try {
    availability = await fetchText(channelUrl('availability', query, startIso, endIso));
    stationXml = await fetchText(channelUrl('station', query, startIso, endIso));
  } catch {
    throw bad(say(readLang(params), 'fdsnDown'), 502, 'FDSN_UPSTREAM_ERROR');
  }
  if (!availability || (availability.status !== 204 && (availability.status < 200 || availability.status >= 300))) {
    throw bad(say(readLang(params), 'fdsnDown'), 502, 'FDSN_UPSTREAM_ERROR');
  }
  let datasources = [];
  if (availability.status !== 204 && availability.text) {
    try {
      datasources = JSON.parse(availability.text).datasources || [];
    } catch {
      throw bad(say(readLang(params), 'fdsnRead'), 502, 'FDSN_UPSTREAM_ERROR');
    }
  }
  const epochs = new Map();
  if (stationXml && stationXml.status >= 200 && stationXml.status < 300 && stationXml.text) {
    const indexed = FdsnBatch.indexEpochs(gapApi.parseStationXml(stationXml.text));
    indexed.forEach((value, key) => epochs.set(key, value));
  }
  const spans = FdsnBatch.indexDatasources(datasources);
  const keys = new Set([...spans.keys(), ...epochs.keys()]);
  const channels = Array.from(keys)
    .map((key) => {
      const [networkCode, stationCode, locationCode, channelCode] = key.split('|');
      const epochList = epochs.get(key) || [];
      const timespans = spans.get(key) || [];
      const operating = AvailTime.clipEpochsToRange(epochList, range.startMs, range.endMs);
      const available = AvailTime.availableInsideEpochs(timespans, operating);
      const availableMs = AvailTime.totalMs(available);
      const total = AvailTime.totalMs(operating);
      let rate = total > 0 ? (availableMs / total) * 100 : 0;
      if (!Number.isFinite(rate)) rate = 0;
      rate = AvailTime.roundRatePercent(Math.min(100, Math.max(0, rate)));
      const availableHours = Math.round((availableMs / 3600000) * 100) / 100;
      return {
        channel: AvailTime.nslcLabel(networkCode, stationCode, locationCode, channelCode),
        rate: rate == null ? 0 : rate,
        availableHours,
      };
    })
    .sort((a, b) => a.channel.localeCompare(b.channel));
  return {
    product: 'fdsn',
    start: gapApi.formatIso(range.startMs),
    end: gapApi.formatIso(range.endMs),
    channels,
  };
}

function channelsCsv(payload) {
  const lines = ['channel,rate,availableHours'];
  for (const row of payload.channels) {
    lines.push([row.channel, rateText(row.rate), rateText(row.availableHours)].map(csvCell).join(','));
  }
  return `\uFEFF${lines.join('\n')}\n`;
}

function channelsText(payload) {
  const rows = [['channel', 'rate', 'availableHours']];
  for (const row of payload.channels) rows.push([row.channel, rateText(row.rate), rateText(row.availableHours)]);
  return textTable(rows);
}

function errorResult(status, message, code) {
  return {
    status,
    body: JSON.stringify({ status, message, code }),
    contentType: 'application/json; charset=utf-8',
  };
}

function jsonResult(payload) {
  return {
    status: 200,
    body: JSON.stringify(payload),
    contentType: 'application/json; charset=utf-8',
  };
}

async function handle(req, res, pathname, search, deps = {}) {
  if (req.method === 'OPTIONS') return { status: 204, body: '', contentType: 'text/plain' };
  if (req.method !== 'GET' && req.method !== 'HEAD') return errorResult(405, say('en', 'method'), 'METHOD_NOT_ALLOWED');
  const used = {
    fetchText: deps.fetchText || requestText,
    fetchJson: deps.fetchJson || gapApiFetchJson,
    readGroups: deps.readGroups || (() => require('./groups').readGroupsSync()),
  };
  try {
    const params = parseSearch(search);
    if (pathname === '/api/rates/channels') {
      const format = readFormat(params, ['json', 'csv', 'text'], 'json');
      const lang = readLang(params);
      const payload = await loadChannels(params, used.fetchText, used.readGroups);
      if (format === 'csv') {
        return {
          status: 200,
          body: channelsCsv(payload),
          contentType: 'text/csv; charset=utf-8',
          disposition: disposition(`${say(lang, 'fileChannel')}.csv`, true),
        };
      }
      if (format === 'text') {
        return {
          status: 200,
          body: channelsText(payload),
          contentType: 'text/plain; charset=utf-8',
          disposition: disposition(`${say(lang, 'fileChannel')}.txt`, true),
        };
      }
      return jsonResult(payload);
    }
    if (pathname === '/api/rates/chart') {
      const format = readFormat(params, ['png', 'svg'], 'png');
      const table = await loadTable(params, used);
      const lang = table.lang || 'en';
      const group = oneGroup(table, say(lang, 'chartName'));
      const yMin = axisOption(params, 'ymin', 0);
      const yMax = axisOption(params, 'ymax', 100);
      if (!(yMax > yMin)) throw bad(say(lang, 'yOrder'), 400, 'BAD_QUERY');
      const legend = params.get('legend') == null ? defaultLegend(table.columns[table.columns.length - 1].label, lang) : params.get('legend');
      const showLabels = params.get('labels') == null ? true : !['0', 'false'].includes(params.get('labels').trim().toLowerCase());
      const image = chartImage.barChart({
        categories: group.stations.map((station) => station.station),
        values: group.stations.map((station) => station.cells[station.cells.length - 1]),
        legend,
        yTitle: say(lang, 'yAxis'),
        yMin,
        yMax,
        showLabels,
      });
      const ext = format === 'svg' ? 'svg' : 'png';
      return {
        status: 200,
        body: format === 'svg' ? image.svg : image.png,
        contentType: format === 'svg' ? 'image/svg+xml; charset=utf-8' : 'image/png',
        disposition: disposition(chartFileName(table, ext), true),
      };
    }
    if (pathname === '/api/rates/timeline') {
      const format = readFormat(params, ['json', 'text', 'png'], 'json');
      const table = await loadTable(params, used);
      const lang = table.lang || 'en';
      const group = oneGroup(table, say(lang, 'timelineName'));
      const column = columnForScope(table, params);
      const timeline = timelinePayload(table, group, column, params);
      if (format === 'png') {
        const image = chartImage.timelineChart({
          ...timeline,
          labels: {
            complete: say(lang, 'complete'),
            partial: say(lang, 'partial'),
            gap: say(lang, 'gapWord'),
          },
        });
        return {
          status: 200,
          body: image.png,
          contentType: 'image/png',
          disposition: disposition(`${say(lang, 'fileTimeline')}.png`, true),
        };
      }
      if (format === 'text') {
        return {
          status: 200,
          body: timelineText(timeline.payload),
          contentType: 'text/plain; charset=utf-8',
          disposition: disposition(`${say(lang, 'fileTimeline')}.txt`, true),
        };
      }
      return jsonResult(timeline.payload);
    }
    if (pathname === '/api/rates') {
      const format = readFormat(params, ['json', 'csv', 'text', 'xls'], 'json');
      const table = await loadTable(params, used);
      if (format === 'csv') {
        return {
          status: 200,
          body: ratesCsv(table),
          contentType: 'text/csv; charset=utf-8',
          disposition: disposition(fileName(table, 'csv'), true),
        };
      }
      if (format === 'text') {
        return {
          status: 200,
          body: ratesText(table),
          contentType: 'text/plain; charset=utf-8',
          disposition: disposition(fileName(table, 'txt'), true),
        };
      }
      if (format === 'xls') {
        const xml = table.product === 'gnss' ? gnssWorkbook(table) : fdsnWorkbook(table);
        return {
          status: 200,
          body: xml,
          contentType: 'application/vnd.ms-excel; charset=utf-8',
          disposition: disposition(fileName(table, 'xls'), false),
        };
      }
      return jsonResult(publicTable(table));
    }
    return errorResult(404, say(readLang(params), 'notFound'), 'NOT_FOUND');
  } catch (error) {
    const status = error.status >= 400 && error.status < 600 ? error.status : 500;
    let lang = 'en';
    try {
      lang = readLang(parseSearch(search));
    } catch {
      lang = 'en';
    }
    return errorResult(status, error.message || say(lang, 'ratesFail'), error.code || 'RATE_QUERY_ERROR');
  }
}

function requestText(url, options = {}) {
  const http = require('http');
  const https = require('https');
  const target = typeof url === 'string' ? new URL(url) : url;
  const lib = target.protocol === 'https:' ? https : http;
  const maxBytes = options.maxBytes || MAX_UPSTREAM_BYTES;
  return new Promise((resolve, reject) => {
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      reject(error);
    };
    const req = lib.request(target, { method: 'GET' }, (res) => {
      const chunks = [];
      let received = 0;
      res.on('data', (chunk) => {
        received += chunk.length;
        if (received > maxBytes) {
          res.destroy();
          req.destroy();
          fail(Object.assign(new Error(say('en', 'upstreamLarge')), { status: 502, code: 'UPSTREAM_TOO_LARGE' }));
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        if (settled) return;
        settled = true;
        resolve({ status: res.statusCode || 0, text: Buffer.concat(chunks).toString('utf8') });
      });
      res.on('error', fail);
    });
    req.setTimeout(config.proxyTimeoutMs, () => req.destroy(new Error('timeout')));
    req.on('error', fail);
    req.end();
  });
}

async function gapApiFetchJson(url) {
  const target = new URL(url, 'http://127.0.0.1');
  const result = await require('./api').dispatch({
    method: 'GET',
    path: target.pathname,
    search: target.search || '',
  });
  return { status: result.status, body: result.json };
}

function columnSpecs(start, end) {
  const specs = [];
  let cursor = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1));
  while (cursor < end) {
    const next = cursor.getUTCMonth() === 11
      ? new Date(Date.UTC(cursor.getUTCFullYear() + 1, 0, 1))
      : new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 1));
    const colStart = cursor > start ? cursor : start;
    const colEnd = next < end ? next : end;
    if (colEnd > colStart) specs.push({ label: `${cursor.getUTCMonth() + 1}월`, start: colStart, end: colEnd });
    cursor = next;
  }
  const period = periodLabel(start, end);
  specs.push({ label: period.label, start, end });
  return { specs, title: period.title };
}

function periodLabel(start, end) {
  const yearStart = new Date(Date.UTC(start.getUTCFullYear(), 0, 1));
  const yearEnd = new Date(Date.UTC(start.getUTCFullYear() + 1, 0, 1));
  if (start.getTime() === yearStart.getTime() && end.getTime() === yearEnd.getTime()) {
    return { label: '전체', title: '그룹 평균 연간 수신율' };
  }
  for (let quarter = 1; quarter <= 4; quarter += 1) {
    const month = (quarter - 1) * 3;
    const quarterStart = new Date(Date.UTC(start.getUTCFullYear(), month, 1));
    const quarterEnd = month === 9
      ? new Date(Date.UTC(start.getUTCFullYear() + 1, 0, 1))
      : new Date(Date.UTC(start.getUTCFullYear(), month + 3, 1));
    if (start.getTime() === quarterStart.getTime() && end.getTime() === quarterEnd.getTime()) {
      return { label: `Q${quarter}`, title: '그룹 평균 분기 수신율' };
    }
  }
  return { label: '구간', title: '그룹 평균 수신율' };
}

function storedMean(spans, start, end) {
  if (!(end > start)) return null;
  const startS = start.getTime() / 1000;
  const endS = end.getTime() / 1000;
  let total = 0;
  for (const span of spans) {
    if (span.value == null) continue;
    const spanStart = parseTime(span.start).getTime() / 1000;
    const spanEnd = parseTime(span.end).getTime() / 1000;
    const overlap = Math.max(0, Math.min(spanEnd, endS) - Math.max(spanStart, startS));
    if (overlap <= 0) continue;
    total += span.value * overlap;
  }
  return total / (endS - startS);
}

function meanOf(values) {
  const present = values.filter((value) => value != null);
  if (!present.length) return null;
  return present.reduce((sum, value) => sum + value, 0) / present.length;
}

function buildRateTable(rows, start, end) {
  const { specs, title } = columnSpecs(start, end);
  const ordered = rows.slice().sort((a, b) => (a.station < b.station ? -1 : a.station > b.station ? 1 : 0));
  const cells = ordered.map((row) => specs.map((spec) => storedMean(row.timespans, spec.start, spec.end)));
  const average = specs.map((_, index) => meanOf(cells.map((row) => row[index])));
  return {
    columns: specs.map((spec) => spec.label),
    columnRanges: specs.map((spec) => ({ label: spec.label, start: spec.start, end: spec.end })),
    periodTitle: title,
    stations: ordered,
    cells,
    average,
    groupAverage: average.length ? average[average.length - 1] : null,
  };
}

module.exports = {
  handle,
  publicTable,
  ratesCsv,
  fdsnColumns,
  requestText,
  columnSpecs,
  periodLabel,
  storedMean,
  buildRateTable,
  MAX_GROUP_FANOUT,
  MAX_UPSTREAM_BYTES,
};
