/**
 * FDSN GET 묶음 조회.
 * 네트워크·location이 같은 채널을 관측소 묶음으로 나눈다.
 * 쉼표 파라미터는 조합(곱)으로 해석되므로, 응답은 요청한 NSLC만 남긴다.
 */
(function (root) {
  const DEFAULT_CHUNK = 80;
  const DEFAULT_CONCURRENCY = 3;

  function normalizeLocation(loc) {
    const raw = loc == null ? '' : String(loc).trim();
    if (raw === '' || raw === '--') return '';
    return raw;
  }

  function memberKey(m) {
    return [m.network, m.station, normalizeLocation(m.location), m.channel].join('|');
  }

  function isUsableMember(m) {
    return !!(m && m.network && m.station && m.channel);
  }

  function chunk(arr, size) {
    const out = [];
    const n = Math.max(1, size | 0);
    for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
    return out;
  }

  /**
   * @param {Array<{network:string,station:string,location:string,channel:string}>} members
   * @param {number} [chunkSize]
   * @returns {Array<{network:string,location:string,stations:string[],channels:string[],members:object[]}>}
   */
  function buildJobs(members, chunkSize) {
    const unique = [];
    const seen = new Set();
    for (const m of members || []) {
      if (!isUsableMember(m)) continue;
      const key = memberKey(m);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(m);
    }
    const grouped = new Map();
    for (const m of unique) {
      const gk = String(m.network) + '\n' + normalizeLocation(m.location);
      if (!grouped.has(gk)) grouped.set(gk, []);
      grouped.get(gk).push(m);
    }
    const jobs = [];
    const size = chunkSize || DEFAULT_CHUNK;
    for (const list of grouped.values()) {
      const stations = [...new Set(list.map((m) => m.station))];
      for (const stationChunk of chunk(stations, size)) {
        const allow = new Set(stationChunk);
        const subset = list.filter((m) => allow.has(m.station));
        jobs.push({
          network: subset[0].network,
          location: normalizeLocation(subset[0].location),
          stations: stationChunk.slice(),
          channels: [...new Set(subset.map((m) => m.channel))],
          members: subset,
        });
      }
    }
    return jobs;
  }

  function indexDatasources(datasources, wanted) {
    const map = new Map();
    for (const ds of datasources || []) {
      if (!ds) continue;
      const key = [ds.network, ds.station, normalizeLocation(ds.location), ds.channel].join('|');
      if (wanted && !wanted.has(key)) continue;
      const spans = Array.isArray(ds.timespans) ? ds.timespans : [];
      if (!map.has(key)) map.set(key, []);
      const bucket = map.get(key);
      for (const span of spans) bucket.push(span);
    }
    return map;
  }

  function epochMs(value) {
    if (value == null || value === '') return null;
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? null : t;
  }

  function indexEpochs(channels, wanted) {
    const map = new Map();
    for (const c of channels || []) {
      if (!c) continue;
      const key = [c.network, c.station, normalizeLocation(c.location), c.channel].join('|');
      if (wanted && !wanted.has(key)) continue;
      if (c.startDate == null && c.endDate == null) continue;
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ startMs: epochMs(c.startDate), endMs: epochMs(c.endDate) });
    }
    return map;
  }

  async function runPool(items, limit, fn) {
    const list = items || [];
    const ret = new Array(list.length);
    let cursor = 0;
    const workers = Math.max(1, Math.min(limit || DEFAULT_CONCURRENCY, list.length || 1));
    if (list.length === 0) return ret;
    async function worker() {
      while (cursor < list.length) {
        const i = cursor;
        cursor += 1;
        ret[i] = await fn(list[i], i);
      }
    }
    await Promise.all(Array.from({ length: Math.min(workers, list.length) }, () => worker()));
    return ret;
  }

  const api = {
    DEFAULT_CHUNK,
    DEFAULT_CONCURRENCY,
    normalizeLocation,
    memberKey,
    isUsableMember,
    buildJobs,
    indexDatasources,
    indexEpochs,
    runPool,
  };
  root.FdsnBatch = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
