/**
 * 환경 변수 기반 설정 (비밀값·환경별 차이는 .env에서만)
 */
const path = require('path');
// dotenv >=17 은 기본으로 stderr 에 "injected env" 안내 로그를 남기므로 quiet:true 로 억제
require('dotenv').config({ path: path.resolve(process.cwd(), '.env'), quiet: true });

function parseBool(v, defaultValue = true) {
  if (v == null || v === '') return defaultValue;
  const s = String(v).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(s)) return true;
  if (['0', 'false', 'no', 'off'].includes(s)) return false;
  return defaultValue;
}

function parsePositiveInt(v, fallback) {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function envPath(name) {
  const raw = process.env[name];
  if (raw == null || String(raw).trim() === '') return '';
  return path.resolve(process.cwd(), String(raw).trim());
}

function stripTrailingSlash(u) {
  return String(u || '').replace(/\/+$/, '');
}

const fdsnwsTarget = stripTrailingSlash(process.env.FDSNWS_TARGET || 'http://172.31.100.205:8080');

let fdsnwsOrigin;
try {
  fdsnwsOrigin = new URL(fdsnwsTarget).origin;
} catch {
  throw new Error('FDSNWS_TARGET must be a valid absolute URL (e.g. http://host:8080)');
}

const gnssApiUrl = stripTrailingSlash(process.env.GNSS_API_URL || 'http://127.0.0.1:8000');
try {
  const gnssUrl = new URL(gnssApiUrl);
  if (gnssUrl.protocol !== 'http:' && gnssUrl.protocol !== 'https:') {
    throw new Error('protocol');
  }
} catch {
  throw new Error('GNSS_API_URL must be an absolute http(s) URL (e.g. http://127.0.0.1:8000)');
}

const stationNodata = (() => {
  const n = Number.parseInt(process.env.STATION_NODATA || '204', 10);
  return n === 204 || n === 404 ? n : 204;
})();

const availabilityMerge =
  process.env.AVAILABILITY_MERGE != null
    ? String(process.env.AVAILABILITY_MERGE).trim()
    : 'quality,samplerate,overlap';

const config = {
  port: parsePositiveInt(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  fdsnwsTarget,
  fdsnwsOrigin,
  availabilityPath: (process.env.FDSNWS_AVAILABILITY_PATH || 'fdsnws/availability/1').replace(/^\//, ''),
  stationPath: (process.env.FDSNWS_STATION_PATH || 'fdsnws/station/1').replace(/^\//, ''),
  availabilityMerge,
  stationNodata,
  defaultRangeDays: parsePositiveInt(process.env.DEFAULT_RANGE_DAYS, 7),
  pageSize: parsePositiveInt(process.env.PAGE_SIZE, 20),
  proxyTimeoutMs: parsePositiveInt(process.env.PROXY_TIMEOUT_MS, 120000),
  stationGroupsPath: (process.env.STATION_GROUPS_PATH || 'data/station-groups.json').replace(/^[\\/]+/, ''),
  logLevel: process.env.LOG_LEVEL || 'info',
  logDir: process.env.LOG_DIR || 'logs',
  corsOrigin: process.env.CORS_ORIGIN != null && process.env.CORS_ORIGIN !== '' ? process.env.CORS_ORIGIN : '*',
  securityHeadersEnabled: parseBool(process.env.SECURITY_HEADERS_ENABLED, true),
  publicDir: path.resolve(__dirname, '..', 'public'),
  gnssApiUrl,
  gnssWebDir: path.resolve(__dirname, '..', 'public', 'gnss'),
  sslCertFile: envPath('SSL_CERT_FILE'),
  sslKeyFile: envPath('SSL_KEY_FILE'),
};

module.exports = config;
