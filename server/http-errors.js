/**
 * 표준 JSON 에러 응답: { status, message, code }
 * (이 프로젝트는 DB를 사용하지 않아 SQL Injection 면은 해당 없음.)
 */

function sendJsonError(res, status, message, code = 'ERROR') {
  const body = JSON.stringify({
    status,
    message,
    code,
  });
  if (res.headersSent) return;
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
}

module.exports = { sendJsonError };
