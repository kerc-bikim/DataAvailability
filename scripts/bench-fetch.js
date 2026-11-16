/**
 * 분기 수신율 조회: 채널별 요청 vs 묶음 요청 시간·결과 비교.
 * 기존 방식은 브라우저(HTTP/1.1)와 같이 동시에 6개만 보낸다.
 *
 *   node scripts/bench-fetch.js
 */
const { readFileSync } = require('node:fs');
const path = require('node:path');
const FdsnBatch = require('../public/js/fdsn-batch');

const BASE = process.env.FDSNWS_TARGET || 'http://172.31.100.205:8080';
const MERGE = 'quality,samplerate,overlap';
const OLD_CONCURRENCY = 6;

function availabilityUrl(params) {
  const url = new URL(`${BASE}/fdsnws/availability/1/query`);
  url.searchParams.set('format', 'json');
  url.searchParams.set('merge', MERGE);
  url.searchParams.set('network', params.network);
  url.searchParams.set('station', params.station);
  url.searchParams.set('channel', params.channel);
  url.searchParams.set('location', params.location ? params.location : '--');
  url.searchParams.set('start', params.start);
  url.searchParams.set('end', params.end);
  return url;
}

function stationUrl(params) {
  const url = new URL(`${BASE}/fdsnws/station/1/query`);
  url.searchParams.set('format', 'xml');
  url.searchParams.set('level', 'channel');
  url.searchParams.set('nodata', '204');
  url.searchParams.set('network', params.network);
  url.searchParams.set('station', params.station);
  url.searchParams.set('channel', params.channel);
  url.searchParams.set('location', params.location ? params.location : '--');
  return url;
}

