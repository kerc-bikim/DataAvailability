/**
 * 정적 파일(public) + FDSNWS 리버스 프록시
 * SSRF 완화: 업스트림 호스트는 env 고정, 경로만 클라이언트에서 전달·검증
 * CSP: 인라인 부트스트랩 스크립트는 요청별 nonce로 허용
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const logger = require('./logger');
const { sendJsonError } = require('./http-errors');
const stationGroups = require('./station-groups');
const gapApi = require('./gap-api');
const ratesApi = require('./rates-api');
const tls = require('./tls');

const MAX_GROUPS_BODY = 512 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.map': 'application/json; charset=utf-8',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

const APP_CONFIG_MARKER = /<script\b[^>]*data-app-config\b[^>]*>[\s\S]*?<\/script>/i;

function isPathInsideRoot(resolvedFile, rootDir) {
  const root = path.resolve(rootDir);
  const file = path.resolve(resolvedFile);
  const rel = path.relative(root, file);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 프로토콜 혼동·경로 탈출 방지: 단일 선행 /, // 금지, .. 금지 */
function isSafeProxyPath(p) {
  if (p == null || typeof p !== 'string') return false;
  if (!p.startsWith('/')) return false;
  if (p.startsWith('//')) return false;
  if (p.includes('..')) return false;
  if (p.includes('\\')) return false;
  return true;
}

function stripHopByHopHeaders(headers) {
  const out = { ...headers };
  for (const h of HOP_BY_HOP) {
    delete out[h];
    delete out[h.toLowerCase()];
  }
  // transfer-encoding을 제거했으므로 content-length가 원본과 어긋날 수 있어 제거
  delete out['content-length'];
  delete out['Content-Length'];
  return out;
}

function securityHeaders(extra = {}) {
  if (!config.securityHeadersEnabled) return extra;
  return {
    ...extra,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
}

function cspHeader(nonce) {
  const fdsn = config.fdsnwsOrigin;
  const scriptSrc = ["'self'"];
  if (nonce) scriptSrc.push(`'nonce-${nonce}'`);
  return [
    "default-src 'self'",
    `script-src ${scriptSrc.join(' ')}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${fdsn}`,
    "font-src 'self' data:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ');
}

function corsHeadersFor(req, extra = {}) {
  const origin = req.headers.origin;
  if (config.corsOrigin === '*') {
    return { ...extra, 'Access-Control-Allow-Origin': '*' };
  }
  if (origin && origin === config.corsOrigin) {
    return {
      ...extra,
      'Access-Control-Allow-Origin': config.corsOrigin,
      Vary: 'Origin',
    };
  }
  return { ...extra, Vary: 'Origin' };
}

function injectAppConfig(html, nonce) {
  const payload = {
    fdsnwsDirectBase: config.fdsnwsTarget,
    availabilityPath: config.availabilityPath,
    stationPath: config.stationPath,
    availabilityMerge: config.availabilityMerge,
    stationNodata: config.stationNodata,
    defaultRangeDays: config.defaultRangeDays,
    pageSize: config.pageSize,
  };
  const nonceAttr = nonce ? ` nonce="${nonce}"` : '';
  const script = `<script${nonceAttr} data-app-config>window.__APP_CONFIG__=${JSON.stringify(payload)};</script>`;
  if (APP_CONFIG_MARKER.test(html)) {
    return html.replace(APP_CONFIG_MARKER, script);
  }
  logger.warn('app-config marker not found in index.html; prepending script to <head>');
  return html.replace(/<head[^>]*>/i, (m) => `${m}\n${script}`);
}

function serveIndex(req, res) {
  const file = path.join(config.publicDir, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) {
      logger.error('index.html read failed', { err: err.message });
      sendJsonError(res, 500, '메인 페이지를 불러오지 못했습니다.', 'STATIC_READ_ERROR');
      return;
    }
    let body;
    let nonce;
    try {
      nonce = crypto.randomBytes(16).toString('base64');
      body = injectAppConfig(data.toString('utf8'), nonce);
    } catch (e) {
      logger.error('index config inject failed', { err: e.message });
      sendJsonError(res, 500, '페이지 구성 오류입니다.', 'CONFIG_INJECT_ERROR');
      return;
    }
    const headers = {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...securityHeaders({ 'Content-Security-Policy': cspHeader(nonce) }),
    };
    if (req.method === 'HEAD') {
      headers['Content-Length'] = Buffer.byteLength(body);
      res.writeHead(200, headers);
      res.end();
      return;
    }
    res.writeHead(200, headers);
    res.end(body);
  });
}

