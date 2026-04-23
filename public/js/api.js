/**
 * FDSNWS Availability API 래퍼 + Station API
 * CORS 시: 같은 출처로 서버를 띄운 뒤 ?useProxy=1 로 접속 (GET /api/* 프록시)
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
    return this._appConfig().availabilityPath || 'fdsnws/availability/1';
  },

  get stationPath() {
    return this._appConfig().stationPath || 'fdsnws/station/1';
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

  async extent(params = {}) {
    let u;
    try {
      u = new URL(`${this.availabilityBase}/extent`);
    } catch {
      throw new AppError('Extent: 잘못된 API 주소입니다.', { status: 400, code: 'BAD_URL' });
    }
    u.searchParams.set('format', 'json');
    ['network', 'station', 'location', 'channel', 'start', 'end'].forEach((key) => {
      if (params[key] != null && params[key] !== '') u.searchParams.set(key, params[key]);
    });
    return this._fetchJson(u.toString(), 'Extent API');
  },

  async query(params) {
    let url;
    try {
      url = new URL(`${this.availabilityBase}/query`);
    } catch {
      throw new AppError('Query: 잘못된 API 주소입니다.', { status: 400, code: 'BAD_URL' });
    }
    url.searchParams.set('format', 'json');
    ['network', 'station', 'location', 'channel', 'start', 'end'].forEach((key) => {
      if (params[key] != null && params[key] !== '') url.searchParams.set(key, params[key]);
    });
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
    ['network', 'station', 'location', 'channel', 'starttime', 'endtime'].forEach((key) => {
      if (params[key] != null && params[key] !== '') url.searchParams.set(key, params[key]);
    });
    let res;
    try {
      res = await fetch(url.toString());
    } catch (e) {
      throw new AppError(`Station API: 네트워크 오류 (${e && e.message ? e.message : '연결 실패'})`, {
        status: 0,
        code: 'NETWORK_ERROR',
      });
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
    if (parseError) return [];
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
      const location = (typeof locAttr === 'string' ? locAttr : '').trim();
      const startDate = (chEl.getAttribute && chEl.getAttribute('startDate')) || null;
      const endDate = (chEl.getAttribute && chEl.getAttribute('endDate')) || null;
      out.push({
        network,
        station,
        location: location === '' ? '--' : location,
        channel,
        startDate,
        endDate: endDate || null,
      });
    }
    return out;
  },
};
