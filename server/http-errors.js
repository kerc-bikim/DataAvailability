/**
 * 표준 JSON 에러 응답: { status, message, code }
 * (이 프로젝트는 DB를 사용하지 않아 SQL Injection 면은 해당 없음.)
 */

function sendJsonError(res, status, message, code = 'ERROR') {
  if (res.headersSent) {
    try {
      res.destroy();
    } catch (_) {
      /* ignore */
    }
    return;
  }
  const body = JSON.stringify({ status, message, code });
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendJson(res, status, payload) {
  if (res.headersSent) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

module.exports = { sendJsonError, sendJson };