function serveStatic(req, res, pathname) {
  const rel = pathname.replace(/^[/\\]+/, '');
  if (!rel.startsWith('js/') && !rel.startsWith('css/') && !rel.startsWith('vendor/')) {
    sendJsonError(res, 403, '허용되지 않은 경로입니다.', 'FORBIDDEN');
    return;
  }
  const file = path.join(config.publicDir, rel);
  if (!isPathInsideRoot(file, config.publicDir)) {
    sendJsonError(res, 403, '허용되지 않은 경로입니다.', 'PATH_TRAVERSAL');
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      sendJsonError(res, 404, '리소스를 찾을 수 없습니다.', 'NOT_FOUND');
      return;
    }
    const ext = path.extname(pathname);
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Content-Length': data.length,
      ...securityHeaders(),
    };
    if (req.method === 'HEAD') {
      res.writeHead(200, headers);
      res.end();
      return;
    }
    res.writeHead(200, headers);
    res.end(data);
  });
}

function handleCorsPreflight(req, res, allowPut = false) {
  const reqMethod = req.headers['access-control-request-method'] || 'GET';
  const reqHeaders = req.headers['access-control-request-headers'] || '';
  const methods = allowPut ? 'GET, HEAD, PUT, OPTIONS' : 'GET, HEAD, OPTIONS';
  const headers = corsHeadersFor(req, {
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': reqHeaders || 'Content-Type',
    'Access-Control-Max-Age': '600',
    'Content-Length': '0',
  });
  const allowed = allowPut
    ? ['GET', 'HEAD', 'PUT', 'OPTIONS']
    : ['GET', 'HEAD', 'OPTIONS'];
  if (!allowed.includes(String(reqMethod).toUpperCase())) {
    sendJsonError(res, 405, '허용되지 않은 메서드입니다.', 'METHOD_NOT_ALLOWED');
    return;
  }
  res.writeHead(204, headers);
  res.end();
}

function readRequestBody(req, limitBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limitBytes) {
        reject(Object.assign(new Error('본문이 너무 큽니다.'), { code: 'BODY_TOO_LARGE' }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handleStationGroups(req, res) {
  if (req.method === 'OPTIONS') {
    handleCorsPreflight(req, res, true);
    return;
  }
  if (req.method === 'GET' || req.method === 'HEAD') {
    try {
      const doc = stationGroups.readGroupsSync();
      if (req.method === 'HEAD') {
        const body = JSON.stringify(doc);
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': Buffer.byteLength(body),
          ...securityHeaders(),
          ...corsHeadersFor(req),
        });
        res.end();
        return;
      }
      const headers = corsHeadersFor(req, securityHeaders());
      const body = JSON.stringify(doc);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        ...headers,
      });
      res.end(body);
    } catch (e) {
      logger.error('station-groups read failed', { err: e.message });
      sendJsonError(res, 500, '그룹 설정을 읽지 못했습니다.', 'GROUPS_READ_ERROR');
    }
    return;
  }
  if (req.method === 'PUT') {
    try {
      const text = await readRequestBody(req, MAX_GROUPS_BODY);
      let parsed;
      try {
        parsed = text ? JSON.parse(text) : null;
      } catch {
        sendJsonError(res, 400, 'JSON 본문이 올바르지 않습니다.', 'INVALID_JSON');
        return;
      }
      if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.groups)) {
        sendJsonError(res, 400, 'groups 배열이 필요합니다.', 'INVALID_PAYLOAD');
        return;
      }
      const saved = stationGroups.writeGroupsSync(parsed);
      const body = JSON.stringify(saved);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Length': Buffer.byteLength(body),
        ...securityHeaders(),
        ...corsHeadersFor(req),
      });
      res.end(body);
    } catch (e) {
      if (e && e.code === 'BODY_TOO_LARGE') {
        sendJsonError(res, 413, '요청 본문이 너무 큽니다.', 'BODY_TOO_LARGE');
        return;
      }
      logger.error('station-groups write failed', { err: e.message });
      sendJsonError(res, 500, '그룹 설정을 저장하지 못했습니다.', 'GROUPS_WRITE_ERROR');
    }
    return;
  }
  sendJsonError(res, 405, 'GET/PUT만 허용됩니다.', 'METHOD_NOT_ALLOWED');
}

