/**
 * /api/gnss 조회와 응답 해석.
 */
(function (global) {
  const time = typeof module === 'object' && module.exports ? require('../core/time') : global.AvailTime;

  function apiRoot() {
    return '/api/gnss';
  }

  function availabilityUrl(kind, params) {
    const query = new URLSearchParams();
    query.set('sta', params.sta.trim());
    query.set('start', params.start);
    query.set('end', params.end);
    query.set('threshold', String(params.threshold));
    query.set('orderby', params.orderby);
    return `${apiRoot()}/availability/${kind}?${query.toString()}`;
  }

  function toQuery(draft) {
    const start = time.fromUtcInput(draft.start);
    const end = time.fromUtcInput(draft.end);
    if (!start || !end) return { ok: false, message: '시작·종료 시각 형식이 올바르지 않습니다.' };
    if (Date.parse(end) <= Date.parse(start)) {
      return { ok: false, message: '종료 시각은 시작 시각보다 뒤여야 합니다.' };
    }
    if (!Number.isFinite(draft.threshold) || draft.threshold < 0 || draft.threshold > 100) {
      return { ok: false, message: '임계값은 0에서 100 사이여야 합니다.' };
    }
    return {
      ok: true,
      params: {
        sta: draft.sta.trim(),
        start,
        end,
        threshold: draft.threshold,
        orderby: draft.orderby,
      },
    };
  }

  async function fetchQuery(params, signal) {
    return parseRows(await getJson(availabilityUrl('query', params), signal));
  }

  async function fetchStations(signal) {
    const body = await getJson(`${apiRoot()}/stations`, signal);
    if (!isRecord(body) || !Array.isArray(body.stations)) {
      throw new Error('관측소 목록 응답이 올바르지 않습니다.');
    }
    return body.stations.filter((item) => typeof item === 'string' && item.trim() !== '');
  }

  async function fetchGroups(signal) {
    const body = await getJson(`${apiRoot()}/station-groups`, signal);
    return parseGroups(body);
  }

  async function saveGroups(groups, signal) {
    let response;
    try {
      response = await fetch(`${apiRoot()}/station-groups`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ groups }),
        signal,
      });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new TypeError('서버에 연결하지 못했습니다.');
    }
    const text = await response.text();
    const body = text ? JSON.parse(text) : null;
    if (!response.ok) {
      const detail = isRecord(body) && typeof body.detail === 'string' ? body.detail : '';
      throw new Error(detail ? `그룹 저장 실패 (${response.status}): ${detail}` : `그룹 저장 실패 (${response.status})`);
    }
    return parseGroups(body);
  }

  function parseGroups(body) {
    if (!isRecord(body) || !Array.isArray(body.groups)) {
      throw new Error('그룹 설정 응답이 올바르지 않습니다.');
    }
    return body.groups.map((item) => {
      if (!isRecord(item) || typeof item.id !== 'string' || typeof item.name !== 'string') {
        throw new Error('그룹 항목이 올바르지 않습니다.');
      }
      const stations = Array.isArray(item.stations)
        ? item.stations.filter((station) => typeof station === 'string')
        : [];
      return { id: item.id, name: item.name, stations };
    });
  }

  function errorMessage(error) {
    if (isAbort(error)) return '';
    if (error instanceof TypeError) return '서버에 연결하지 못했습니다.';
    if (error instanceof Error && error.message) return error.message;
    return '조회에 실패했습니다.';
  }

  function parseRows(body) {
    const list = Array.isArray(body) ? body : isRecord(body) && Array.isArray(body.stations) ? body.stations : null;
    if (!list) throw new Error('조회 응답에 관측소 목록이 없습니다.');
    return list.map(parseRow);
  }

  function parseSummary(body) {
    if (!isRecord(body)) throw new Error('요약 응답이 올바르지 않습니다.');
    return {
      station_count: pickNumber(body, ['station_count'], '국 수'),
      stations_with_data: pickNumber(body, ['stations_with_data'], '점 있는 국 수'),
      stations_below_threshold: pickNumber(body, ['stations_below_threshold', 'below_threshold_count'], '임계값 미만 국 수'),
      gap_count: pickNumber(body, ['gap_count'], '갭 수'),
    };
  }

  async function getJson(url, signal) {
    let response;
    try {
      response = await fetch(url, { signal });
    } catch (error) {
      if (isAbort(error)) throw error;
      throw new TypeError('서버에 연결하지 못했습니다.');
    }
    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    if (!response.ok) {
      const detail = isRecord(body) && typeof body.detail === 'string' ? body.detail : '';
      throw new Error(detail ? `조회 실패 (${response.status}): ${detail}` : `조회 실패 (${response.status})`);
    }
    if (body == null) throw new Error('응답이 JSON이 아닙니다.');
    return body;
  }

  function parseRow(value) {
    if (!isRecord(value)) throw new Error('관측소 행 형식이 올바르지 않습니다.');
    const station = value.station;
    if (typeof station !== 'string' || station.trim() === '') {
      throw new Error('관측소 코드가 없습니다.');
    }
    if (!Array.isArray(value.timespans) || !Array.isArray(value.gaps)) {
      throw new Error('구간 목록이 올바르지 않습니다.');
    }
    return {
      station,
      value_min: nullableNumber(value.value_min, 'value_min'),
      value_max: nullableNumber(value.value_max, 'value_max'),
      gap_count: requiredNumber(value.gap_count, 'gap_count'),
      longest_gap_s: requiredNumber(value.longest_gap_s, 'longest_gap_s'),
      timespans: value.timespans.map(parseSpan),
      gaps: value.gaps.map(parseGap),
    };
  }

  function parseSpan(value) {
    if (!isRecord(value)) throw new Error('막대 형식이 올바르지 않습니다.');
    if (value.quality !== 'C' && value.quality !== 'P') throw new Error('quality는 C 또는 P여야 합니다.');
    return {
      start: requiredString(value.start, 'start'),
      end: requiredString(value.end, 'end'),
      quality: value.quality,
      hours: requiredNumber(value.hours, 'hours'),
      value: nullableNumber(value.value, 'value'),
    };
  }

  function parseGap(value) {
    if (!isRecord(value)) throw new Error('갭 형식이 올바르지 않습니다.');
    return {
      start: requiredString(value.start, 'start'),
      end: requiredString(value.end, 'end'),
      hours: requiredNumber(value.hours, 'hours'),
    };
  }

  function pickNumber(record, keys, label) {
    for (const key of keys) {
      const value = record[key];
      if (typeof value === 'number' && Number.isFinite(value)) return value;
      if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
    }
    throw new Error(`요약 응답에 ${label} 필드가 없습니다.`);
  }

  function requiredString(value, label) {
    if (typeof value !== 'string' || value.trim() === '') throw new Error(`${label} 값이 없습니다.`);
    return value;
  }

  function requiredNumber(value, label) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) return Number(value);
    throw new Error(`${label} 값이 숫자가 아닙니다.`);
  }

  function nullableNumber(value, label) {
    if (value == null) return null;
    return requiredNumber(value, label);
  }

  function isRecord(value) {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  function isAbort(error) {
    return (
      (error instanceof DOMException && error.name === 'AbortError') ||
      (error instanceof Error && error.name === 'AbortError')
    );
  }

  const api = {
    apiRoot,
    availabilityUrl,
    toQuery,
    fetchQuery,
    fetchStations,
    fetchGroups,
    saveGroups,
    errorMessage,
    parseRows,
    parseSummary,
  };
  global.GnssApi = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
