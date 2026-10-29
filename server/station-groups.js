/**
 * station-groups.json 읽기/쓰기 (atomic)
 * 그룹은 사용자가 자유롭게 추가/삭제/이름변경 가능
 */
const fs = require('fs');
const path = require('path');
const config = require('./config');

const MAX_GROUPS = 50;
const MAX_NAME_LEN = 80;
const MAX_MEMBERS_PER_GROUP = 5000;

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

function ensureParentDir(filePath) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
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
 * 임의 개수 그룹 허용. id·name·members 정규화, 중복 id 제거
 */
function normalizeDocument(input) {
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

function readGroupsSync() {
  const file = groupsFilePath();
  try {
    if (!fs.existsSync(file)) {
      const doc = defaultDocument();
      writeGroupsSync(doc);
      return doc;
    }
    const text = fs.readFileSync(file, 'utf8');
    const parsed = text ? JSON.parse(text) : null;
    return normalizeDocument(parsed);
  } catch (e) {
    if (e && e.code === 'ENOENT') {
      const doc = defaultDocument();
      writeGroupsSync(doc);
      return doc;
    }
    throw e;
  }
}

function writeGroupsSync(doc) {
  const file = groupsFilePath();
  ensureParentDir(file);
  const normalized = normalizeDocument(doc);
  const payload = `${JSON.stringify(normalized, null, 2)}\n`;
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, payload, 'utf8');
  fs.renameSync(tmp, file);
  return normalized;
}

module.exports = {
  defaultDocument,
  normalizeDocument,
  readGroupsSync,
  writeGroupsSync,
  groupsFilePath,
  MAX_GROUPS,
};
