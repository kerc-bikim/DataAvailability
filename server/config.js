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

const config = {
  port: Number.parseInt(process.env.PORT || '3000', 10) || 3000,
  host: process.env.HOST || '0.0.0.0',
  nodeEnv: process.env.NODE_ENV || 'development',
  fdsnwsTarget,
  fdsnwsOrigin,
  availabilityPath: (process.env.FDSNWS_AVAILABILITY_PATH || 'fdsnws/availability/1').replace(/^\//, ''),
  stationPath: (process.env.FDSNWS_STATION_PATH || 'fdsnws/station/1').replace(/^\//, ''),
  logLevel: process.env.LOG_LEVEL || 'info',
  logDir: process.env.LOG_DIR || 'logs',
  corsOrigin: process.env.CORS_ORIGIN != null && process.env.CORS_ORIGIN !== '' ? process.env.CORS_ORIGIN : '*',
  securityHeadersEnabled: parseBool(process.env.SECURITY_HEADERS_ENABLED, true),
  publicDir: path.resolve(__dirname, '..', 'public'),
};

module.exports = config;