function proxyRequest(req, res, pathname, search) {
  if (req.method === 'OPTIONS') {
    handleCorsPreflight(req, res);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJsonError(res, 405, '프록시는 GET/HEAD만 허용됩니다.', 'METHOD_NOT_ALLOWED');
    return;
  }
  const targetPath = pathname.replace(/^\/api/, '') || '/';
  const query = search || '';
  if (!isSafeProxyPath(targetPath) && targetPath !== '/') {
    logger.warn('Rejected unsafe proxy path', { targetPath });
    sendJsonError(res, 400, '잘못된 프록시 경로입니다.', 'BAD_PROXY_PATH');
    return;
  }
  const proxyUrl = `${config.fdsnwsTarget}${targetPath}${query}`;
  let upstream;
  try {
    upstream = new URL(proxyUrl);
  } catch (e) {
    logger.error('Invalid upstream URL', { proxyUrl, err: e.message });
    sendJsonError(res, 502, '업스트림 URL이 올바르지 않습니다.', 'UPSTREAM_URL_ERROR');
    return;
  }

  const lib = upstream.protocol === 'https:' ? https : http;
  const fwd = { ...req.headers, host: upstream.host };
  delete fwd['accept-encoding'];
  delete fwd.authorization;
  delete fwd.Authorization;
  delete fwd.cookie;
  delete fwd.Cookie;
  delete fwd['proxy-authorization'];
  const options = {
    hostname: upstream.hostname,
    port: upstream.port || (upstream.protocol === 'https:' ? 443 : 80),
    path: upstream.pathname + upstream.search,
    method: req.method,
    headers: fwd,
  };

  const started = Date.now();
  const proxyReq = lib.request(options, (proxyRes) => {
    const status =
      proxyRes.statusCode != null && proxyRes.statusCode >= 100 && proxyRes.statusCode < 600
        ? proxyRes.statusCode
        : 502;
    const cleaned = stripHopByHopHeaders(proxyRes.headers);
    const withCors = corsHeadersFor(req, cleaned);
    res.writeHead(status, securityHeaders(withCors));
    proxyRes.pipe(res);
    proxyRes.on('end', () => {
      logger.info('proxy_complete', {
        method: req.method,
        path: pathname,
        status,
        ms: Date.now() - started,
      });
    });
  });

  proxyReq.on('error', (e) => {
    logger.error('proxy upstream error', { err: e.message, path: pathname });
    if (!res.headersSent) {
      sendJsonError(res, 502, '업스트림 서버에 연결할 수 없습니다.', 'PROXY_UPSTREAM_ERROR');
    } else {
      try {
        res.destroy();
      } catch (_) {
        /* ignore */
      }
    }
  });

  proxyReq.setTimeout(config.proxyTimeoutMs, () => {
    proxyReq.destroy();
    if (!res.headersSent) {
      sendJsonError(res, 504, '업스트림 응답 시간이 초과되었습니다.', 'PROXY_TIMEOUT');
    }
  });

  req.on('aborted', () => {
    proxyReq.destroy();
  });

  if (req.method === 'GET') {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}

function serveGnss(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJsonError(res, 405, 'GET/HEAD만 허용됩니다.', 'METHOD_NOT_ALLOWED');
    return;
  }
  const root = config.gnssWebDir;
  let rel = 'index.html';
  if (pathname !== '/gnss' && pathname !== '/gnss/') {
    try {
      rel = decodeURIComponent(pathname.slice('/gnss/'.length));
    } catch {
      sendJsonError(res, 400, '잘못된 경로입니다.', 'BAD_PATH');
      return;
    }
  }
  if (rel.includes('\0')) {
    sendJsonError(res, 400, '잘못된 경로입니다.', 'BAD_PATH');
    return;
  }
  const file = path.resolve(root, rel);
  if (!isPathInsideRoot(file, root)) {
    sendJsonError(res, 400, '잘못된 경로입니다.', 'BAD_PATH');
    return;
  }
  fs.stat(file, (statErr, stat) => {
    const hasExt = path.extname(rel) !== '';
    const target = !statErr && stat.isFile() ? file : path.join(root, 'index.html');
    if ((statErr || !stat.isFile()) && hasExt) {
      sendJsonError(res, 404, '요청한 리소스가 없습니다.', 'NOT_FOUND');
      return;
    }
    fs.readFile(target, (err, data) => {
      if (err) {
        sendJsonError(
          res,
          404,
          'GNSS 화면이 아직 빌드되지 않았습니다. gnss/web 에서 npm run build 를 실행하세요.',
          'GNSS_NOT_BUILT',
        );
        return;
      }
      const headers = {
        'Content-Type': MIME[path.extname(target)] || 'application/octet-stream',
        'Cache-Control': path.extname(target) === '.html' ? 'no-store' : 'public, max-age=3600',
        ...securityHeaders(),
      };
      if (req.method === 'HEAD') {
        headers['Content-Length'] = data.length;
        res.writeHead(200, headers);
        res.end();
        return;
      }
      res.writeHead(200, headers);
      res.end(data);
    });
  });
}

