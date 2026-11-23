/**
 * 로컬 시험용 자체 서명 인증서. certs/dev.crt 와 certs/dev.key 를 만든다.
 * 개인키는 git에 올리지 않는다.
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const dir = path.resolve(process.cwd(), 'certs');
const keyPath = path.join(dir, 'dev.key');
const certPath = path.join(dir, 'dev.crt');

function opensslBin() {
  if (process.env.OPENSSL && fs.existsSync(process.env.OPENSSL)) return process.env.OPENSSL;
  const git = 'C:\\Program Files\\Git\\usr\\bin\\openssl.exe';
  if (process.platform === 'win32' && fs.existsSync(git)) return git;
  return 'openssl';
}

function opensslEnv(bin) {
  const env = { ...process.env };
  const gitCnf = 'C:\\Program Files\\Git\\usr\\ssl\\openssl.cnf';
  if ((!env.OPENSSL_CONF || !fs.existsSync(env.OPENSSL_CONF)) && fs.existsSync(gitCnf)) {
    env.OPENSSL_CONF = gitCnf;
  }
  if (bin.toLowerCase().includes('\\git\\') && fs.existsSync(gitCnf)) {
    env.OPENSSL_CONF = gitCnf;
  }
  return env;
}

if (fs.existsSync(keyPath) || fs.existsSync(certPath)) {
  console.error('certs/dev.key 또는 certs/dev.crt 가 이미 있습니다. 다시 만들려면 그 파일을 지운 뒤 실행하세요.');
  process.exit(1);
}

fs.mkdirSync(dir, { recursive: true });
const bin = opensslBin();
const result = spawnSync(
  bin,
  [
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-keyout',
    keyPath,
    '-out',
    certPath,
    '-days',
    '825',
    '-nodes',
    '-subj',
    '/CN=localhost',
    '-addext',
    'subjectAltName=DNS:localhost,IP:127.0.0.1',
  ],
  { stdio: 'inherit', env: opensslEnv(bin) }
);

if (result.error || result.status !== 0) {
  console.error('openssl로 인증서를 만들지 못했습니다. Git for Windows의 openssl 또는 PATH의 openssl이 필요합니다.');
  process.exit(result.status || 1);
}

try {
  fs.chmodSync(keyPath, 0o600);
} catch {
  /* Windows에서는 파일 ACL이 권한을 대신합니다. */
}

console.log('로컬 인증서를 만들었습니다.');
console.log('SSL_CERT_FILE=certs/dev.crt');
console.log('SSL_KEY_FILE=certs/dev.key');
console.log('브라우저에는 이 인증서를 한 번 신뢰하거나, 경고를 확인하고 진행하세요.');
