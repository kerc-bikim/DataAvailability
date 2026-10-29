/**
 * 분기 수신율 탭: 연/분기 선택 → 그룹별 월·분기·평균 표
 * 월/분기 수신율 클릭 시 해당 기간 가용성 차트 모달
 */
(function () {
  const yearEl = document.getElementById('quarterYear');
  const quarterEl = document.getElementById('quarterSelect');
  const queryBtn = document.getElementById('quarterlyQueryBtn');
  const exportBtn = document.getElementById('quarterlyExportBtn');
  const errorEl = document.getElementById('quarterlyError');
  const loadingEl = document.getElementById('quarterlyLoading');
  const resultsEl = document.getElementById('quarterlyResults');
  const modalEl = document.getElementById('rateChartModal');
  const modalTitleEl = document.getElementById('rateChartModalTitle');
  const modalChartEl = document.getElementById('rateChartContainer');

  if (!yearEl || !quarterEl || !queryBtn || !resultsEl) return;

  let inFlight = false;
  /** @type {null | { year:number, quarter:number, months:number[], rangeStartMs:number, rangeEndMs:number, monthRanges:Array }} */
  let lastWindow = null;
  /**
   * 엑셀 내보내기용 마지막 조회 결과
   * @type {null | { year:number, quarter:number, months:number[], groups: Array<{id:string,name:string,groupAvg:number|null,rows:Array}> }}
   */
  let lastExport = null;
  /**
   * groupId|NET.STA → { station, channels: [{ member, timespans, epochs }] }
   * @type {Map<string, { station: string, channels: Array }>}
   */
  const stationCache = new Map();

  function showError(err) {
    if (!errorEl) return;
    if (err == null || err === '') {
      errorEl.textContent = '';
      errorEl.classList.remove('visible');
      return;
    }
    const e = err instanceof AppError ? err : AppError.fromUnknown(err, '오류가 발생했습니다.');
    errorEl.textContent = e.message || '';
    errorEl.classList.toggle('visible', !!e.message);
  }

  function setLoading(on, text) {
    if (!loadingEl) return;
    loadingEl.textContent = on ? text || '조회 중…' : '';
    loadingEl.classList.toggle('visible', on);
  }

  function fillYears() {
    const now = new Date();
    const y = now.getUTCFullYear();
    yearEl.innerHTML = '';
    for (let i = 0; i < 8; i++) {
      const yy = y - i;
      const opt = document.createElement('option');
      opt.value = String(yy);
      opt.textContent = String(yy);
      yearEl.appendChild(opt);
    }
    const q = Math.floor(now.getUTCMonth() / 3) + 1;
    yearEl.value = String(y);
    quarterEl.value = String(q);
  }

  function getQuarterWindow() {
    const year = Number(yearEl.value);
    const quarter = Number(quarterEl.value);
    if (!Number.isFinite(year) || ![1, 2, 3, 4].includes(quarter)) {
      throw new AppError('연도·분기를 올바르게 선택하세요.', { status: 400, code: 'VALIDATION' });
    }
    const startMonth = (quarter - 1) * 3;
    const months = [startMonth + 1, startMonth + 2, startMonth + 3];
    const rangeStartMs = Date.UTC(year, startMonth, 1, 0, 0, 0);
    const rangeEndMs = Date.UTC(year, startMonth + 3, 1, 0, 0, 0);
    const monthRanges = months.map((month) => {
      const startMs = Date.UTC(year, month - 1, 1, 0, 0, 0);
      const endMs = Date.UTC(year, month, 1, 0, 0, 0);
      return { month, startMs, endMs };
    });
    return { year, quarter, months, rangeStartMs, rangeEndMs, monthRanges };
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function msToYmd(ms) {
    const d = new Date(ms);
    return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
  }

  /** exclusive endMs → 포함 종료일 YYYY-MM-DD */
  function exclusiveEndToInclusiveYmd(endMs) {
    return msToYmd(endMs - 24 * 60 * 60 * 1000);
  }

  function stationEpochMs(value) {
    if (value == null || value === '') return null;
    const t = new Date(value).getTime();
    return Number.isNaN(t) ? null : t;
  }

  async function fetchEpochsForMembers(members) {
    const map = new Map();
    const unique = [];
    const seen = new Set();
    for (const m of members) {
      const key = [m.network, m.station, AvailTime.normalizeLocation(m.location), m.channel].join('|');
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(m);
    }
    await Promise.all(
      unique.map(async (m) => {
        const key = [m.network, m.station, AvailTime.normalizeLocation(m.location), m.channel].join('|');
        try {
          const params = {
            network: m.network,
            station: m.station,
            location: AvailTime.normalizeLocation(m.location),
            channel: m.channel,
          };
          const xml = await FDSNWS.station(params);
          const channels = FDSNWS.parseStationXML(xml);
          const epochs = [];
          channels.forEach((c) => {
            const k = [c.network, c.station, AvailTime.normalizeLocation(c.location), c.channel].join('|');
            if (k !== key) return;
            if (c.startDate == null && c.endDate == null) return;
            epochs.push({ startMs: stationEpochMs(c.startDate), endMs: stationEpochMs(c.endDate) });
          });
          map.set(key, epochs);
        } catch (_) {
          map.set(key, []);
        }
      })
    );
    return map;
  }

  function rateForTimespans(timespans, epochs, rangeStartMs, rangeEndMs) {
    const op = AvailTime.clipEpochsToRange(epochs, rangeStartMs, rangeEndMs);
    const total = AvailTime.totalMs(op);
    if (total <= 0) return null;
    const available = AvailTime.availableInsideEpochs(timespans, op);
    const availableMs = AvailTime.totalMs(available);
    let rate = (availableMs / total) * 100;
    if (!Number.isFinite(rate)) rate = 0;
    if (rate > 100) rate = 100;
    if (rate < 0) rate = 0;
    return AvailTime.roundRatePercent(rate);
  }

  function avg(nums) {
    const vals = nums.filter((n) => n != null && Number.isFinite(n));
    if (vals.length === 0) return null;
    return AvailTime.roundRatePercent(vals.reduce((a, b) => a + b, 0) / vals.length);
  }

  function formatRate(rate) {
    return AvailTime.formatRatePercent(rate);
  }

  function formatRateExport(rate) {
    const rounded = AvailTime.roundRatePercent(rate);
    if (rounded == null) return '';
    return rounded;
  }

  function setExportEnabled(on) {
    if (exportBtn) exportBtn.disabled = !on;
  }

  function xmlEscape(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function excelCell(value, type) {
    if (type === 'Number' && (value === '' || value == null || !Number.isFinite(Number(value)))) {
      return '<Cell><Data ss:Type="String"></Data></Cell>';
    }
    if (type === 'Number') {
      // StyleID Rate → 엑셀에서 항상 소수점 2자리 표시
      return `<Cell ss:StyleID="Rate"><Data ss:Type="Number">${Number(value).toFixed(2)}</Data></Cell>`;
    }
    return `<Cell><Data ss:Type="String">${xmlEscape(value == null ? '' : value)}</Data></Cell>`;
  }

  function sheetNameSafe(name) {
    const cleaned = String(name || 'Sheet')
      .replace(/[\\/*?:\[\]]/g, '_')
      .slice(0, 31);
    return cleaned || 'Sheet';
  }

  function buildExcelXml(payload) {
    const qLabel = `Q${payload.quarter}`;
    const monthHeaders = payload.months.map((m) => `${m}월`);
    const worksheets = payload.groups.map((g) => {
      const headerCells =
        excelCell('관측소', 'String') +
        monthHeaders.map((h) => excelCell(h, 'String')).join('') +
        excelCell(qLabel, 'String');
      const dataRows = (g.rows || [])
        .map((row) => {
          const cells =
            excelCell(row.station, 'String') +
            (row.monthRates || [])
              .map((r) => {
                const v = formatRateExport(r);
                return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
              })
              .join('') +
            (() => {
              const v = formatRateExport(row.quarterRate);
              return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
            })();
          return `<Row>${cells}</Row>`;
        })
        .join('');
      const avgRow =
        `<Row>` +
        excelCell('그룹 평균', 'String') +
        payload.months.map(() => excelCell('', 'String')).join('') +
        (() => {
          const v = formatRateExport(g.groupAvg);
          return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
        })() +
        `</Row>`;
      const meta =
        `<Row>${excelCell(`연도: ${payload.year}`, 'String')}</Row>` +
        `<Row>${excelCell(`분기: ${qLabel}`, 'String')}</Row>` +
        `<Row>${excelCell(`그룹: ${g.name}`, 'String')}</Row>` +
        `<Row></Row>`;
      return (
        `<Worksheet ss:Name="${xmlEscape(sheetNameSafe(g.name))}">` +
        `<Table>` +
        meta +
        `<Row>${headerCells}</Row>` +
        dataRows +
        avgRow +
        `</Table>` +
        `</Worksheet>`
      );
    });

    // 요약 시트: 전 그룹 한눈에
    const summaryHeader =
      excelCell('그룹', 'String') +
      excelCell('관측소', 'String') +
      monthHeaders.map((h) => excelCell(h, 'String')).join('') +
      excelCell(qLabel, 'String') +
      excelCell('그룹평균', 'String');
    const summaryRows = [];
    payload.groups.forEach((g) => {
      (g.rows || []).forEach((row) => {
        summaryRows.push(
          `<Row>` +
            excelCell(g.name, 'String') +
            excelCell(row.station, 'String') +
            (row.monthRates || [])
              .map((r) => {
                const v = formatRateExport(r);
                return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
              })
              .join('') +
            (() => {
              const v = formatRateExport(row.quarterRate);
              return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
            })() +
            (() => {
              const v = formatRateExport(g.groupAvg);
              return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
            })() +
            `</Row>`
        );
      });
    });
    const summarySheet =
      `<Worksheet ss:Name="요약">` +
      `<Table>` +
      `<Row>${excelCell(`${payload.year}년 ${qLabel} 분기 수신율`, 'String')}</Row>` +
      `<Row></Row>` +
      `<Row>${summaryHeader}</Row>` +
      summaryRows.join('') +
      `</Table>` +
      `</Worksheet>`;

    const styles =
      `<Styles>` +
      `<Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Bottom"/></Style>` +
      `<Style ss:ID="Rate"><NumberFormat ss:Format="0.00"/></Style>` +
      `</Styles>`;

    return (
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<?mso-application progid="Excel.Sheet"?>\n` +
      `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
      `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
      `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
      `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
      styles +
      summarySheet +
      worksheets.join('') +
      `</Workbook>`
    );
  }

  function downloadExcel() {
    if (!lastExport || !lastExport.groups || lastExport.groups.length === 0) {
      showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showError(null);
    const xml = buildExcelXml(lastExport);
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const fname = `분기수신율_${lastExport.year}_Q${lastExport.quarter}.xls`;
    a.href = url;
    a.download = fname;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function rateClass(rate) {
    if (rate == null || !Number.isFinite(rate)) return '';
    if (rate < 90) return 'rate-cell-low';
    if (rate < 98) return 'rate-cell-mid';
    return 'rate-cell-high';
  }

  function stationKey(m) {
    return `${m.network}.${m.station}`;
  }

  function cacheKey(groupId, station) {
    return `${groupId}|${station}`;
  }

  async function queryMemberAvailability(member, startIso, endIso) {
    const data = await FDSNWS.query({
      network: member.network,
      station: member.station,
      location: member.location,
      channel: member.channel,
      start: startIso,
      end: endIso,
    });
    const list = data.datasources || [];
    const timespans = [];
    list.forEach((ds) => {
      if (Array.isArray(ds.timespans)) {
        for (const span of ds.timespans) timespans.push(span);
      }
    });
    return timespans;
  }

  function rateButtonHtml(rate, attrs) {
    const cls = ['rate-click', rateClass(rate)].filter(Boolean).join(' ');
    const label = `${formatRate(rate)} %`;
    if (rate == null || !Number.isFinite(rate)) {
      return `<td class="${rateClass(rate)}">${DomEscape.escapeHtml(label)}</td>`;
    }
    const attrStr = Object.keys(attrs)
      .map((k) => `${k}="${DomEscape.escapeAttr(String(attrs[k]))}"`)
      .join(' ');
    return (
      `<td class="${cls}">` +
      `<button type="button" class="rate-link" ${attrStr} title="가용성 차트 보기">${DomEscape.escapeHtml(label)}</button>` +
      `</td>`
    );
  }

  function renderGroupCard(group, stationRows, monthLabels, quarterLabel) {
    const qRates = stationRows.map((r) => r.quarterRate).filter((n) => n != null);
    const groupAvg = avg(qRates);
    const head =
      '<thead><tr><th>관측소</th>' +
      monthLabels.map((m) => `<th>${m}월</th>`).join('') +
      `<th>${DomEscape.escapeHtml(quarterLabel)}</th></tr></thead>`;
    let body;
    if (stationRows.length === 0) {
      body =
        '<tbody><tr><td colspan="5" class="no-data">그룹에 등록된 채널이 없습니다. 그룹 설정 탭에서 추가하세요.</td></tr></tbody>';
    } else {
      body =
        '<tbody>' +
        stationRows
          .map((row) => {
            const cells = row.monthRates
              .map((rate, monthIdx) =>
                rateButtonHtml(rate, {
                  'data-group': group.id,
                  'data-station': row.station,
                  'data-scope': 'month',
                  'data-month-index': monthIdx,
                })
              )
              .join('');
            const qCell = rateButtonHtml(row.quarterRate, {
              'data-group': group.id,
              'data-station': row.station,
              'data-scope': 'quarter',
            });
            return `<tr><td>${DomEscape.escapeHtml(row.station)}</td>${cells}${qCell}</tr>`;
          })
          .join('') +
        '</tbody>';
    }
    const avgHtml =
      groupAvg == null
        ? '<p class="quarterly-group-avg">그룹 평균 분기 수신율: —</p>'
        : `<p class="quarterly-group-avg">그룹 평균 분기 수신율: <strong class="${rateClass(groupAvg)}">${formatRate(groupAvg)} %</strong></p>`;
    return (
      `<article class="quarterly-group-card" data-group-id="${DomEscape.escapeAttr(group.id)}">` +
      `<h2>${DomEscape.escapeHtml(group.name)}</h2>` +
      avgHtml +
      `<div class="summary-container"><table class="summary-table">${head}${body}</table></div>` +
      `</article>`
    );
  }

  function closeRateModal() {
    if (!modalEl) return;
    modalEl.setAttribute('hidden', '');
    AvailabilityChart.destroy('quarterly-modal');
    if (modalChartEl) modalChartEl.innerHTML = '';
  }

  function openRateModal(title, queryResults, startYmd, endYmd) {
    if (!modalEl || !modalChartEl) return;
    if (modalTitleEl) modalTitleEl.textContent = title;
    modalEl.removeAttribute('hidden');
    try {
      AvailabilityChart.render(queryResults, startYmd, endYmd, {
        container: modalChartEl,
        instanceKey: 'quarterly-modal',
      });
    } catch (e) {
      showError(e);
      closeRateModal();
    }
  }

  function showChartForClick(btn) {
    if (!lastWindow) {
      showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const groupId = btn.getAttribute('data-group') || '';
    const station = btn.getAttribute('data-station') || '';
    const scope = btn.getAttribute('data-scope') || 'month';
    const cached = stationCache.get(cacheKey(groupId, station));
    if (!cached || !cached.channels.length) {
      showError(new AppError('해당 관측소 차트 데이터가 없습니다. 다시 조회하세요.', { status: 404, code: 'NO_CACHE' }));
      return;
    }

    let startMs;
    let endMs;
    let periodLabel;
    if (scope === 'quarter') {
      startMs = lastWindow.rangeStartMs;
      endMs = lastWindow.rangeEndMs;
      periodLabel = `${lastWindow.year} Q${lastWindow.quarter}`;
    } else {
      const monthIdx = Number(btn.getAttribute('data-month-index'));
      const mr = lastWindow.monthRanges[monthIdx];
      if (!mr) {
        showError(new AppError('월 정보가 올바르지 않습니다.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      startMs = mr.startMs;
      endMs = mr.endMs;
      periodLabel = `${lastWindow.year}-${pad2(mr.month)}`;
    }

    const startYmd = msToYmd(startMs);
    const endYmd = exclusiveEndToInclusiveYmd(endMs);
    const queryResults = cached.channels.map((ch) => ({
      network: ch.member.network,
      station: ch.member.station,
      location: AvailTime.locationLabel(ch.member.location),
      channel: ch.member.channel,
      timespans: ch.timespans || [],
      stationEpochs: ch.epochs || [],
    }));

    openRateModal(`${station} · ${periodLabel} 가용성`, queryResults, startYmd, endYmd);
  }

  async function runQuery() {
    if (inFlight) return;
    showError(null);
    closeRateModal();
    let win;
    try {
      win = getQuarterWindow();
    } catch (e) {
      showError(e);
      return;
    }

    inFlight = true;
    queryBtn.disabled = true;
    setLoading(true, '그룹 설정 및 가용성 조회 중…');
    resultsEl.innerHTML = '';
    stationCache.clear();
    lastWindow = win;
    lastExport = null;
    setExportEnabled(false);

    try {
      const doc = await GroupsAPI.load();
      const groups = Array.isArray(doc.groups) ? doc.groups : [];
      const startIso = new Date(win.rangeStartMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const endIso = new Date(win.rangeEndMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const failures = [];
      const parts = [];
      const exportGroups = [];

      for (const group of groups) {
        const members = Array.isArray(group.members) ? group.members : [];
        setLoading(true, `${group.name} 조회 중… (${members.length}채널)`);
        const epochsMap = await fetchEpochsForMembers(members);

        const channelResults = await Promise.all(
          members.map(async (m) => {
            const key = [m.network, m.station, AvailTime.normalizeLocation(m.location), m.channel].join('|');
            try {
              const timespans = await queryMemberAvailability(m, startIso, endIso);
              const epochs = epochsMap.get(key) || [];
              const monthRates = win.monthRanges.map((mr) =>
                rateForTimespans(timespans, epochs, mr.startMs, mr.endMs)
              );
              const quarterRate = rateForTimespans(timespans, epochs, win.rangeStartMs, win.rangeEndMs);
              return { ok: true, member: m, timespans, epochs, monthRates, quarterRate };
            } catch (err) {
              const ae = err instanceof AppError ? err : AppError.fromUnknown(err);
              failures.push(`${AvailTime.nslcLabel(m.network, m.station, m.location, m.channel)}: ${ae.message}`);
              return {
                ok: false,
                member: m,
                timespans: [],
                epochs: epochsMap.get(key) || [],
                monthRates: [null, null, null],
                quarterRate: null,
              };
            }
          })
        );

        const byStation = new Map();
        channelResults.forEach((cr) => {
          const sk = stationKey(cr.member);
          let bucket = byStation.get(sk);
          if (!bucket) {
            bucket = {
              station: sk,
              monthBuckets: [[], [], []],
              quarterBucket: [],
              channels: [],
            };
            byStation.set(sk, bucket);
          }
          bucket.channels.push({
            member: cr.member,
            timespans: cr.timespans,
            epochs: cr.epochs,
          });
          cr.monthRates.forEach((rate, i) => {
            if (rate != null && Number.isFinite(rate)) bucket.monthBuckets[i].push(rate);
          });
          if (cr.quarterRate != null && Number.isFinite(cr.quarterRate)) {
            bucket.quarterBucket.push(cr.quarterRate);
          }
        });

        byStation.forEach((b, sk) => {
          stationCache.set(cacheKey(group.id, sk), {
            station: sk,
            channels: b.channels,
          });
        });

        const stationRows = Array.from(byStation.values())
          .map((b) => ({
            station: b.station,
            monthRates: b.monthBuckets.map((arr) => avg(arr)),
            quarterRate: avg(b.quarterBucket),
          }))
          .sort((a, b) => a.station.localeCompare(b.station));

        const qRates = stationRows.map((r) => r.quarterRate).filter((n) => n != null);
        exportGroups.push({
          id: group.id,
          name: group.name,
          groupAvg: avg(qRates),
          rows: stationRows,
        });

        parts.push(renderGroupCard(group, stationRows, win.months, `Q${win.quarter}`));
      }

      lastExport = {
        year: win.year,
        quarter: win.quarter,
        months: win.months.slice(),
        groups: exportGroups,
      };
      setExportEnabled(exportGroups.some((g) => (g.rows || []).length > 0));

      resultsEl.innerHTML = parts.join('') || '<p class="no-data">표시할 그룹이 없습니다.</p>';
      if (failures.length > 0) {
        const preview = failures.slice(0, 3).join(' | ');
        const more = failures.length > 3 ? ` 외 ${failures.length - 3}건` : '';
        showError(
          new AppError(`일부 채널 조회 실패 (${failures.length}): ${preview}${more}`, {
            status: 502,
            code: 'PARTIAL_QUERY_FAILURE',
          })
        );
      }
    } catch (e) {
      showError(e);
      resultsEl.innerHTML = '';
      lastWindow = null;
      lastExport = null;
      stationCache.clear();
      setExportEnabled(false);
    } finally {
      inFlight = false;
      queryBtn.disabled = false;
      setLoading(false);
    }
  }

  fillYears();
  setExportEnabled(false);
  queryBtn.addEventListener('click', runQuery);
  if (exportBtn) exportBtn.addEventListener('click', downloadExcel);

  resultsEl.addEventListener('click', (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('button.rate-link') : null;
    if (!btn) return;
    showChartForClick(btn);
  });

  if (modalEl) {
    modalEl.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-modal-close') != null) {
        closeRateModal();
      }
    });
  }
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape' && modalEl && !modalEl.hasAttribute('hidden')) {
      closeRateModal();
    }
  });
})();