function proxyGnss(req, res, pathname, search) {
  if (req.method === 'OPTIONS') {
    handleCorsPreflight(req, res, true);
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD' && req.method !== 'PUT') {
    sendJsonError(res, 405, 'GNSS API는 GET/HEAD/PUT만 허용됩니다.', 'METHOD_NOT_ALLOWED');
    return;
  }
  const suffix = pathname.slice('/api/gnss'.length) || '/';
  if (!suffix.startsWith('/') || !isSafeProxyPath(suffix)) {
    sendJsonError(res, 400, '잘못된 프록시 경로입니다.', 'BAD_PROXY_PATH');
    return;
  }
  let upstream;
  try {
    upstream = new URL(`${config.gnssApiUrl}/api${suffix}${search || ''}`);
  } catch (e) {
    logger.error('Invalid GNSS upstream URL', { err: e.message });
    sendJsonError(res, 502, 'GNSS API 주소가 올바르지 않습니다.', 'UPSTREAM_URL_ERROR');
    return;
  }
  const lib = upstream.protocol === 'https:' ? https : http;
  const fwd = { ...req.headers, host: upstream.host };
  delete fwd['accept-encoding'];
  delete fwd.cookie;
  delete fwd.Cookie;
  const options = {
    hostname: upstream.hostname,
    port: upstream.port || (upstream.protocol === 'https:' ? 443 : 80),
    path: upstream.pathname + upstream.search,
    method: req.method,
    headers: fwd,
  };
  const proxyReq = lib.request(options, (proxyRes) => {
    const status =
      proxyRes.statusCode != null && proxyRes.statusCode >= 100 && proxyRes.statusCode < 600
        ? proxyRes.statusCode
        : 502;
    const cleaned = stripHopByHopHeaders(proxyRes.headers);
    res.writeHead(status, securityHeaders(corsHeadersFor(req, cleaned)));
    proxyRes.pipe(res);
  });
  proxyReq.on('error', (e) => {
    logger.error('gnss proxy upstream error', { err: e.message, path: pathname });
    if (!res.headersSent) {
      sendJsonError(res, 502, 'GNSS API에 연결할 수 없습니다.', 'GNSS_UPSTREAM_ERROR');
    } else {
      try {
        res.destroy();
      } catch (_) {
        /* ignore */
      }
    }
  });
  proxyReq.setTimeout(config.proxyTimeoutMs, () => {
    proxyReq.destroy();
    if (!res.headersSent) {
      sendJsonError(res, 504, 'GNSS API 응답 시간이 초과되었습니다.', 'PROXY_TIMEOUT');
    }
  });
  req.on('aborted', () => {
    proxyReq.destroy();
  });
  req.pipe(proxyReq);
}

