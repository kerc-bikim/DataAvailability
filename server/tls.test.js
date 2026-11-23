const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const tls = require('./tls');

test('missing TLS files stay on HTTP', () => {
  assert.equal(tls.loadTls('', ''), null);
  assert.equal(tls.loadTls(undefined, undefined), null);
});

test('one of the TLS files is rejected', () => {
  assert.throws(() => tls.loadTls('certs/dev.crt', ''), /둘 다/);
  assert.throws(() => tls.loadTls('', 'certs/dev.key'), /둘 다/);
});

test('a missing certificate path is rejected', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-missing-'));
  const key = path.join(dir, 'only.key');
  fs.writeFileSync(key, 'not-a-key');
  assert.throws(() => tls.loadTls(path.join(dir, 'missing.crt'), key), /SSL_CERT_FILE/);
});

test('HTTPS serves the same handler when both files exist', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tls-live-'));
  const key = path.join(dir, 'dev.key');
  const cert = path.join(dir, 'dev.crt');
  const { spawnSync } = require('child_process');
  const bin = fs.existsSync('C:\\Program Files\\Git\\usr\\bin\\openssl.exe')
    ? 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe'
    : 'openssl';
  const made = spawnSync(bin, [
    'req', '-x509', '-newkey', 'rsa:2048', '-keyout', key, '-out', cert,
    '-days', '1', '-nodes', '-subj', '/CN=localhost',
    '-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ]);
  if (made.status !== 0) {
    return;
  }
  const options = tls.loadTls(cert, key);
  const server = tls.createProtocolServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/plain' });
    res.end('ok');
  }, options);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const body = await new Promise((resolve, reject) => {
    https.get({ hostname: '127.0.0.1', port, path: '/', rejectUnauthorized: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString('utf8') }));
    }).on('error', reject);
  });
  server.close();
  assert.equal(body.status, 200);
  assert.equal(body.body, 'ok');
});
