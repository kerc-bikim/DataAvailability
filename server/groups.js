/**
 * 관측소 그룹. 저장소는 data/app.db 입니다.
 * 지진은 groups.fdsn(채널 목록), GNSS는 groups.gnss(관측소 코드)입니다.
 */
const path = require('path');
const config = require('./config');

const MAX_GROUPS = 50;
const MAX_NAME_LEN = 80;
const MAX_MEMBERS_PER_GROUP = 5000;
const GNSS_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const GNSS_STATION_RE = /^[A-Za-z0-9_-]{1,32}$/;

function defaultDocument() {
  return {
    groups: [
      { id: 'kg1', name: 'KG1그룹', members: [] },
      { id: 'infrasound', name: 'Infrasound 그룹', members: [] },
    ],
  };
}

function groupsFilePath() {
  return path.resolve(process.cwd(), config.stationGroupsPath);
}

function store() {
  return require('./app-db');
}

function normalizeLocation(loc) {
  const raw = loc == null ? '' : String(loc).trim();
  if (raw === '' || raw === '--') return '--';
  return raw;
}

function normalizeMember(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const network = String(raw.network || '').trim();
  const station = String(raw.station || '').trim();
  const channel = String(raw.channel || '').trim();
  if (!network || !station || !channel) return null;
  return {
    network,
    station,
    location: normalizeLocation(raw.location),
    channel,
  };
}

function memberKey(m) {
  return [m.network, m.station, m.location, m.channel].join('|');
}

function sanitizeId(id) {
  const s = String(id || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  return s;
}

function sanitizeName(name) {
  const s = String(name == null ? '' : name).trim().slice(0, MAX_NAME_LEN);
  return s;
}

/**
 * 지진 채널 그룹. id·name·members 정규화, 중복 id 제거
 */
function normalizeFdsnDocument(input) {
  const incoming = input && Array.isArray(input.groups) ? input.groups : [];
  const seenIds = new Set();
  const groups = [];

  for (const g of incoming) {
    if (groups.length >= MAX_GROUPS) break;
    if (!g || typeof g !== 'object') continue;
    let id = sanitizeId(g.id);
    if (!id) {
      id = `g_${Date.now().toString(36)}_${groups.length}`;
    }
    if (seenIds.has(id)) continue;
    seenIds.add(id);

    let name = sanitizeName(g.name);
    if (!name) name = id;

    const seen = new Set();
    const members = [];
    for (const raw of Array.isArray(g.members) ? g.members : []) {
      if (members.length >= MAX_MEMBERS_PER_GROUP) break;
      const m = normalizeMember(raw);
      if (!m) continue;
      const k = memberKey(m);
      if (seen.has(k)) continue;
      seen.add(k);
      members.push(m);
    }

    groups.push({ id, name, members });
  }

  return { groups };
}

/** GNSS 관측소 그룹. 잘못된 id·이름·코드는 거절합니다. */
function normalizeGnssDocument(input) {
  const incoming = input && Array.isArray(input.groups) ? input.groups : [];
  if (incoming.length > 100) throw new Error('too many groups');
  const seen = new Set();
  const groups = incoming.map((group) => {
    if (!group || typeof group !== 'object') throw new Error('group id is invalid');
    const id = String(group.id == null ? '' : group.id).trim();
    if (!GNSS_ID_RE.test(id)) throw new Error('group id is invalid');
    if (seen.has(id)) throw new Error('group ids must be unique');
    seen.add(id);
    const name = String(group.name == null ? '' : group.name).trim();
    if (!name || name.length > 80) throw new Error('group name is required');
    const stations = [];
    const stationSeen = new Set();
    for (const item of group.stations || []) {
      const code = String(item == null ? '' : item).trim();
      if (!GNSS_STATION_RE.test(code)) throw new Error(`invalid station code: ${item}`);
      if (!stationSeen.has(code)) {
        stationSeen.add(code);
        stations.push(code);
      }
    }
    if (stations.length > 2000) throw new Error('a group has too many stations');
    return { id, name, stations };
  });
  return { groups };
}

function readGroupsSync() {
  return store().getFdsnGroups();
}

function writeGroupsSync(doc) {
  return store().putFdsnGroups(doc);
}

module.exports = {
  defaultDocument,
  normalizeFdsnDocument,
  normalizeGnssDocument,
  readGroupsSync,
  writeGroupsSync,
  groupsFilePath,
  MAX_GROUPS,
};
