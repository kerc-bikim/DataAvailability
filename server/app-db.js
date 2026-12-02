/**
 * 설정과 그룹 문서를 SQLite 한 파일에 둡니다.
 * 키가 없을 때만 .env 와 기존 JSON 을 가져옵니다.
 */
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const KEY_SETTINGS = 'settings';
const KEY_FDSN_GROUPS = 'groups.fdsn';
const KEY_GNSS_GROUPS = 'groups.gnss';

let database;

function bootConfig() {
  return require('./config');
}

function positiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function finiteNumber(value, fallback) {
  if (value == null || String(value).trim() === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function stripTrailingSlash(value) {
  return String(value || '').replace(/\/+$/, '');
}

function seedSettings() {
  const env = process.env;
  const nodata = Number.parseInt(env.STATION_NODATA || '204', 10);
  return {
    fdsn: {
      target: stripTrailingSlash(env.FDSNWS_TARGET || 'http://fdsn.example:8080'),
      availabilityPath: String(env.FDSNWS_AVAILABILITY_PATH || 'fdsnws/availability/1').replace(/^\//, ''),
      stationPath: String(env.FDSNWS_STATION_PATH || 'fdsnws/station/1').replace(/^\//, ''),
      availabilityMerge:
        env.AVAILABILITY_MERGE != null ? String(env.AVAILABILITY_MERGE).trim() : 'quality,samplerate,overlap',
      stationNodata: nodata === 404 ? 404 : 204,
      proxyTimeoutMs: positiveInt(env.PROXY_TIMEOUT_MS, 120000),
    },
    gnss: {
      influxUrl: stripTrailingSlash(env.INFLUX_URL || 'http://influx.example:8086'),
      database: String(env.INFLUX_DATABASE || env.INFLUX_DB || 'telegraf').trim() || 'telegraf',
      measurement: String(env.INFLUX_MEASUREMENT || 'Data_availability').trim() || 'Data_availability',
      user: env.INFLUX_USER != null ? String(env.INFLUX_USER) : '',
      password: env.INFLUX_PASSWORD != null ? String(env.INFLUX_PASSWORD) : '',
      threshold: finiteNumber(env.AVAILABILITY_THRESHOLD, 99),
      slotSeconds: positiveInt(env.AVAILABILITY_SLOT_SECONDS, 3600),
    },
    ui: {
      defaultRangeDays: positiveInt(env.DEFAULT_RANGE_DAYS, 7),
      pageSize: positiveInt(env.PAGE_SIZE, 20),
    },
  };
}

function readJsonFile(filePath) {
  if (!fs.existsSync(filePath)) return null;
  const text = fs.readFileSync(filePath, 'utf8');
  if (!text.trim()) return null;
  return JSON.parse(text);
}

function seedFdsnGroups() {
  const file = path.resolve(process.cwd(), bootConfig().stationGroupsPath);
  const stationGroups = require('./groups');
  try {
    const parsed = readJsonFile(file);
    if (parsed == null) return stationGroups.defaultDocument();
    return stationGroups.normalizeFdsnDocument(parsed);
  } catch {
    return stationGroups.defaultDocument();
  }
}

function seedGnssGroups() {
  const file = path.resolve(process.cwd(), bootConfig().gnssGroupsPath);
  try {
    const parsed = readJsonFile(file);
    if (parsed && Array.isArray(parsed.groups)) return { groups: parsed.groups };
  } catch {
    /* 손상된 JSON 은 빈 그룹으로 시작합니다. */
  }
  return { groups: [] };
}

function dbFile() {
  return path.resolve(process.cwd(), bootConfig().appDbPath);
}

function open() {
  if (database) return database;
  const file = dbFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  database = new DatabaseSync(file);
  database.exec(`
    CREATE TABLE IF NOT EXISTS documents (
      key TEXT PRIMARY KEY,
      json TEXT NOT NULL
    )
  `);
  migrate(database);
  return database;
}

function hasKeyOn(db, key) {
  const row = db.prepare('SELECT 1 AS ok FROM documents WHERE key = ?').get(key);
  return Boolean(row);
}

function readKey(key) {
  const row = open().prepare('SELECT json FROM documents WHERE key = ?').get(key);
  if (!row) return null;
  return JSON.parse(row.json);
}

function writeKeyOn(db, key, value) {
  db.prepare(
    `INSERT INTO documents (key, json) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET json = excluded.json`
  ).run(key, JSON.stringify(value));
}

function writeKey(key, value) {
  writeKeyOn(open(), key, value);
}

function migrate(db) {
  if (!hasKeyOn(db, KEY_SETTINGS)) writeKeyOn(db, KEY_SETTINGS, seedSettings());
  if (!hasKeyOn(db, KEY_FDSN_GROUPS)) writeKeyOn(db, KEY_FDSN_GROUPS, seedFdsnGroups());
  if (!hasKeyOn(db, KEY_GNSS_GROUPS)) writeKeyOn(db, KEY_GNSS_GROUPS, seedGnssGroups());
}

function withDefaults(stored) {
  const seed = seedSettings();
  const source = stored && typeof stored === 'object' ? stored : {};
  return {
    fdsn: { ...seed.fdsn, ...(source.fdsn || {}) },
    gnss: { ...seed.gnss, ...(source.gnss || {}) },
    ui: { ...seed.ui, ...(source.ui || {}) },
  };
}

function getSettings() {
  return withDefaults(readKey(KEY_SETTINGS));
}

function assertHttpUrl(value, label) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw Object.assign(new Error(`${label}은 http(s) 주소여야 합니다.`), { status: 400 });
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw Object.assign(new Error(`${label}은 http(s) 주소여야 합니다.`), { status: 400 });
  }
}

function assertIdentifier(value, label) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    throw Object.assign(new Error(`${label}은 영문 식별자여야 합니다.`), { status: 400 });
  }
}

