/**
 * UI 연결: 시간/관측소 선택, Station으로 채널 목록, Availability query, 차트·요약
 * - 재진입 방어: inFlight 플래그 + 관련 버튼 disable
 * - 204(무자료)는 빈 timespan, 실제 HTTP/네트워크 오류는 사용자에게 표시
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
  const resultsEl = document.getElementById('availResults') || document.querySelector('.results');
  const emptyStateEl = document.getElementById('availEmptyState');
  const selectCountEl = document.getElementById('channelSelectCount');
  const channelListHintEl = document.getElementById('channelListHint');
  const queryHintEl = document.getElementById('queryHint');
  const paginationControlsEl = document.getElementById('paginationControls');
  const paginationLabelEl = document.getElementById('paginationLabel');
  const prevPageBtn = document.getElementById('prevPageBtn');
  const nextPageBtn = document.getElementById('nextPageBtn');

  if (!startEl || !endEl || !networkEl || !channelListEl || !queryBtn || !loadExtentBtn) {
    console.error('Data Availability: 필수 DOM 요소가 없습니다.');
    return;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toLocalYmd(d) {
    return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  }

  function parseYmdToUtcMs(ymd) {
    if (!ymd || typeof ymd !== 'string') return NaN;
    return new Date(ymd + 'T00:00:00Z').getTime();
  }

  function defaultRangeDays() {
    const n = Number(
      typeof window !== 'undefined' && window.__APP_CONFIG__ && window.__APP_CONFIG__.defaultRangeDays
    );
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : 7;
  }

  function setDefaultDates() {
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - defaultRangeDays());
    startEl.value = toLocalYmd(start);
    endEl.value = toLocalYmd(end);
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

  function setLoading(on, text) {
    AppState.setLoading(on);
    if (!loadingEl) return;
    loadingEl.textContent = on ? text || '조회 중…' : '';
    loadingEl.classList.toggle('visible', on);
  }

  function updateSelectionUi() {
    const selected = getSelectedChannels().length;
    const listed = channelListEl.querySelectorAll('input[type="checkbox"]').length;
    if (selectCountEl) {
      selectCountEl.textContent = listed > 0 ? `선택 ${selected}개 / ${listed}개` : '선택 0개';
    }
    if (channelListHintEl) {
      channelListHintEl.hidden = listed > 0;
    }
    const range = getDateRange();
    const canQuery = !AppState.inFlight && !!range && selected > 0;
    queryBtn.disabled = !canQuery;
    if (queryHintEl) {
      if (!range) {
        queryHintEl.textContent = '1단계에서 시작일·종료일을 선택하세요.';
      } else if (listed === 0) {
        queryHintEl.textContent = '채널 목록을 불러온 뒤 조회할 채널을 선택하세요.';
      } else if (selected === 0) {
        queryHintEl.textContent = '채널을 하나 이상 선택한 뒤 가용성 조회를 누르세요.';
      } else {
        queryHintEl.textContent = `${selected}개 채널을 조회할 준비가 되었습니다.`;
      }
    }
  }

  function showResultsPanel(on) {
    if (resultsEl) {
      resultsEl.hidden = !on;
      resultsEl.classList.toggle('visible', !!on);
    }
    if (emptyStateEl) emptyStateEl.hidden = !!on;
  }

  function setInFlight(on) {
    AppState.setInFlight(on);
    const disabled = !!on;
    loadExtentBtn.disabled = disabled;
    if (prevPageBtn) prevPageBtn.disabled = disabled || AppState.currentPage <= 1;
    if (nextPageBtn) nextPageBtn.disabled = disabled || AppState.currentPage >= AppState.getTotalPages();
    updateSelectionUi();
  }

  async function loadExtent() {
    if (AppState.inFlight) return;
    const range = getDateRange();
    const network = (networkEl.value || '').trim();
    const station = (stationEl.value || '').trim();
    const channel = (channelEl.value || '').trim();
    if (!network) {
      showExtentError(new AppError('네트워크 코드를 입력하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showExtentError(null);
    setInFlight(true);
    setLoading(true);
    try {
      const params = { network };
      if (station) params.station = station;
      if (channel) params.channel = channel;
      if (range) {
        params.starttime = range.start + 'T00:00:00';
        // Station endtime도 배타적 다음날 00:00 권장 (당일 포함)
        params.endtime = AvailTime.utcExclusiveEndIso(range.end);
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
      } else {
        showExtentError(null);
      }
    } catch (e) {
      const ae = e instanceof AppError ? e : AppError.fromUnknown(e, '채널 목록을 불러오지 못했습니다.');
      showExtentError(ae);
      AppState.setExtentDatasources([]);
      renderChannelList([]);
    } finally {
      setLoading(false);
      setInFlight(false);
    }
  }

  function uniqNSLC(datasources) {
    const seen = new Set();
    return (datasources || []).filter((d) => {
      if (!d || typeof d !== 'object') return false;
      const key = nslcKey(d.network, d.station, d.location, d.channel);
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
      const label = [d.station, AvailTime.locationLabel(d.location), d.channel].join(' ');
      const div = document.createElement('div');
      div.className = 'channel-item';
      div.innerHTML = `
        <input type="checkbox" id="${id}" data-index="${i}" data-network="${DomEscape.escapeAttr(d.network)}" data-station="${DomEscape.escapeAttr(d.station)}" data-location="${DomEscape.escapeAttr(AvailTime.locationLabel(d.location))}" data-channel="${DomEscape.escapeAttr(d.channel)}" />
        <label for="${id}">${DomEscape.escapeHtml(label)}</label>
      `;
      channelListEl.appendChild(div);
    });
    updateSelectionUi();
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
      if (prevPageBtn) prevPageBtn.disabled = AppState.inFlight || page <= 1;
      if (nextPageBtn) nextPageBtn.disabled = AppState.inFlight || page >= AppState.getTotalPages();
    } else {
      paginationControlsEl.style.display = 'none';
    }
  }

  /** '' 과 '--' 만 동일. location '00' 은 별도 코드로 유지 */
  function nslcKey(network, station, location, channel) {
    const loc = AvailTime.normalizeLocation(location);
    return [network || '', station || '', loc, channel || ''].join('|');
  }

  function stationEpochMs(value) {
    if (value == null || value === '') return null;
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? null : t;
  }

  function pushEpoch(map, key, startMs, endMs) {
    if (startMs == null && endMs == null) return;
    let list = map.get(key);
    if (!list) {
      list = [];
      map.set(key, list);
    }
    list.push({ startMs: startMs == null ? null : startMs, endMs: endMs == null ? null : endMs });
  }

  /** 동일 NSLC의 모든 StationXML epoch를 수집 (덮어쓰지 않음) */
  function buildStationEpochsMap(extentDatasources) {
    const map = new Map();
    (extentDatasources || []).forEach((c) => {
      if (!c || typeof c !== 'object') return;
      if (c.startDate == null && c.endDate == null) return;
      pushEpoch(
        map,
        nslcKey(c.network, c.station, c.location, c.channel),
        stationEpochMs(c.startDate),
        stationEpochMs(c.endDate)
      );
    });
    return map;
  }

  async function fetchStationEpochsMap(toQuery) {
    const map = buildStationEpochsMap(AppState.extentDatasources);
    const seen = new Set();
    const list = [];
    toQuery.forEach((nslc) => {
      const key = nslcKey(nslc.network, nslc.station, nslc.location, nslc.channel);
      if (seen.has(key)) return;
      seen.add(key);
      if (map.has(key)) return;
      list.push({
        network: nslc.network,
        station: nslc.station,
        location: AvailTime.normalizeLocation(nslc.location),
        channel: nslc.channel,
      });
    });
    const jobs = FdsnBatch.buildJobs(list.filter((m) => FdsnBatch.isUsableMember(m)));
    await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
      const wanted = new Set(job.members.map((m) => nslcKey(m.network, m.station, m.location, m.channel)));
      try {
        const xmlText = await FDSNWS.station({
          network: job.network,
          station: job.stations.join(','),
          location: job.location,
          channel: job.channels.join(','),
        });
        const channels = FDSNWS.parseStationXML(xmlText);
        channels.forEach((c) => {
          if (!c || typeof c !== 'object') return;
          const key = nslcKey(c.network, c.station, c.location, c.channel);
          if (!wanted.has(key)) return;
          pushEpoch(map, key, stationEpochMs(c.startDate), stationEpochMs(c.endDate));
        });
      } catch (err) {
        await FdsnBatch.runPool(job.members, 6, async (nslc) => {
          try {
            const params = {
              network: nslc.network,
              station: nslc.station,
              location: nslc.location,
            };
            if (nslc.channel) params.channel = nslc.channel;
            const xmlText = await FDSNWS.station(params);
            const channels = FDSNWS.parseStationXML(xmlText);
            channels.forEach((c) => {
              if (!c || typeof c !== 'object') return;
              pushEpoch(
                map,
                nslcKey(c.network, c.station, c.location, c.channel),
                stationEpochMs(c.startDate),
                stationEpochMs(c.endDate)
              );
            });
          } catch (oneErr) {
            console.warn('fetchStationEpochsMap fallback (no epochs)', nslc, oneErr && oneErr.message);
          }
        });
        console.warn('fetchStationEpochsMap batch failed; retried per channel', err && err.message);
      }
    });
    return map;
  }

  async function queryOneAvailability(nslc, startStr, endStr) {
    const data = await FDSNWS.query({
      network: nslc.network,
      station: nslc.station,
      location: nslc.location,
      channel: nslc.channel,
      start: startStr,
      end: endStr,
    });
    const list = data.datasources || [];
    return list.length === 0 ? [emptyAvailabilityDatasource(nslc)] : list;
  }

  /** 선택 채널의 가용성을 네트워크·location 묶음으로 조회하고, 선택 순서를 유지한다. */
  async function fetchAvailabilityRows(toQuery, startStr, endStr) {
    const buckets = new Map();
    const unique = [];
    const seen = new Set();
    for (const nslc of toQuery) {
      const key = nslcKey(nslc.network, nslc.station, nslc.location, nslc.channel);
      if (seen.has(key)) continue;
      seen.add(key);
      if (!FdsnBatch.isUsableMember(nslc)) {
        buckets.set(key, {
          ok: false,
          nslc,
          rows: [emptyAvailabilityDatasource(nslc)],
          error: new AppError('채널 정보가 올바르지 않습니다.', { status: 400, code: 'VALIDATION' }),
        });
        continue;
      }
      unique.push(nslc);
      buckets.set(key, { ok: true, nslc, rows: [emptyAvailabilityDatasource(nslc)] });
    }
    const jobs = FdsnBatch.buildJobs(unique);
    await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
      const wanted = new Set(job.members.map((m) => nslcKey(m.network, m.station, m.location, m.channel)));
      try {
        const data = await FDSNWS.query({
          network: job.network,
          station: job.stations.join(','),
          location: job.location,
          channel: job.channels.join(','),
          start: startStr,
          end: endStr,
        });
        const grouped = new Map();
        for (const ds of data.datasources || []) {
          const key = nslcKey(ds.network, ds.station, ds.location, ds.channel);
          if (!wanted.has(key)) continue;
          if (!grouped.has(key)) grouped.set(key, []);
          grouped.get(key).push(ds);
        }
        job.members.forEach((m) => {
          const key = nslcKey(m.network, m.station, m.location, m.channel);
          const rows = grouped.get(key);
          buckets.set(key, {
            ok: true,
            nslc: m,
            rows: rows && rows.length ? rows : [emptyAvailabilityDatasource(m)],
          });
        });
      } catch (err) {
        console.warn('availability batch failed; retrying per channel', err && err.message);
        await FdsnBatch.runPool(job.members, 6, async (m) => {
          const key = nslcKey(m.network, m.station, m.location, m.channel);
          try {
            buckets.set(key, { ok: true, nslc: m, rows: await queryOneAvailability(m, startStr, endStr) });
          } catch (oneErr) {
            const ae = oneErr instanceof AppError ? oneErr : AppError.fromUnknown(oneErr, 'Query 실패');
            buckets.set(key, { ok: false, nslc: m, rows: [emptyAvailabilityDatasource(m)], error: ae });
          }
        });
      }
    });

    const results = [];
    const failures = [];
    for (const nslc of toQuery) {
      const key = nslcKey(nslc.network, nslc.station, nslc.location, nslc.channel);
      const item = buckets.get(key);
      if (!item) continue;
      item.rows.forEach((ds) => results.push(ds));
      if (!item.ok) {
        failures.push(
          `${nslc.network}.${nslc.station}.${AvailTime.locationLabel(nslc.location)}.${nslc.channel}: ${item.error.message}`
        );
      }
    }
    return { results, failures };
  }

  function emptyAvailabilityDatasource(nslc) {
    return {
      network: nslc.network,
      station: nslc.station,
      location: AvailTime.locationLabel(nslc.location),
      channel: nslc.channel,
      timespans: [],
      stationEpochs: [],
    };
  }

  function mergeStationEpochsIntoResults(results, stationEpochsMap) {
    (results || []).forEach((ds) => {
      if (!ds || typeof ds !== 'object') return;
      const key = nslcKey(ds.network, ds.station, ds.location, ds.channel);
      const epochs = stationEpochsMap.get(key);
      ds.stationEpochs = Array.isArray(epochs) ? epochs.slice() : [];
      // 하위 호환: 단일 경계 필드
      if (ds.stationEpochs.length) {
        const starts = ds.stationEpochs.map((e) => e.startMs).filter((v) => v != null && Number.isFinite(v));
        const ends = ds.stationEpochs.map((e) => e.endMs).filter((v) => v != null && Number.isFinite(v));
        const hasOpenEnd = ds.stationEpochs.some((e) => e.endMs == null);
        ds.stationStart = starts.length ? Math.min(...starts) : null;
        ds.stationEnd = hasOpenEnd || ends.length === 0 ? null : Math.max(...ends);
      } else {
        ds.stationStart = null;
        ds.stationEnd = null;
      }
      ds.location = AvailTime.locationLabel(ds.location);
    });
  }

  function renderResults(results, range) {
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
    showResultsPanel(true);
  }

  async function runQueryForCurrentPage() {
    if (AppState.inFlight) return;
    const range = getDateRange();
    const selected = getSelectedChannels();
    if (!range || selected.length === 0) return;
    const toQuery = AppState.getChannelSliceForPage(selected);
    if (toQuery.length === 0) return;

    setInFlight(true);
    setLoading(true, `채널 ${toQuery.length}개 묶음 조회 중…`);
    AppState.setQueryResults([]);
    const startStr = range.start + 'T00:00:00';
    const endStr = AvailTime.utcExclusiveEndIso(range.end);
    try {
      let stationEpochsMap;
      try {
        stationEpochsMap = await fetchStationEpochsMap(toQuery);
      } catch (boundsErr) {
        console.warn('fetchStationEpochsMap failed; continuing without epochs', boundsErr && boundsErr.message);
        stationEpochsMap = new Map();
      }

      const availability = await fetchAvailabilityRows(toQuery, startStr, endStr);
      const results = availability.results;
      const failures = availability.failures;

      mergeStationEpochsIntoResults(results, stationEpochsMap);
      if (failures.length > 0) {
        const preview = failures.slice(0, 3).join(' | ');
        const more = failures.length > 3 ? ` 외 ${failures.length - 3}건` : '';
        showMainError(
          new AppError(`일부 채널 조회 실패 (${failures.length}/${toQuery.length}): ${preview}${more}`, {
            status: 502,
            code: 'PARTIAL_QUERY_FAILURE',
          })
        );
      } else {
        showMainError(null);
      }
      renderResults(results, range);
    } catch (e) {
      const ae = e instanceof AppError ? e : AppError.fromUnknown(e, '가용성 조회에 실패했습니다.');
      showMainError(ae);
      const placeholders = toQuery.map(emptyAvailabilityDatasource);
      renderResults(placeholders, range);
    } finally {
      setLoading(false);
      setInFlight(false);
    }
  }

  async function runQuery() {
    if (AppState.inFlight) return;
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
    updateSelectionUi();
  }
  function deselectAll() {
    if (!channelListEl) return;
    channelListEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.checked = false));
    updateSelectionUi();
  }

  startEl.addEventListener('change', () => {
    const r = getDateRange();
    if (r) AppState.setDateRange(r.start, r.end);
    updateSelectionUi();
  });
  endEl.addEventListener('change', () => {
    const r = getDateRange();
    if (r) AppState.setDateRange(r.start, r.end);
    updateSelectionUi();
  });
  channelListEl.addEventListener('change', (ev) => {
    if (ev.target && ev.target.matches && ev.target.matches('input[type="checkbox"]')) {
      updateSelectionUi();
    }
  });
  loadExtentBtn.addEventListener('click', loadExtent);
  selectAllBtn.addEventListener('click', selectAll);
  deselectAllBtn.addEventListener('click', deselectAll);
  queryBtn.addEventListener('click', runQuery);
  if (prevPageBtn) {
    prevPageBtn.addEventListener('click', () => {
      if (AppState.inFlight) return;
      if (AppState.currentPage <= 1) return;
      AppState.setCurrentPage(AppState.currentPage - 1);
      runQueryForCurrentPage();
    });
  }
  if (nextPageBtn) {
    nextPageBtn.addEventListener('click', () => {
      if (AppState.inFlight) return;
      if (AppState.currentPage >= AppState.getTotalPages()) return;
      AppState.setCurrentPage(AppState.currentPage + 1);
      runQueryForCurrentPage();
    });
  }

  setDefaultDates();
  showResultsPanel(false);
  updateSelectionUi();
})();
