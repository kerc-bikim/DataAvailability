/**
 * UI 연결: 시간/관측소 선택, extent 로드, query 호출, 차트·요약 갱신
 */
(function () {
  const startEl = document.getElementById('startDate');
  const endEl = document.getElementById('endDate');
  const networkEl = document.getElementById('networkCode');
  const stationEl = document.getElementById('stationCode');
  const channelEl = document.getElementById('channelCode');
  const loadExtentBtn = document.getElementById('loadExtentBtn');
  const extentErrorEl = document.getElementById('extentError');
  const channelListEl = document.getElementById('channelList');
  const selectAllBtn = document.getElementById('selectAllBtn');
  const deselectAllBtn = document.getElementById('deselectAllBtn');
  const queryBtn = document.getElementById('queryBtn');
  const mainErrorEl = document.getElementById('mainError');
  const loadingEl = document.getElementById('loadingIndicator');
  const resultsEl = document.querySelector('.results');
  const paginationControlsEl = document.getElementById('paginationControls');
  const paginationLabelEl = document.getElementById('paginationLabel');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');

  if (!startEl || !endEl || !networkEl || !channelListEl || !queryBtn || !loadExtentBtn) {
    console.error('Data Availability: 필수 DOM 요소가 없습니다.');
    return;
  }

  function parseYmdToUtcMs(ymd) {
    if (!ymd || typeof ymd !== 'string') return NaN;
    return new Date(ymd + 'T00:00:00Z').getTime();
  }

  function setDefaultDates() {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - 7);
    startEl.value = start.toISOString().slice(0, 10);
    endEl.value = end.toISOString().slice(0, 10);
    AppState.setDateRange(startEl.value, endEl.value);
  }

  function getDateRange() {
    const start = startEl.value;
    const end = endEl.value;
    if (!start || !end) return null;
    const startMs = parseYmdToUtcMs(start);
    const endMs = parseYmdToUtcMs(end);
    if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
    if (startMs > endMs) return null;
    return { start, end };
  }

  function showExtentError(err) {
    if (!extentErrorEl) return;
    if (err == null || err === '') {
      extentErrorEl.textContent = '';
      extentErrorEl.classList.remove('visible');
      return;
    }
    const e = err instanceof AppError ? err : AppError.fromUnknown(err, '오류가 발생했습니다.');
    extentErrorEl.textContent = e.message || '';
    extentErrorEl.classList.toggle('visible', !!e.message);
  }

  function showMainError(err) {
    if (!mainErrorEl) return;
    if (err == null || err === '') {
      mainErrorEl.textContent = '';
      mainErrorEl.classList.remove('visible');
      return;
    }
    const e = err instanceof AppError ? err : AppError.fromUnknown(err, '오류가 발생했습니다.');
    mainErrorEl.textContent = e.message || '';
    mainErrorEl.classList.toggle('visible', !!e.message);
  }

  function setLoading(on) {
    AppState.setLoading(on);
    if (!loadingEl) return;
    loadingEl.textContent = on ? '조회 중…' : '';
    loadingEl.classList.toggle('visible', on);
  }

  async function loadExtent() {
    const range = getDateRange();
    const network = (networkEl.value || '').trim();
    const station = (stationEl.value || '').trim();
    const channel = (channelEl.value || '').trim();
    if (!network) {
      showExtentError(new AppError('네트워크 코드를 입력하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showExtentError(null);
    setLoading(true);
    try {
      const params = { network };
      if (station) params.station = station;
      if (channel) params.channel = channel;
      if (range) {
        params.starttime = range.start + 'T00:00:00';
        params.endtime = range.end + 'T23:59:59';
      }
      const xmlText = await FDSNWS.station(params);
      const ds = FDSNWS.parseStationXML(xmlText);
      AppState.setExtentDatasources(ds);
      renderChannelList(ds);
      const uniqueCount = uniqNSLC(ds).length;
      if (uniqueCount === 0) {
        showExtentError(
          new AppError('조회된 채널이 없습니다. 네트워크·기간·필터를 확인하세요.', {
            status: 404,
            code: 'NO_CHANNELS',
          })
        );
        queryBtn.disabled = true;
      } else {
        showExtentError(null);
        queryBtn.disabled = false;
      }
    } catch (e) {
      const ae = e instanceof AppError ? e : AppError.fromUnknown(e, '채널 목록을 불러오지 못했습니다.');
      showExtentError(ae);
      AppState.setExtentDatasources([]);
      renderChannelList([]);
      queryBtn.disabled = true;
    } finally {
      setLoading(false);
    }
  }

  function uniqNSLC(datasources) {
    const seen = new Set();
    return (datasources || []).filter((d) => {
      if (!d || typeof d !== 'object') return false;
      const key = [d.network, d.station, d.location || '', d.channel].join('|');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function renderChannelList(datasources) {
    const unique = uniqNSLC(datasources);
    channelListEl.innerHTML = '';
    unique.forEach((d, i) => {
      if (!d || typeof d !== 'object') return;
      const id = 'ch-' + i;
      const label = [d.station, d.location || '--', d.channel].join(' ');
      const div = document.createElement('div');
      div.className = 'channel-item';
      div.style.animationDelay = i * 0.02 + 's';
      div.innerHTML = `
        <input type="checkbox" id="${id}" data-index="${i}" data-network="${DomEscape.escapeAttr(d.network)}" data-station="${DomEscape.escapeAttr(d.station)}" data-location="${DomEscape.escapeAttr(d.location || '')}" data-channel="${DomEscape.escapeAttr(d.channel)}" />
        <label for="${id}">${DomEscape.escapeHtml(label)}</label>
      `;
      channelListEl.appendChild(div);
    });
  }

  function getSelectedChannels() {
    const checkboxes = channelListEl.querySelectorAll('input[type="checkbox"]:checked');
    return Array.from(checkboxes).map((cb) => ({
      network: cb.dataset.network != null ? String(cb.dataset.network) : '',
      station: cb.dataset.station != null ? String(cb.dataset.station) : '',
      location: cb.dataset.location != null ? String(cb.dataset.location) : '',
      channel: cb.dataset.channel != null ? String(cb.dataset.channel) : '',
    }));
  }

  function updatePaginationUI() {
    if (!paginationControlsEl || !paginationLabelEl) return;
    if (AppState.hasMultiplePages()) {
      paginationControlsEl.style.display = 'flex';
      const size = AppState.pageSize;
      const total = AppState.totalChannelCount;
      const page = AppState.currentPage;
      const start = (page - 1) * size + 1;
      const end = Math.min(page * size, total);
      paginationLabelEl.textContent = '채널 ' + start + '–' + end + ' / 전체 ' + total;
      if (prevPageBtn) prevPageBtn.disabled = page <= 1;
      if (nextPageBtn) nextPageBtn.disabled = page >= AppState.getTotalPages();
    } else {
      paginationControlsEl.style.display = 'none';
    }
  }

  function nslcKey(network, station, location, channel) {
    let loc = (location === '--' ? '' : (location || '')).trim();
    if (loc === '00') loc = '';
    return [network, station, loc, channel].join('|');
  }

  function stationEpochMs(value) {
    if (value == null || value === '') return null;
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? null : t;
  }

  function buildStationBoundsFromExtent(extentDatasources) {
    const map = new Map();
    (extentDatasources || []).forEach((c) => {
      if (!c || typeof c !== 'object') return;
      if (c.startDate == null && c.endDate == null) return;
      const startMs = stationEpochMs(c.startDate);
      const endMs = stationEpochMs(c.endDate);
      const bounds = { startMs, endMs };
      const k = nslcKey(c.network, c.station, c.location || '', c.channel);
      map.set(k, bounds);
      const kNorm = nslcKey(c.network, c.station, '', c.channel);
      if (kNorm !== k) map.set(kNorm, bounds);
    });
    return map;
  }

  async function fetchStationBoundsMap(toQuery) {
    const map = buildStationBoundsFromExtent(AppState.extentDatasources);
    const seen = new Set();
    const list = [];
    toQuery.forEach((nslc) => {
      const key = nslcKey(nslc.network, nslc.station, nslc.location || '', nslc.channel);
      if (seen.has(key)) return;
      seen.add(key);
      if (map.has(key) || map.has(nslcKey(nslc.network, nslc.station, '', nslc.channel))) return;
      list.push({
        network: nslc.network,
        station: nslc.station,
        location: nslc.location === '--' ? '' : nslc.location || '',
        channel: nslc.channel,
      });
    });
    for (const nslc of list) {
      try {
        const params = {
          network: nslc.network,
          station: nslc.station,
        };
        if (nslc.channel) params.channel = nslc.channel;
        if (nslc.location !== undefined && nslc.location !== '') params.location = nslc.location;
        const xmlText = await FDSNWS.station(params);
        const channels = FDSNWS.parseStationXML(xmlText);
        channels.forEach((c) => {
          if (!c || typeof c !== 'object') return;
          const startMs = stationEpochMs(c.startDate);
          const endMs = stationEpochMs(c.endDate);
          const bounds = { startMs, endMs };
          const k = nslcKey(c.network, c.station, c.location, c.channel);
          map.set(k, bounds);
          const kNorm = nslcKey(c.network, c.station, '', c.channel);
          if (kNorm !== k) map.set(kNorm, bounds);
        });
      } catch (err) {
        /* 폴백: 해당 채널은 구간 제한 없음 */
      }
    }
    return map;
  }

  /**
   * Availability query가 빈 배열/오류일 때도 차트에 행을 남기고 전 구간을 Gap으로 표시
   */
  function emptyAvailabilityDatasource(nslc) {
    const locRaw = nslc.location != null ? String(nslc.location).trim() : '';
    const location = locRaw === '' || locRaw === '--' ? '--' : locRaw;
    return {
      network: nslc.network,
      station: nslc.station,
      location,
      channel: nslc.channel,
      timespans: [],
    };
  }

  function mergeStationBoundsIntoResults(results, stationBoundsMap) {
    (results || []).forEach((ds) => {
      if (!ds || typeof ds !== 'object') return;
      let key = nslcKey(ds.network, ds.station, ds.location || '', ds.channel);
      let bounds = stationBoundsMap.get(key);
      if (!bounds) {
        key = nslcKey(ds.network, ds.station, '', ds.channel);
        bounds = stationBoundsMap.get(key);
      }
      if (bounds) {
        ds.stationStart = bounds.startMs;
        ds.stationEnd = bounds.endMs;
      } else {
        ds.stationStart = null;
        ds.stationEnd = null;
      }
    });
  }

  async function runQueryForCurrentPage() {
    const range = getDateRange();
    const selected = getSelectedChannels();
    if (!range || selected.length === 0) return;
    const toQuery = AppState.getChannelSliceForPage(selected);
    if (toQuery.length === 0) return;
    setLoading(true);
    const startStr = range.start + 'T00:00:00';
    const endStr = range.end + 'T23:59:59';
    const results = [];
    try {
      const stationBoundsMap = await fetchStationBoundsMap(toQuery);
      for (const nslc of toQuery) {
        try {
          const data = await FDSNWS.query({
            network: nslc.network,
            station: nslc.station,
            location: nslc.location,
            channel: nslc.channel,
            start: startStr,
            end: endStr,
          });
          const list = data.datasources || [];
          if (list.length === 0) {
            results.push(emptyAvailabilityDatasource(nslc));
          } else {
            list.forEach((ds) => results.push(ds));
          }
        } catch {
          results.push(emptyAvailabilityDatasource(nslc));
        }
      }
      mergeStationBoundsIntoResults(results, stationBoundsMap);
      AppState.setQueryResults(results);
      AppState.setDateRange(range.start, range.end);
      try {
        AvailabilityChart.render(results, range.start, range.end);
        Summary.renderFinalAvailabilityTable(results, range.start, range.end);
      } catch (uiErr) {
        const ue = uiErr instanceof AppError ? uiErr : AppError.fromUnknown(uiErr, '결과 화면을 표시하는 중 오류가 발생했습니다.');
        showMainError(ue);
      }
      updatePaginationUI();
      resultsEl && resultsEl.classList.add('visible');
    } catch (e) {
      const ae = e instanceof AppError ? e : AppError.fromUnknown(e, '가용성 조회에 실패했습니다.');
      showMainError(ae);
      AppState.setQueryResults([]);
      try {
        AvailabilityChart.render([], range.start, range.end);
        Summary.renderFinalAvailabilityTable([], range.start, range.end);
      } catch (_) {
        /* ignore */
      }
      updatePaginationUI();
      resultsEl && resultsEl.classList.add('visible');
    } finally {
      setLoading(false);
    }
  }

  async function runQuery() {
    const range = getDateRange();
    const selected = getSelectedChannels();
    if (!range) {
      showMainError(new AppError('시작일·종료일을 올바르게 선택하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    if (selected.length === 0) {
      showMainError(new AppError('채널을 하나 이상 선택하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const invalidSel = selected.some((c) => !(c.network && c.station && c.channel));
    if (invalidSel) {
      showMainError(
        new AppError('선택한 채널 정보가 불완전합니다. 채널 목록을 다시 불러오세요.', {
          status: 400,
          code: 'VALIDATION',
        })
      );
      return;
    }
    showMainError(null);
    AppState.setCurrentPage(1);
    AppState.setTotalChannelCount(selected.length);
    await runQueryForCurrentPage();
  }

  function selectAll() {
    if (!channelListEl) return;
    channelListEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = true));
  }
  function deselectAll() {
    if (!channelListEl) return;
    channelListEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false));
  }

  startEl.addEventListener('change', () => {
    const r = getDateRange();
    if (r) AppState.setDateRange(r.start, r.end);
  });
  endEl.addEventListener('change', () => {
    const r = getDateRange();
    if (r) AppState.setDateRange(r.start, r.end);
  });
  loadExtentBtn.addEventListener('click', loadExtent);
  selectAllBtn.addEventListener('click', selectAll);
  deselectAllBtn.addEventListener('click', deselectAll);
  queryBtn.addEventListener('click', runQuery);
  if (prevPageBtn) {
    prevPageBtn.addEventListener('click', () => {
      if (AppState.currentPage <= 1) return;
      AppState.setCurrentPage(AppState.currentPage - 1);
      runQueryForCurrentPage();
    });
  }
  if (nextPageBtn) {
    nextPageBtn.addEventListener('click', () => {
      if (AppState.currentPage >= AppState.getTotalPages()) return;
      AppState.setCurrentPage(AppState.currentPage + 1);
      runQueryForCurrentPage();
    });
  }

  setDefaultDates();
})();