function applySettings(patch) {
  const current = getSettings();
  const next = {
    fdsn: { ...current.fdsn },
    gnss: { ...current.gnss },
    ui: { ...current.ui },
  };
  if (patch && patch.fdsn && typeof patch.fdsn === 'object') {
    const fdsn = patch.fdsn;
    if (fdsn.target != null) {
      const target = stripTrailingSlash(String(fdsn.target).trim());
      assertHttpUrl(target, 'FDSNWS 주소');
      next.fdsn.target = target;
    }
    if (fdsn.availabilityPath != null) {
      next.fdsn.availabilityPath = String(fdsn.availabilityPath).trim().replace(/^\//, '');
    }
    if (fdsn.stationPath != null) {
      next.fdsn.stationPath = String(fdsn.stationPath).trim().replace(/^\//, '');
    }
    if (fdsn.availabilityMerge != null) next.fdsn.availabilityMerge = String(fdsn.availabilityMerge).trim();
    if (fdsn.stationNodata != null) {
      const nodata = Number(fdsn.stationNodata);
      if (nodata !== 204 && nodata !== 404) {
        throw Object.assign(new Error('Station nodata는 204 또는 404입니다.'), { status: 400 });
      }
      next.fdsn.stationNodata = nodata;
    }
    if (fdsn.proxyTimeoutMs != null) {
      const timeout = positiveInt(fdsn.proxyTimeoutMs, 0);
      if (!timeout) throw Object.assign(new Error('프록시 타임아웃은 양의 정수입니다.'), { status: 400 });
      next.fdsn.proxyTimeoutMs = timeout;
    }
  }
  if (patch && patch.gnss && typeof patch.gnss === 'object') {
    const gnss = patch.gnss;
    if (gnss.influxUrl != null) {
      const influxUrl = stripTrailingSlash(String(gnss.influxUrl).trim());
      assertHttpUrl(influxUrl, 'InfluxDB 주소');
      next.gnss.influxUrl = influxUrl;
    }
    if (gnss.database != null) {
      const database = String(gnss.database).trim();
      if (!database) throw Object.assign(new Error('데이터베이스 이름이 필요합니다.'), { status: 400 });
      next.gnss.database = database;
    }
    if (gnss.measurement != null) {
      const measurement = String(gnss.measurement).trim();
      assertIdentifier(measurement, 'Measurement');
      next.gnss.measurement = measurement;
    }
    if (gnss.user != null) next.gnss.user = String(gnss.user);
    if (Object.prototype.hasOwnProperty.call(gnss, 'password') && gnss.password != null) {
      next.gnss.password = String(gnss.password);
    }
    if (gnss.threshold != null) {
      const threshold = Number(gnss.threshold);
      if (!Number.isFinite(threshold)) {
        throw Object.assign(new Error('가용성 임계값은 숫자여야 합니다.'), { status: 400 });
      }
      next.gnss.threshold = threshold;
    }
    if (gnss.slotSeconds != null) {
      const slot = positiveInt(gnss.slotSeconds, 0);
      if (!slot) throw Object.assign(new Error('슬롯 간격은 양의 정수입니다.'), { status: 400 });
      next.gnss.slotSeconds = slot;
    }
  }
  if (patch && patch.ui && typeof patch.ui === 'object') {
    const ui = patch.ui;
    if (ui.defaultRangeDays != null) {
      const days = positiveInt(ui.defaultRangeDays, 0);
      if (!days) throw Object.assign(new Error('기본 조회 기간은 양의 정수입니다.'), { status: 400 });
      next.ui.defaultRangeDays = days;
    }
    if (ui.pageSize != null) {
      const pageSize = positiveInt(ui.pageSize, 0);
      if (!pageSize) throw Object.assign(new Error('페이지 크기는 양의 정수입니다.'), { status: 400 });
      next.ui.pageSize = pageSize;
    }
  }
  writeKey(KEY_SETTINGS, next);
  return next;
}

function toPublicSettings(settings) {
  const gnss = { ...settings.gnss };
  const passwordSet = Boolean(gnss.password);
  delete gnss.password;
  return {
    fdsn: settings.fdsn,
    gnss: { ...gnss, passwordSet },
    ui: settings.ui,
  };
}

function getFdsnGroups() {
  const stored = readKey(KEY_FDSN_GROUPS);
  return require('./groups').normalizeFdsnDocument(stored);
}

function putFdsnGroups(doc) {
  const normalized = require('./groups').normalizeFdsnDocument(doc);
  writeKey(KEY_FDSN_GROUPS, normalized);
  return normalized;
}

function getGnssGroups() {
  const stored = readKey(KEY_GNSS_GROUPS);
  if (!stored || !Array.isArray(stored.groups)) return { groups: [] };
  return stored;
}

function putGnssGroups(doc) {
  writeKey(KEY_GNSS_GROUPS, doc);
  return doc;
}

function closeForTests() {
  if (!database) return;
  database.close();
  database = null;
}

module.exports = {
  KEY_SETTINGS,
  KEY_FDSN_GROUPS,
  KEY_GNSS_GROUPS,
  getSettings,
  applySettings,
  toPublicSettings,
  getFdsnGroups,
  putFdsnGroups,
  getGnssGroups,
  putGnssGroups,
  closeForTests,
  seedSettings,
};