function parseRequestUrl(reqUrl) {
  try {
    const u = new URL(reqUrl || '/', 'http://internal.invalid');
    return { pathname: u.pathname || '/', search: u.search || '' };
  } catch {
    return { pathname: '/', search: '' };
  }
}

function createServer() {
  const handler = (req, res) => {
    const started = Date.now();
    const { pathname, search } = parseRequestUrl(req.url);

    res.on('finish', () => {
      logger.info('request_complete', {
        method: req.method,
        path: pathname,
        status: res.statusCode,
        ms: Date.now() - started,
      });
    });

    if (pathname === '/' || pathname === '/index.html') {
      if (req.method === 'GET' || req.method === 'HEAD') {
        serveIndex(req, res);
      } else {
        sendJsonError(res, 405, 'GET/HEAD만 허용됩니다.', 'METHOD_NOT_ALLOWED');
      }
      return;
    }
    if (
      pathname.startsWith('/js/') ||
      pathname.startsWith('/css/') ||
      pathname.startsWith('/vendor/')
    ) {
      if (req.method === 'GET' || req.method === 'HEAD') {
        serveStatic(req, res, pathname);
      } else {
        sendJsonError(res, 405, 'GET/HEAD만 허용됩니다.', 'METHOD_NOT_ALLOWED');
      }
      return;
    }
    if (pathname === '/gnss' || pathname.startsWith('/gnss/')) {
      serveGnss(req, res, pathname);
      return;
    }
    if (
      pathname === '/api/gaps' ||
      pathname === '/api/groups' ||
      pathname === '/api/rates' ||
      pathname.startsWith('/api/rates/')
    ) {
      if (req.method === 'OPTIONS') {
        handleCorsPreflight(req, res, false);
        return;
      }
      const api = pathname === '/api/gaps' || pathname === '/api/groups' ? gapApi : ratesApi;
      api
        .handle(req, res, pathname, search)
        .then((result) => {
          const headers = securityHeaders(
            corsHeadersFor(req, {
              'Content-Type': result.contentType || 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
            })
          );
          if (result.disposition) headers['Content-Disposition'] = result.disposition;
          if (result.body != null && result.body !== '') {
            headers['Content-Length'] = Buffer.byteLength(result.body);
          }
          res.writeHead(result.status, headers);
          if (req.method === 'HEAD') {
            res.end();
            return;
          }
          res.end(result.body || '');
        })
        .catch((error) => {
          logger.error('public_api_failed', { message: error && error.message, path: pathname });
          if (!res.headersSent) {
            sendJsonError(
              res,
              500,
              api === gapApi ? '공백을 조회하지 못했습니다.' : '수신율을 조회하지 못했습니다.',
              api === gapApi ? 'GAP_QUERY_ERROR' : 'RATE_QUERY_ERROR'
            );
          }
        });
      return;
    }
    if (pathname === '/api/gnss' || pathname.startsWith('/api/gnss/')) {
      proxyGnss(req, res, pathname, search);
      return;
    }
    if (pathname === '/api/station-groups') {
      handleStationGroups(req, res);
      return;
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      proxyRequest(req, res, pathname, search);
      return;
    }

    sendJsonError(res, 404, '요청한 리소스가 없습니다.', 'NOT_FOUND');
  };
  return tls.createProtocolServer(handler, tls.loadTls(config.sslCertFile, config.sslKeyFile));
}

module.exports = { createServer };
