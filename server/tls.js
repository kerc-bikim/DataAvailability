/**
 * 공개 Node 입구의 TLS. 인증서와 키를 둘 다 주면 HTTPS, 둘 다 없으면 HTTP.
 * GNSS FastAPI로의 프록시는 이 모듈과 별개로 GNSS_API_URL 프로토콜을 따른다.
 */
const fs = require('fs');
const http = require('http');
const https = require('https');

function loadTls(certFile, keyFile) {
  const cert = certFile ? String(certFile).trim() : '';
  const key = keyFile ? String(keyFile).trim() : '';
  if (!cert && !key) return null;
  if (!cert || !key) {
    throw new Error('SSL_CERT_FILE과 SSL_KEY_FILE을 둘 다 지정해야 합니다.');
  }
  if (!fs.existsSync(cert)) {
    throw new Error(`SSL_CERT_FILE을 찾지 못했습니다: ${cert}`);
  }
  if (!fs.existsSync(key)) {
    throw new Error(`SSL_KEY_FILE을 찾지 못했습니다: ${key}`);
  }
  return {
    cert: fs.readFileSync(cert),
    key: fs.readFileSync(key),
  };
}

function createProtocolServer(handler, tls) {
  if (!tls) return http.createServer(handler);
  return https.createServer(tls, handler);
}

module.exports = { loadTls, createProtocolServer };
