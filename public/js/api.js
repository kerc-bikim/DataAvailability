/**
 * FDSNWS Availability / Station API 래퍼
 * SeisComP 7.x: /fdsnws/availability/1 (문서의 ext/ 경로는 구버전·문서 표기; 7.4.0 소스는 availability 직하위)
 * CORS 시: ?useProxy=1 → 같은 출처 /api/* 프록시
 */
const FDSNWS = {
  _appConfig() {
    return typeof window !== 'undefined' && window.__APP_CONFIG__ ? window.__APP_CONFIG__ : {};
  },

  get baseUrl() {
    if (typeof window !== 'undefined' && /[?&]useProxy=1/.test(window.location.search) && window.location.origin) {
      return window.location.origin + '/api';
    }
    const base = this._appConfig().fdsnwsDirectBase || 'http://172.31.100.205:8080';
    return String(base).replace(/\/$/, '');
  },

  get availabilityPath() {
    // SeisComP 7.4.0: fdsnws/availability/1 (라이브 서버 version=1.0.5 확인)
    return this._appConfig().availabilityPath || 'fdsnws/availability/1';
  },

  get stationPath() {
    return this._appConfig().stationPath || 'fdsnws/station/1';
  },

  get availabilityMerge() {
    const cfg = this._appConfig();
    if (Object.prototype.hasOwnProperty.call(cfg, 'availabilityMerge')) {
      return String(cfg.availabilityMerge || '').trim();
    }
    return 'quality,samplerate,overlap';
  },

  get stationNodata() {
    const n = Number(this._appConfig().stationNodata);
    return n === 204 || n === 404 ? n : 204;
  },

  get availabilityBase() {
    const base = this.baseUrl.replace(/\/$/, '');
    const p = String(this.availabilityPath).replace(/^\//, '');
    return `${base}/${p}`;
  },

  get stationBase() {
    const base = this.baseUrl.replace(/\/$/, '');
    const p = String(this.stationPath).replace(/^\//, '');
    return `${base}/${p}`;
  },

  /** 빈 location → FDSN '--' (SeisComP도 수용). '00' 등은 그대로. */
  _locationParam(loc) {
    const n = typeof AvailTime !== 'undefined' ? AvailTime.normalizeLocation(loc) : String(loc == null ? '' : loc).trim();
    return n === '' ? '--' : n;
  },

  async _fetchJson(url, label) {
    let res;
    try {
      res = await fetch(url);
    } catch (e) {
      throw new AppError(`${label}: 네트워크 오류 (${e && e.message ? e.message : '연결 실패'})`, {
        status: 0,
        code: 'NETWORK_ERROR',
      });
    }
    // SeisComP / FDSN: 매칭 없음 → 204 No Content (본문 없음)
    if (res.status === 204) {
      return { datasources: [] };
    }
    const text = await res.text();
    if (!res.ok) {
      const parsed = AppError.fromJsonBody(text, res.status);
      throw new AppError(`${label}: ${parsed.message}`, {
        status: res.status,
        code: parsed.code || 'UPSTREAM_HTTP_ERROR',
      });
    }
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new AppError(`${label}: JSON이 아닌 응답입니다.`, {
        status: res.status,
        code: 'INVALID_JSON',
      });
    }
    if (!data || !Array.isArray(data.datasources)) {
      throw new AppError(`${label}: datasources 배열이 없거나 형식이 올바르지 않습니다.`, {
        status: res.status,
        code: 'INVALID_PAYLOAD',
      });
    }
    return data;
  },

  _applyCommonAvailabilityParams(url, params) {
    url.searchParams.set('format', 'json');
    // quality/samplerate 별 datasource 분리 방지 + overlap 병합 (차트·가용률 이중집계 완화)
    const merge = params.merge != null ? String(params.merge).trim() : this.availabilityMerge;
    if (merge) url.searchParams.set('merge', merge);
    ['network', 'station', 'channel', 'start', 'end', 'quality'].forEach((key) => {
      if (params[key] != null && params[key] !== '') url.searchParams.set(key, params[key]);
    });
    // 빈 location도 '--'로 명시 (파라미터 생략 시 해당 채널의 모든 location이 섞일 수 있음)
    if (Object.prototype.hasOwnProperty.call(params, 'location')) {
      url.searchParams.set('location', this._locationParam(params.location));
    }
  },

  async extent(params = {}) {
    let u;
    try {
      u = new URL(`${this.availabilityBase}/extent`);
    } catch {
      throw new AppError('Extent: 잘못된 API 주소입니다.', { status: 400, code: 'BAD_URL' });
    }
    this._applyCommonAvailabilityParams(u, params);
    return this._fetchJson(u.toString(), 'Extent API');
  },

  async query(params) {
    let url;
    try {
      url = new URL(`${this.availabilityBase}/query`);
    } catch {
      throw new AppError('Query: 잘못된 API 주소입니다.', { status: 400, code: 'BAD_URL' });
    }
    this._applyCommonAvailabilityParams(url, params);
    return this._fetchJson(url.toString(), 'Query API');
  },

  async station(params = {}) {
    let url;
    try {
      url = new URL(`${this.stationBase}/query`);
    } catch {
      throw new AppError('Station: 잘못된 API 주소입니다.', { status: 400, code: 'BAD_URL' });
    }
    url.searchParams.set('format', 'xml');
    url.searchParams.set('level', 'channel');
    url.searchParams.set('nodata', String(this.stationNodata));
    ['network', 'station', 'channel', 'starttime', 'endtime'].forEach((key) => {
      if (params[key] != null && params[key] !== '') url.searchParams.set(key, params[key]);
    });
    if (Object.prototype.hasOwnProperty.call(params, 'location')) {
      url.searchParams.set('location', this._locationParam(params.location));
    }
    let res;
    try {
      res = await fetch(url.toString());
    } catch (e) {
      throw new AppError(`Station API: 네트워크 오류 (${e && e.message ? e.message : '연결 실패'})`, {
        status: 0,
        code: 'NETWORK_ERROR',
      });
    }
    if (res.status === 204) {
      return '';
    }
    const text = await res.text();
    if (!res.ok) {
      const parsed = AppError.fromJsonBody(text, res.status);
      throw new AppError(`Station API: ${parsed.message}`, {
        status: res.status,
        code: parsed.code || 'STATION_HTTP_ERROR',
      });
    }
    return text;
  },

  parseStationXML(xmlText) {
    if (!xmlText || typeof xmlText !== 'string') return [];
    let doc;
    try {
      const parser = new DOMParser();
      doc = parser.parseFromString(xmlText, 'text/xml');
    } catch {
      return [];
    }
    const parseError = doc.querySelector('parsererror');
    if (parseError) {
      console.warn('parseStationXML: XML 파싱 오류', parseError.textContent && parseError.textContent.slice(0, 200));
      return [];
    }
    const out = [];
    const NS = 'http://www.fdsn.org/xml/station/1';
    let channels = doc.getElementsByTagNameNS(NS, 'Channel');
    if (channels.length === 0) {
      channels = doc.getElementsByTagName('Channel');
    }
    if (channels.length === 0) {
      const collected = [];
      const all = doc.getElementsByTagName('*');
      for (let i = 0; i < all.length; i++) {
        if (all[i].localName === 'Channel') collected.push(all[i]);
      }
      channels = collected;
    }
    function findAncestor(el, localName) {
      let p = el.parentNode;
      while (p && p.nodeType === 1) {
        if ((p.localName || p.nodeName).toLowerCase() === localName.toLowerCase()) return p;
        p = p.parentNode;
      }
      return null;
    }
    for (let i = 0; i < channels.length; i++) {
      const chEl = channels[i];
      if (!chEl || typeof chEl.getAttribute !== 'function') continue;
      const staEl = (chEl.closest && chEl.closest('Station')) || findAncestor(chEl, 'Station');
      const netEl = (chEl.closest && chEl.closest('Network')) || findAncestor(chEl, 'Network');
      let network = '';
      let station = '';
      if (netEl) network = (netEl.getAttribute && netEl.getAttribute('code')) || '';
      if (staEl) station = (staEl.getAttribute && staEl.getAttribute('code')) || '';
      const channel = (chEl.getAttribute && chEl.getAttribute('code')) || '';
      const locAttr = (chEl.getAttribute && chEl.getAttribute('locationCode')) || '';
      const location = AvailTime.normalizeLocation(typeof locAttr === 'string' ? locAttr : '');
      const startDate = (chEl.getAttribute && chEl.getAttribute('startDate')) || null;
      const endDate = (chEl.getAttribute && chEl.getAttribute('endDate')) || null;
      out.push({
        network,
        station,
        location: AvailTime.locationLabel(location),
        channel,
        startDate,
        endDate: endDate || null,
      });
    }
    return out;
  },
};
