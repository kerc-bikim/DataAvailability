/**
 * 부팅에 필요한 값만 환경 변수에서 읽습니다.
 * FDSN·Influx·화면 기본값은 data/app.db 이고, 첫 기동 때 .env 로 한 번 채웁니다.
 */
const path = require('path');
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

function originOf(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    return parsed.origin;
  } catch {
    return '';
  }
}

const config = {
  port: parsePositiveInt(process.env.PORT, 3000),
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  appDbPath: (process.env.APP_DB_PATH || 'data/app.db').replace(/^[\\/]+/, ''),
  stationGroupsPath: (process.env.STATION_GROUPS_PATH || 'data/station-groups.json').replace(/^[\\/]+/, ''),
  gnssGroupsPath: (process.env.GNSS_GROUPS_PATH || 'data/gnss-station-groups.json').replace(/^[\\/]+/, ''),
  logLevel: process.env.LOG_LEVEL || 'info',
  logDir: process.env.LOG_DIR || 'logs',
  corsOrigin: process.env.CORS_ORIGIN != null && process.env.CORS_ORIGIN !== '' ? process.env.CORS_ORIGIN : '*',
  securityHeadersEnabled: parseBool(process.env.SECURITY_HEADERS_ENABLED, true),
  publicDir: path.resolve(__dirname, '..', 'public'),
  sslCertFile: envPath('SSL_CERT_FILE'),
  sslKeyFile: envPath('SSL_KEY_FILE'),
};

function runtimeSettings() {
  return require('./app-db').getSettings();
}

function defineRuntime(name, pick) {
  Object.defineProperty(config, name, {
    enumerable: true,
    get() {
      return pick(runtimeSettings());
    },
  });
}

defineRuntime('fdsnwsTarget', (settings) => stripTrailingSlash(settings.fdsn.target));
defineRuntime('fdsnwsOrigin', (settings) => originOf(stripTrailingSlash(settings.fdsn.target)));
defineRuntime('availabilityPath', (settings) => String(settings.fdsn.availabilityPath || '').replace(/^\//, ''));
defineRuntime('stationPath', (settings) => String(settings.fdsn.stationPath || '').replace(/^\//, ''));
defineRuntime('availabilityMerge', (settings) => String(settings.fdsn.availabilityMerge || '').trim());
defineRuntime('stationNodata', (settings) => (settings.fdsn.stationNodata === 404 ? 404 : 204));
defineRuntime('defaultRangeDays', (settings) => settings.ui.defaultRangeDays);
defineRuntime('pageSize', (settings) => settings.ui.pageSize);
defineRuntime('proxyTimeoutMs', (settings) => settings.fdsn.proxyTimeoutMs);

module.exports = config;
