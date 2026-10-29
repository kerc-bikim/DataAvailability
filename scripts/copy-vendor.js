/**
 * node_modules -> public/vendor 로 필요한 라이브러리 자산을 복사한다.
 * - CDN 대신 자체 호스팅해 CSP 를 좁히기 위함
 * - npm 의존성 버전이 곧 배포 자산 버전이 되므로 재현성이 보장된다.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TARGET_DIR = path.join(ROOT, 'public', 'vendor');

const ASSETS = [
  {
    from: path.join(ROOT, 'node_modules', 'apexcharts', 'dist', 'apexcharts.min.js'),
    to: path.join(TARGET_DIR, 'apexcharts.min.js'),
  },
];

fs.mkdirSync(TARGET_DIR, { recursive: true });

let failed = 0;
for (const { from, to } of ASSETS) {
  try {
    fs.copyFileSync(from, to);
    const rel = path.relative(ROOT, to);
    const bytes = fs.statSync(to).size;
    console.log(`[copy-vendor] ${rel} (${bytes} bytes)`);
  } catch (err) {
    failed += 1;
    console.error(`[copy-vendor] FAIL ${path.relative(ROOT, from)} -> ${path.relative(ROOT, to)}: ${err.message}`);
  }
}

if (failed > 0) {
  process.exitCode = 1;
}
