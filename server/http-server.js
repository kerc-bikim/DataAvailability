/**
 * 정적 파일(public) + FDSNWS 리버스 프록시
 * SSRF 완화: 업스트림 호스트는 env 고정, 경로만 클라이언트에서 전달·검증
 */
const http = require('http');
const https = require('https');
const url = require('url');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const logger = require('./logger');
const { sendJsonError } = require('./http-errors');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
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

function cspHeader() {
  const direct = config.fdsnwsOrigin.replace(/'/g, '');
  return [
    "default-src 'self'",
    "script-src 'self' https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    `connect-src 'self' ${direct} http: https:`,
    "font-src 'self' data:",
    "base-uri 'self'",
    "form-action 'self'",
  ].join('; ');
}

function injectAppConfig(html) {
  const payload = {
    fdsnwsDirectBase: config.fdsnwsTarget,
    availabilityPath: config.availabilityPath,
    stationPath: config.stationPath,
  };
  const script = `<script>window.__APP_CONFIG__=${JSON.stringify(payload)};</script>`;
  const re = /<script>\s*window\.__APP_CONFIG__\s*=[\s\S]*?<\/script>/i;
  if (re.test(html)) {
    return html.replace(re, script);
  }
  logger.warn('__APP_CONFIG__ block not found in index.html; prepending script to <head>');
  return html.replace(/<head[^>]*>/i, (m) => `${m}\n${script}`);
}

function serveIndex(res) {
  const file = path.join(config.publicDir, 'index.html');
  fs.readFile(file, (err, data) => {
    if (err) {
      logger.error('index.html read failed', { err: err.message });
      sendJsonError(res, 500, '메인 페이지를 불러오지 못했습니다.', 'STATIC_READ_ERROR');
      return;
    }
    let body;
    try {
      body = injectAppConfig(data.toString('utf8'));
    } catch (e) {
      logger.error('index config inject failed', { err: e.message });
      sendJsonError(res, 500, '페이지 구성 오류입니다.', 'CONFIG_INJECT_ERROR');
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      ...securityHeaders({ 'Content-Security-Policy': cspHeader() }),
    });
    res.end(body);
  });
}

function serveStatic(res, pathname) {
  const rel = pathname.replace(/^[/\\]+/, '');
  if (!rel.startsWith('js/') && !rel.startsWith('css/')) {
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
    res.writeHead(200, {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      ...securityHeaders(),
    });
    res.end(data);
  });
}

function proxyRequest(req, res, pathname, search) {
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
    const headers = stripHopByHopHeaders(proxyRes.headers);
    if (config.corsOrigin === '*') {
      headers['access-control-allow-origin'] = '*';
    } else {
      headers['access-control-allow-origin'] = config.corsOrigin;
      headers.vary = 'Origin';
    }
    res.writeHead(status, securityHeaders(headers));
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
    }
  });

  proxyReq.setTimeout(120000, () => {
    proxyReq.destroy();
    if (!res.headersSent) {
      sendJsonError(res, 504, '업스트림 응답 시간이 초과되었습니다.', 'PROXY_TIMEOUT');
    }
  });

  if (req.method === 'GET') {
    req.pipe(proxyReq);
  } else {
    proxyReq.end();
  }
}

function createServer() {
  return http.createServer((req, res) => {
    const started = Date.now();
    const parsed = url.parse(req.url || '/', false);
    const pathname = parsed.pathname || '/';

    res.on('finish', () => {
      logger.info('request_complete', {
        method: req.method,
        path: pathname,
        status: res.statusCode,
        ms: Date.now() - started,
      });
    });

    if (pathname === '/' || pathname === '/index.html') {
      serveIndex(res);
      return;
    }
    if (pathname.startsWith('/js/') || pathname.startsWith('/css/')) {
      serveStatic(res, pathname);
      return;
    }
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      proxyRequest(req, res, pathname, parsed.search || '');
      return;
    }

    sendJsonError(res, 404, '요청한 리소스가 없습니다.', 'NOT_FOUND');
  });
}

module.exports = { createServer };