async function getText(url) {
  const res = await fetch(url);
  const text = await res.text();
  if (res.status === 204) return { text: '', bytes: 0 };
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} ${String(url).slice(0, 220)}`);
  }
  return { text, bytes: Buffer.byteLength(text) };
}

function parseStationXml(xml) {
  const channels = [];
  if (!xml) return channels;
  const re = /<(Network|Station|Channel)\b([^>]*)\/?>/g;
  let network = '';
  let station = '';
  let match;
  while ((match = re.exec(xml))) {
    const tag = match[1];
    const attrs = match[2] || '';
    const code = /(?:^|\s)code="([^"]*)"/.exec(attrs);
    const codeValue = code ? code[1] : '';
    if (tag === 'Network') {
      network = codeValue;
      station = '';
    } else if (tag === 'Station') {
      station = codeValue;
    } else if (tag === 'Channel') {
      const loc = /locationCode="([^"]*)"/.exec(attrs);
      const start = /startDate="([^"]*)"/.exec(attrs);
      const end = /endDate="([^"]*)"/.exec(attrs);
      channels.push({
        network,
        station,
        location: loc ? loc[1] : '',
        channel: codeValue,
        startDate: start ? start[1] : null,
        endDate: end ? end[1] : null,
      });
    }
  }
  return channels;
}

function spanFingerprint(spans) {
  return (spans || [])
    .map((span) => (Array.isArray(span) ? `${span[0]}|${span[1]}` : JSON.stringify(span)))
    .sort()
    .join('\n');
}

function epochFingerprint(epochs) {
  return (epochs || [])
    .map((e) => `${e.startMs}|${e.endMs}`)
    .sort()
    .join('\n');
}

function uniqueMembers(members) {
  const out = [];
  const seen = new Set();
  for (const m of members || []) {
    if (!FdsnBatch.isUsableMember(m)) continue;
    const key = FdsnBatch.memberKey(m);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(m);
  }
  return out;
}

async function fetchOld(members, start, end, label) {
  const epochs = new Map();
  const spans = new Map();
  let stationBytes = 0;
  let availBytes = 0;
  const tStation = Date.now();
  let stationDone = 0;
  await FdsnBatch.runPool(members, OLD_CONCURRENCY, async (m) => {
    const body = await getText(
      stationUrl({
        network: m.network,
        station: m.station,
        location: FdsnBatch.normalizeLocation(m.location),
        channel: m.channel,
      })
    );
    stationBytes += body.bytes;
    const wanted = new Set([FdsnBatch.memberKey(m)]);
    const indexed = FdsnBatch.indexEpochs(parseStationXml(body.text), wanted);
    epochs.set(FdsnBatch.memberKey(m), indexed.get(FdsnBatch.memberKey(m)) || []);
    stationDone += 1;
    if (stationDone === members.length || stationDone % 50 === 0) {
      console.log(`  ${label} 관측소 ${stationDone}/${members.length}`);
    }
  });
  const stationMs = Date.now() - tStation;

  const tAvail = Date.now();
  let availDone = 0;
  await FdsnBatch.runPool(members, OLD_CONCURRENCY, async (m) => {
    const body = await getText(
      availabilityUrl({
        network: m.network,
        station: m.station,
        location: FdsnBatch.normalizeLocation(m.location),
        channel: m.channel,
        start,
        end,
      })
    );
    availBytes += body.bytes;
    const data = body.text ? JSON.parse(body.text) : { datasources: [] };
    const wanted = new Set([FdsnBatch.memberKey(m)]);
    const indexed = FdsnBatch.indexDatasources(data.datasources, wanted);
    spans.set(FdsnBatch.memberKey(m), indexed.get(FdsnBatch.memberKey(m)) || []);
    availDone += 1;
    if (availDone === members.length || availDone % 50 === 0) {
      console.log(`  ${label} 가용성 ${availDone}/${members.length}`);
    }
  });
  const availMs = Date.now() - tAvail;
  return {
    epochs,
    spans,
    stationMs,
    availMs,
    totalMs: stationMs + availMs,
    stationRequests: members.length,
    availRequests: members.length,
    stationBytes,
    availBytes,
  };
}

async function fetchNew(members, start, end, label) {
  const jobs = FdsnBatch.buildJobs(members);
  const epochs = new Map();
  const spans = new Map();
  let stationBytes = 0;
  let availBytes = 0;
  console.log(`  ${label} 묶음 ${jobs.length}개 (관측소 최대 ${FdsnBatch.DEFAULT_CHUNK}개)`);
  const tStation = Date.now();
  await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
    const body = await getText(
      stationUrl({
        network: job.network,
        station: job.stations.join(','),
        location: job.location,
        channel: job.channels.join(','),
      })
    );
    stationBytes += body.bytes;
    const wanted = new Set(job.members.map((m) => FdsnBatch.memberKey(m)));
    const indexed = FdsnBatch.indexEpochs(parseStationXml(body.text), wanted);
    wanted.forEach((key) => epochs.set(key, indexed.get(key) || []));
  });
  const stationMs = Date.now() - tStation;

  const tAvail = Date.now();
  await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
    const body = await getText(
      availabilityUrl({
        network: job.network,
        station: job.stations.join(','),
        location: job.location,
        channel: job.channels.join(','),
        start,
        end,
      })
    );
    availBytes += body.bytes;
    const data = body.text ? JSON.parse(body.text) : { datasources: [] };
    const wanted = new Set(job.members.map((m) => FdsnBatch.memberKey(m)));
    const indexed = FdsnBatch.indexDatasources(data.datasources, wanted);
    wanted.forEach((key) => spans.set(key, indexed.get(key) || []));
  });
  const availMs = Date.now() - tAvail;
  return {
    epochs,
    spans,
    stationMs,
    availMs,
    totalMs: stationMs + availMs,
    stationRequests: jobs.length,
    availRequests: jobs.length,
    stationBytes,
    availBytes,
  };
}

function compareMaps(members, left, right, fingerprint) {
  let same = 0;
  const diffs = [];
  for (const m of members) {
    const key = FdsnBatch.memberKey(m);
    const a = fingerprint(left.get(key));
    const b = fingerprint(right.get(key));
    if (a === b) same += 1;
    else if (diffs.length < 5) diffs.push({ key, left: a.slice(0, 160), right: b.slice(0, 160) });
  }
  return { same, total: members.length, diffs };
}

function sec(ms) {
  return (ms / 1000).toFixed(2);
}

function kb(n) {
  return (n / 1024).toFixed(0);
}

function printTiming(title, result) {
  console.log(title);
  console.log(
    `  관측소 ${result.stationRequests}요청  ${sec(result.stationMs)}초  ${kb(result.stationBytes)}KB`
  );
  console.log(
    `  가용성 ${result.availRequests}요청  ${sec(result.availMs)}초  ${kb(result.availBytes)}KB`
  );
  console.log(`  합계 ${sec(result.totalMs)}초`);
}

function printCompare(label, availability, epochs) {
  console.log(
    `${label} 결과 일치  가용성 ${availability.same}/${availability.total}  관측소 구간 ${epochs.same}/${epochs.total}`
  );
  for (const diff of availability.diffs) {
    console.log(`  가용성 불일치 ${diff.key}`);
    console.log(`    기존 ${diff.left}`);
    console.log(`    변경 ${diff.right}`);
  }
  for (const diff of epochs.diffs) {
    console.log(`  관측소 구간 불일치 ${diff.key}`);
    console.log(`    기존 ${diff.left}`);
    console.log(`    변경 ${diff.right}`);
  }
}

function loadGroup(id) {
  const file = path.join(__dirname, '..', 'data', 'station-groups.json');
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  const group = (doc.groups || []).find((g) => g.id === id);
  if (!group) throw new Error(`그룹 없음: ${id}`);
  return group;
}

async function main() {
  const start = '2026-07-01T00:00:00Z';
  const end = '2026-10-01T00:00:00Z';
  const kg1 = uniqueMembers(loadGroup('kg1').members);
  const infra = uniqueMembers(loadGroup('infrasound').members);
  console.log(`기간 ${start} ~ ${end} (2026 Q3)`);
  console.log(`KG1 채널 ${kg1.length}, Infrasound 채널 ${infra.length}`);
  console.log(`기존 방식 동시 요청 ${OLD_CONCURRENCY}개 (브라우저 HTTP/1.1과 동일)`);
  console.log('');

  const sample = kg1.slice(0, 18);
  console.log(`--- 일치 확인: KG1 ${sample.length}채널 ---`);
  const sampleOld = await fetchOld(sample, start, end, '샘플 기존');
  const sampleNew = await fetchNew(sample, start, end, '샘플 변경');
  const sampleAvail = compareMaps(sample, sampleOld.spans, sampleNew.spans, spanFingerprint);
  const sampleEpochs = compareMaps(sample, sampleOld.epochs, sampleNew.epochs, epochFingerprint);
  printTiming('샘플 기존', sampleOld);
  printTiming('샘플 변경', sampleNew);
  printCompare('샘플', sampleAvail, sampleEpochs);
  if (sampleAvail.same !== sampleAvail.total || sampleEpochs.same !== sampleEpochs.total) {
    throw new Error('샘플 결과가 일치하지 않아 전체 측정을 중단했습니다.');
  }
  console.log('');

  console.log('--- KG1 전체: 기존 후 변경 (뒤 실행이 서버 캐시 이득을 볼 수 있음) ---');
  const kgOld = await fetchOld(kg1, start, end, 'KG1 기존');
  const kgNew = await fetchNew(kg1, start, end, 'KG1 변경');
  printTiming('KG1 기존', kgOld);
  printTiming('KG1 변경', kgNew);
  printCompare(
    'KG1',
    compareMaps(kg1, kgOld.spans, kgNew.spans, spanFingerprint),
    compareMaps(kg1, kgOld.epochs, kgNew.epochs, epochFingerprint)
  );
  console.log(`  시간비 기존/변경 = ${(kgOld.totalMs / Math.max(1, kgNew.totalMs)).toFixed(1)}배`);
  console.log('');

  console.log('--- Infrasound 전체: 변경 후 기존 (캐시 이득이 기존 쪽에 감) ---');
  const infNew = await fetchNew(infra, start, end, 'Infrasound 변경');
  const infOld = await fetchOld(infra, start, end, 'Infrasound 기존');
  printTiming('Infrasound 변경', infNew);
  printTiming('Infrasound 기존', infOld);
  printCompare(
    'Infrasound',
    compareMaps(infra, infOld.spans, infNew.spans, spanFingerprint),
    compareMaps(infra, infOld.epochs, infNew.epochs, epochFingerprint)
  );
  console.log(`  시간비 기존/변경 = ${(infOld.totalMs / Math.max(1, infNew.totalMs)).toFixed(1)}배`);
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
