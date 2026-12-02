/**
 * 분기 수신율 탭: 연/분기 선택 → 그룹별 월·분기·평균 표
 * 월/분기 수신율 클릭 시 해당 기간 가용성 차트 모달
 */
(function () {
  const yearEl = document.getElementById('quarterYear');
  const quarterEl = document.getElementById('quarterSelect');
  const queryBtn = document.getElementById('quarterlyQueryBtn');
  const exportBtn = document.getElementById('quarterlyExportBtn');
  const gapBtn = document.getElementById('quarterlyGapBtn');
  const errorEl = document.getElementById('quarterlyError');
  const loadingEl = document.getElementById('quarterlyLoading');
  const resultsEl = document.getElementById('quarterlyResults');
  const emptyStateEl = document.getElementById('quarterlyEmptyState');
  const hintEl = document.getElementById('quarterlyHint');
  const groupChecksEl = document.getElementById('quarterlyGroupChecks');
  const groupPickerHintEl = document.getElementById('quarterlyGroupPickerHint');
  const selectAllGroupsBtn = document.getElementById('quarterlySelectAllGroupsBtn');
  const deselectAllGroupsBtn = document.getElementById('quarterlyDeselectAllGroupsBtn');
  const modalEl = document.getElementById('rateChartModal');
  const modalTitleEl = document.getElementById('rateChartModalTitle');
  const modalChartEl = document.getElementById('rateChartContainer');
  const stationRateModalEl = document.getElementById('stationRateModal');
  const stationRateTitleEl = document.getElementById('stationRateModalTitle');
  const stationRateChartEl = document.getElementById('stationRateChartContainer');
  const stationRateLegendEl = document.getElementById('stationRateLegend');
  const stationRateYMinEl = document.getElementById('stationRateYMin');
  const stationRateYMaxEl = document.getElementById('stationRateYMax');
  const stationRateLabelsToggleEl = document.getElementById('stationRateLabelsToggle');
  const stationRateApplyBtn = document.getElementById('stationRateApplyBtn');
  const stationRateSaveBtn = document.getElementById('stationRateSaveBtn');

  if (!yearEl || !quarterEl || !queryBtn || !resultsEl) return;

  let inFlight = false;
  /** @type {Array<{id:string,name:string}>} */
  let availableGroups = [];
  /** 이전 선택 유지용. null이면 전부 선택 */
  /** @type {Set<string>|null} */
  let selectedGroupIds = null;
  /** @type {Set<string>} */
  let lastPickerIds = new Set();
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
  /** GNSS 조회 행. station → parseRows 결과 */
  let gnssRows = new Map();
  let gnssRangeChart = null;

  function isGnssProduct() {
    return window.APP_PRODUCT === 'gnss';
  }
  /** @type {null | { destroy: Function, render: Function, dataURI: Function }} */
  let stationRateChart = null;
  /** @type {null | { groupId: string, groupName: string, periodLabel: string, categories: string[], values: Array<number|null> }} */
  let stationRateState = null;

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
    if (isGnssProduct() && AvailTime.yearOptions && AvailTime.currentQuarter) {
      const current = AvailTime.currentQuarter();
      yearEl.innerHTML = '';
      AvailTime.yearOptions().forEach((yy) => {
        const opt = document.createElement('option');
        opt.value = String(yy);
        opt.textContent = String(yy);
        yearEl.appendChild(opt);
      });
      yearEl.value = String(current.year);
      quarterEl.value = String(current.quarter);
      return;
    }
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

  /** @returns {'all'|1|2|3|4} */
  function getPeriodValue() {
    const raw = String(quarterEl.value || '');
    if (raw === 'all') return 'all';
    const n = Number(raw);
    if ([1, 2, 3, 4].includes(n)) return n;
    return null;
  }

  /** quarter 0 = 전체(연간), 1–4 = 분기 */
  function periodCodeLabel(quarter) {
    return quarter === 0 ? '전체' : `Q${quarter}`;
  }

  function periodDisplayLabel(year, quarter) {
    return quarter === 0 ? `${year} 전체` : `${year} Q${quarter}`;
  }

  function periodAvgCaption(quarter) {
    return quarter === 0 ? '그룹 평균 연간 수신율' : '그룹 평균 분기 수신율';
  }

  function getQuarterWindow() {
    const year = Number(yearEl.value);
    const period = getPeriodValue();
    if (!Number.isFinite(year) || period == null) {
      throw new AppError('연도·기간을 올바르게 선택하세요.', { status: 400, code: 'VALIDATION' });
    }
    let months;
    let rangeStartMs;
    let rangeEndMs;
    let quarter;
    if (period === 'all') {
      quarter = 0;
      months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
      rangeStartMs = Date.UTC(year, 0, 1, 0, 0, 0);
      rangeEndMs = Date.UTC(year + 1, 0, 1, 0, 0, 0);
    } else {
      quarter = period;
      const startMonth = (quarter - 1) * 3;
      months = [startMonth + 1, startMonth + 2, startMonth + 3];
      rangeStartMs = Date.UTC(year, startMonth, 1, 0, 0, 0);
      rangeEndMs = Date.UTC(year, startMonth + 3, 1, 0, 0, 0);
    }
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

  function memberKey(m) {
    return FdsnBatch.memberKey(m);
  }

  async function fetchEpochsOne(member) {
    const key = memberKey(member);
    try {
      const xml = await FDSNWS.station({
        network: member.network,
        station: member.station,
        location: AvailTime.normalizeLocation(member.location),
        channel: member.channel,
      });
      const channels = FDSNWS.parseStationXML(xml);
      const epochs = [];
      channels.forEach((c) => {
        const k = memberKey(c);
        if (k !== key) return;
        if (c.startDate == null && c.endDate == null) return;
        epochs.push({ startMs: stationEpochMs(c.startDate), endMs: stationEpochMs(c.endDate) });
      });
      return epochs;
    } catch (_) {
      return [];
    }
  }

  /** 네트워크·location 단위로 Station XML을 묶어 가져온다. 실패 묶음만 채널별 조회로 되돌린다. */
  async function fetchEpochsForMembers(members) {
    const map = new Map();
    const usable = [];
    const seen = new Set();
    for (const m of members || []) {
      if (!FdsnBatch.isUsableMember(m)) continue;
      const key = memberKey(m);
      if (seen.has(key)) continue;
      seen.add(key);
      usable.push(m);
      map.set(key, []);
    }
    const jobs = FdsnBatch.buildJobs(usable);
    await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
      const wanted = new Set(job.members.map((m) => memberKey(m)));
      try {
        const xml = await FDSNWS.station({
          network: job.network,
          station: job.stations.join(','),
          location: job.location,
          channel: job.channels.join(','),
        });
        const indexed = FdsnBatch.indexEpochs(FDSNWS.parseStationXML(xml), wanted);
        wanted.forEach((key) => map.set(key, indexed.get(key) || []));
      } catch (_) {
        await FdsnBatch.runPool(job.members, 6, async (m) => {
          map.set(memberKey(m), await fetchEpochsOne(m));
        });
      }
    });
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
    if (gapBtn) gapBtn.disabled = !on;
  }

  function formatIso8601(ms) {
    if (!Number.isFinite(ms)) return '';
    const date = new Date(ms);
    const pad = (part) => String(part).padStart(2, '0');
    return (
      `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}` +
      `T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`
    );
  }

  /**
   * 채널 공백: 조회 구간 안에서 그 채널이 운영 중인데 수신이 없는 구간.
   * 같은 채널이 여러 그룹에 있으면 한 번만 적는다. 채널명은 관측소 코드 다음이다.
   */
  function collectStationGaps(startMs, endMs) {
    const byStation = new Map();
    stationCache.forEach((cached) => {
      const station = cached && cached.station;
      if (!station) return;
      if (!byStation.has(station)) byStation.set(station, []);
      (cached.channels || []).forEach((channel) => byStation.get(station).push(channel));
    });
    const rows = [];
    Array.from(byStation.keys())
      .sort((a, b) => a.localeCompare(b))
      .forEach((station) => {
        const seen = new Set();
        byStation.get(station).forEach((channel) => {
          const member = channel && channel.member;
          const key = member ? memberKey(member) : '';
          if (key && seen.has(key)) return;
          if (key) seen.add(key);
          const operating = AvailTime.clipEpochsToRange(channel.epochs, startMs, endMs);
          const available = AvailTime.availableInsideEpochs(channel.timespans, operating);
          AvailTime.gapsInsideEpochs(available, operating).forEach(([gapStart, gapEnd]) => {
            const start = formatIso8601(gapStart);
            const end = formatIso8601(gapEnd);
            if (!start || !end || gapEnd <= gapStart) return;
            rows.push({
              station,
              channel: member && member.channel ? String(member.channel) : '',
              start,
              end,
              seconds: Math.round((gapEnd - gapStart) / 1000),
            });
          });
        });
      });
    rows.sort(
      (a, b) => a.station.localeCompare(b.station) || a.channel.localeCompare(b.channel) || a.start.localeCompare(b.start)
    );
    return rows;
  }

  function buildGapExcelXml(rows) {
    const header =
      excelCell('관측소명', 'String') +
      excelCell('채널명', 'String') +
      excelCell('공백시작시간', 'String') +
      excelCell('공백끝시간', 'String') +
      excelCell('공백기간(초)', 'String');
    const body = rows
      .map(
        (row) =>
          `<Row>${excelCell(row.station, 'String')}${excelCell(row.channel || '', 'String')}${excelCell(row.start, 'String')}${excelCell(row.end, 'String')}${excelCell(row.seconds, 'Integer')}</Row>`
      )
      .join('');
    return (
      `<?xml version="1.0" encoding="UTF-8"?>\n` +
      `<?mso-application progid="Excel.Sheet"?>\n` +
      `<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ` +
      `xmlns:o="urn:schemas-microsoft-com:office:office" ` +
      `xmlns:x="urn:schemas-microsoft-com:office:excel" ` +
      `xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">` +
      `<Styles><Style ss:ID="Default" ss:Name="Normal"><Alignment ss:Vertical="Bottom"/></Style></Styles>` +
      `<Worksheet ss:Name="공백"><Table><Row>${header}</Row>${body}</Table></Worksheet>` +
      `</Workbook>`
    );
  }

  function downloadGaps() {
    if (isGnssProduct()) {
      if (!lastExport || gnssRows.size === 0) {
        showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      showError(null);
      const shown = [];
      const seen = new Set();
      (lastExport.groups || []).forEach((group) => {
        (group.rows || []).forEach((row) => {
          if (seen.has(row.station)) return;
          const full = gnssRows.get(row.station);
          if (!full) return;
          seen.add(row.station);
          shown.push(full);
        });
      });
      GnssExcel.downloadGapWorkbook(
        `GNSS공백_${lastExport.year}_${periodCodeLabel(lastExport.quarter)}.xls`,
        GnssExcel.gapRows(shown)
      );
      return;
    }
    if (!lastExport || !lastWindow || stationCache.size === 0) {
      showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showError(null);
    const rows = collectStationGaps(lastWindow.rangeStartMs, lastWindow.rangeEndMs);
    const xml = buildGapExcelXml(rows);
    const blob = new Blob([xml], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `분기공백_${lastExport.year}_${periodCodeLabel(lastExport.quarter)}.xls`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function showQuarterlyResults(on) {
    resultsEl.hidden = !on;
    if (emptyStateEl) emptyStateEl.hidden = !!on;
    if (hintEl) hintEl.hidden = !on;
  }

  function readCheckedGroupIds() {
    if (!groupChecksEl) return new Set();
    const ids = new Set();
    groupChecksEl.querySelectorAll('input[type="checkbox"][data-group-id]:checked').forEach((cb) => {
      const id = cb.getAttribute('data-group-id');
      if (id) ids.add(id);
    });
    return ids;
  }

  function rememberSelectionFromDom() {
    selectedGroupIds = readCheckedGroupIds();
  }

  function setAllGroupChecks(checked) {
    if (!groupChecksEl) return;
    groupChecksEl.querySelectorAll('input[type="checkbox"][data-group-id]').forEach((cb) => {
      cb.checked = !!checked;
    });
    rememberSelectionFromDom();
  }

  function syncSelectedForGroups(groups) {
    const ids = groups.map((g) => g.id);
    const idSet = new Set(ids);
    if (selectedGroupIds == null) {
      selectedGroupIds = new Set(ids);
    } else {
      const next = new Set();
      ids.forEach((id) => {
        if (selectedGroupIds.has(id)) next.add(id);
        else if (!lastPickerIds.has(id)) next.add(id); // 새로 등장한 그룹은 기본 선택
      });
      selectedGroupIds = next;
    }
    lastPickerIds = idSet;
  }

  function renderGroupPickerList(groups) {
    availableGroups = Array.isArray(groups)
      ? groups.map((g) => ({ id: String(g.id), name: String(g.name || g.id) }))
      : [];
    if (!groupChecksEl) return;

    syncSelectedForGroups(availableGroups);

    if (!availableGroups.length) {
      groupChecksEl.innerHTML = '';
      if (groupPickerHintEl) {
        groupPickerHintEl.hidden = false;
        groupPickerHintEl.textContent = '등록된 그룹이 없습니다. 그룹 설정 탭에서 추가하세요.';
      }
      return;
    }

    if (groupPickerHintEl) {
      groupPickerHintEl.hidden = true;
      groupPickerHintEl.textContent = '';
    }

    groupChecksEl.innerHTML = '';
    availableGroups.forEach((g, i) => {
      const id = 'q-group-' + i;
      const label = document.createElement('label');
      label.className = 'group-check-item';
      label.htmlFor = id;
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.id = id;
      cb.setAttribute('data-group-id', g.id);
      cb.checked = selectedGroupIds.has(g.id);
      const span = document.createElement('span');
      span.textContent = g.name;
      label.appendChild(cb);
      label.appendChild(span);
      groupChecksEl.appendChild(label);
    });
  }

  async function loadGroupPicker() {
    if (!groupChecksEl) return;
    if (groupPickerHintEl) {
      groupPickerHintEl.hidden = false;
      groupPickerHintEl.textContent = '그룹을 불러오는 중…';
    }
    try {
      const doc = await GroupsAPI.load();
      renderGroupPickerList(Array.isArray(doc.groups) ? doc.groups : []);
    } catch (e) {
      groupChecksEl.innerHTML = '';
      if (groupPickerHintEl) {
        groupPickerHintEl.hidden = false;
        groupPickerHintEl.textContent = '그룹 목록을 불러오지 못했습니다.';
      }
      console.warn('quarterly group picker load failed', e);
    }
  }

  function getSelectedGroups(allGroups) {
    rememberSelectionFromDom();
    const selected = selectedGroupIds || new Set();
    return (allGroups || []).filter((g) => selected.has(String(g.id)));
  }

  function xmlEscape(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function excelCell(value, type) {
    if (type === 'Integer' && Number.isFinite(Number(value))) {
      return `<Cell><Data ss:Type="Number">${Math.round(Number(value))}</Data></Cell>`;
    }
    if ((type === 'Number' || type === 'Integer') && (value === '' || value == null || !Number.isFinite(Number(value)))) {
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

  function rateNumberCell(rate) {
    const v = formatRateExport(rate);
    return v === '' ? excelCell('', 'String') : excelCell(v, 'Number');
  }

  /** 화면 표의 평균 행과 같은 값. 각 열은 관측소 수신율의 평균이다. */
  function averageRateCells(rows, monthCount) {
    const list = rows || [];
    let cells = '';
    for (let i = 0; i < monthCount; i++) {
      cells += rateNumberCell(columnAvg(list, (row) => row.monthRates && row.monthRates[i]));
    }
    cells += rateNumberCell(columnAvg(list, (row) => row.quarterRate));
    return cells;
  }

  function stationRateCells(row) {
    return (
      (row.monthRates || []).map((r) => rateNumberCell(r)).join('') + rateNumberCell(row.quarterRate)
    );
  }

  function buildExcelXml(payload) {
    const qLabel = periodCodeLabel(payload.quarter);
    const monthHeaders = payload.months.map((m) => `${m}월`);
    const worksheets = payload.groups.map((g) => {
      const rows = g.rows || [];
      const headerCells =
        excelCell('관측소', 'String') +
        monthHeaders.map((h) => excelCell(h, 'String')).join('') +
        excelCell(qLabel, 'String');
      const dataRows = rows
        .map((row) => `<Row>${excelCell(row.station, 'String')}${stationRateCells(row)}</Row>`)
        .join('');
      const avgRow =
        rows.length > 0
          ? `<Row>${excelCell('평균', 'String')}${averageRateCells(rows, payload.months.length)}</Row>`
          : '';
      const meta =
        `<Row>${excelCell(`연도: ${payload.year}`, 'String')}</Row>` +
        `<Row>${excelCell(`기간: ${qLabel}`, 'String')}</Row>` +
        `<Row>${excelCell(`그룹: ${g.name}`, 'String')}</Row>` +
        `<Row></Row>`;
      return (
        `<Worksheet ss:Name="${xmlEscape(sheetNameSafe(g.name))}">` +
        `<Table>` +
        meta +
        `<Row>${headerCells}</Row>` +
        avgRow +
        dataRows +
        `</Table>` +
        `</Worksheet>`
      );
    });

    // 요약 시트: 그룹마다 화면과 같은 평균 행 뒤에 관측소 행
    const summaryHeader =
      excelCell('그룹', 'String') +
      excelCell('관측소', 'String') +
      monthHeaders.map((h) => excelCell(h, 'String')).join('') +
      excelCell(qLabel, 'String');
    const summaryRows = [];
    payload.groups.forEach((g) => {
      const rows = g.rows || [];
      if (rows.length > 0) {
        summaryRows.push(
          `<Row>${excelCell(g.name, 'String')}${excelCell('평균', 'String')}${averageRateCells(rows, payload.months.length)}</Row>`
        );
      }
      rows.forEach((row) => {
        summaryRows.push(
          `<Row>${excelCell(g.name, 'String')}${excelCell(row.station, 'String')}${stationRateCells(row)}</Row>`
        );
      });
    });
    const summarySheet =
      `<Worksheet ss:Name="요약">` +
      `<Table>` +
      `<Row>${excelCell(`${payload.year}년 ${qLabel} 수신율`, 'String')}</Row>` +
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
    const fname = `${isGnssProduct() ? 'GNSS수신율' : '분기수신율'}_${lastExport.year}_${periodCodeLabel(lastExport.quarter)}.xls`;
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
    const indexed = FdsnBatch.indexDatasources(data.datasources, new Set([memberKey(member)]));
    return indexed.get(memberKey(member)) || [];
  }

  /**
   * 선택 채널의 가용성을 묶음으로 조회한다.
   * @returns {Promise<{ timespans: Map<string, Array>, failures: string[], failed: Set<string> }>}
   */
  async function fetchAvailabilityForMembers(members, startIso, endIso) {
    const timespans = new Map();
    const failures = [];
    const failed = new Set();
    const usable = [];
    const seen = new Set();
    for (const m of members || []) {
      if (!FdsnBatch.isUsableMember(m)) continue;
      const key = memberKey(m);
      if (seen.has(key)) continue;
      seen.add(key);
      usable.push(m);
      timespans.set(key, []);
    }
    const jobs = FdsnBatch.buildJobs(usable);
    await FdsnBatch.runPool(jobs, FdsnBatch.DEFAULT_CONCURRENCY, async (job) => {
      const wanted = new Set(job.members.map((m) => memberKey(m)));
      try {
        const data = await FDSNWS.query({
          network: job.network,
          station: job.stations.join(','),
          location: job.location,
          channel: job.channels.join(','),
          start: startIso,
          end: endIso,
        });
        const indexed = FdsnBatch.indexDatasources(data.datasources, wanted);
        wanted.forEach((key) => timespans.set(key, indexed.get(key) || []));
      } catch (_) {
        await FdsnBatch.runPool(job.members, 6, async (m) => {
          const key = memberKey(m);
          try {
            timespans.set(key, await queryMemberAvailability(m, startIso, endIso));
          } catch (err) {
            const ae = err instanceof AppError ? err : AppError.fromUnknown(err);
            failures.push(`${AvailTime.nslcLabel(m.network, m.station, m.location, m.channel)}: ${ae.message}`);
            failed.add(key);
            timespans.set(key, []);
          }
        });
      }
    });
    return { timespans, failures, failed, requests: jobs.length };
  }

  function rateButtonHtml(rate, attrs) {
    const cls = ['rate-click', rateClass(rate)].filter(Boolean).join(' ');
    const label = formatRate(rate);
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

  function columnAvg(rows, pick) {
    return avg(rows.map(pick).filter((n) => n != null && Number.isFinite(n)));
  }

  function avgCellHtml(rate, attrs, title) {
    const label = formatRate(rate);
    const cls = ['avg-cell', 'rate-click', rateClass(rate)].filter(Boolean).join(' ');
    if (rate == null || !Number.isFinite(rate)) {
      return `<td class="${cls}">${DomEscape.escapeHtml(label)}</td>`;
    }
    const attrStr = Object.keys(attrs)
      .map((k) => `${k}="${DomEscape.escapeAttr(String(attrs[k]))}"`)
      .join(' ');
    const tip = title || '관측소별 차트';
    return (
      `<td class="${cls}">` +
      `<button type="button" class="rate-link" data-action="station-rate-chart" ${attrStr} title="${DomEscape.escapeAttr(tip)}">${DomEscape.escapeHtml(label)}</button>` +
      `</td>`
    );
  }

  function renderGroupPanel(group, stationRows, monthLabels, quarterLabel, avgCaption, active) {
    const qRates = stationRows.map((r) => r.quarterRate).filter((n) => n != null);
    const groupAvg = avg(qRates);
    const colCount = 1 + monthLabels.length + 1;
    const head =
      '<thead><tr><th>관측소</th>' +
      monthLabels.map((m) => `<th>${m}월</th>`).join('') +
      `<th>${DomEscape.escapeHtml(quarterLabel)}</th></tr></thead>`;
    let body;
    if (stationRows.length === 0) {
      body =
        `<tbody><tr><td colspan="${colCount}" class="no-data">그룹에 등록된 ${isGnssProduct() ? '관측소가' : '채널이'} 없습니다. 그룹 설정 탭에서 추가하세요.</td></tr></tbody>`;
    } else {
      const monthAvgCells = monthLabels
        .map((_, monthIdx) =>
          avgCellHtml(
            columnAvg(stationRows, (row) => row.monthRates && row.monthRates[monthIdx]),
            {
              'data-group': group.id,
              'data-scope': 'month',
              'data-month-index': monthIdx,
            },
            '해당 월 가용성 타임라인'
          )
        )
        .join('');
      const periodAvgCell = avgCellHtml(
        columnAvg(stationRows, (row) => row.quarterRate),
        {
          'data-group': group.id,
          'data-scope': 'quarter',
        },
        '해당 기간 가용성 타임라인'
      );
      const avgRow = `<tr class="rate-avg-row"><th scope="row">평균</th>${monthAvgCells}${periodAvgCell}</tr>`;
      const stationRowsHtml = stationRows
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
        .join('');
      body = `<tbody>${avgRow}${stationRowsHtml}</tbody>`;
    }
    const avgText =
      groupAvg == null
        ? `${DomEscape.escapeHtml(avgCaption)}: —`
        : `${DomEscape.escapeHtml(avgCaption)}: <strong class="${rateClass(groupAvg)}">${formatRate(groupAvg)} %</strong>`;
    const chartBtn =
      stationRows.length > 0
        ? `<button type="button" class="btn btn-secondary station-rate-chart-btn" data-action="station-rate-chart" data-group="${DomEscape.escapeAttr(group.id)}" title="관측소별 수신율 막대 차트">관측소별 차트</button>`
        : '';
    const avgHtml =
      `<div class="quarterly-group-avg-row">` +
      `<p class="quarterly-group-avg">${avgText}</p>` +
      chartBtn +
      `</div>`;
    const hiddenAttr = active ? '' : ' hidden';
    const activeClass = active ? ' active' : '';
    return (
      `<article class="quarterly-group-card${activeClass}" role="tabpanel" data-group-id="${DomEscape.escapeAttr(group.id)}"${hiddenAttr}>` +
      avgHtml +
      `<div class="summary-container"><table class="summary-table">${head}${body}</table></div>` +
      `</article>`
    );
  }

  function renderGroupsTabbed(exportGroups, monthLabels, quarterLabel, avgCaption) {
    if (!exportGroups.length) {
      return '<p class="no-data">표시할 그룹이 없습니다. 그룹 설정 탭에서 그룹을 추가하세요.</p>';
    }
    const tabs =
      '<div class="group-tabs" role="tablist" aria-label="그룹 목록">' +
      exportGroups
        .map((g, i) => {
          const active = i === 0;
          const avgLabel =
            g.groupAvg == null || !Number.isFinite(g.groupAvg)
              ? ''
              : ` <span class="group-tab-avg">${formatRate(g.groupAvg)}%</span>`;
          return (
            `<button type="button" class="group-tab${active ? ' active' : ''}" role="tab" ` +
            `aria-selected="${active ? 'true' : 'false'}" data-group-tab="${DomEscape.escapeAttr(g.id)}">` +
            `${DomEscape.escapeHtml(g.name)}${avgLabel}` +
            `</button>`
          );
        })
        .join('') +
      '</div>';
    const panels = exportGroups
      .map((g, i) =>
        renderGroupPanel(
          { id: g.id, name: g.name },
          g.rows || [],
          monthLabels,
          quarterLabel,
          avgCaption,
          i === 0
        )
      )
      .join('');
    return `<div class="quarterly-groups-tabs">${tabs}<div class="quarterly-group-panels">${panels}</div></div>`;
  }

  function activateGroupTab(groupId) {
    if (!resultsEl || !groupId) return;
    resultsEl.querySelectorAll('.group-tab').forEach((btn) => {
      const on = btn.getAttribute('data-group-tab') === groupId;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    resultsEl.querySelectorAll('.quarterly-group-card').forEach((panel) => {
      const on = panel.getAttribute('data-group-id') === groupId;
      panel.classList.toggle('active', on);
      if (on) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', '');
    });
  }

  function destroyGnssRangeChart() {
    if (!gnssRangeChart) return;
    try {
      gnssRangeChart.destroy();
    } catch (_) {
      /* ignore */
    }
    gnssRangeChart = null;
  }

  function closeRateModal() {
    if (!modalEl) return;
    modalEl.setAttribute('hidden', '');
    AvailabilityChart.destroy('quarterly-modal');
    destroyGnssRangeChart();
    if (modalChartEl) modalChartEl.innerHTML = '';
  }

  function destroyStationRateChart() {
    if (stationRateChart) {
      try {
        stationRateChart.destroy();
      } catch (_) {
        /* ignore */
      }
      stationRateChart = null;
    }
    if (stationRateChartEl) stationRateChartEl.innerHTML = '';
  }

  function closeStationRateModal() {
    if (!stationRateModalEl) return;
    stationRateModalEl.setAttribute('hidden', '');
    destroyStationRateChart();
    stationRateState = null;
  }

  function parseAxisNumber(el, fallback) {
    if (!el) return fallback;
    const n = Number(el.value);
    return Number.isFinite(n) ? n : fallback;
  }

  function buildStationRateOptions(state, legendName, yMin, yMax, showDataLabels) {
    const min = Number.isFinite(yMin) ? yMin : 0;
    let max = Number.isFinite(yMax) ? yMax : 100;
    if (max <= min) max = min + 1;
    const seriesName = (legendName || '수신율').trim() || '수신율';
    const data = (state.values || []).map((v) => (v == null || !Number.isFinite(v) ? null : v));
    const labelsOn = !!showDataLabels;
    return {
      series: [{ name: seriesName, data }],
      chart: {
        type: 'bar',
        height: Math.max(360, Math.min(720, 120 + state.categories.length * 28)),
        toolbar: {
          show: true,
          tools: {
            download: true,
            selection: false,
            zoom: false,
            zoomin: false,
            zoomout: false,
            pan: false,
            reset: false,
          },
          export: {
            csv: { filename: `관측소별수신율_${state.groupName}` },
            svg: { filename: `관측소별수신율_${state.groupName}` },
            png: { filename: `관측소별수신율_${state.groupName}` },
          },
        },
        animations: { enabled: true },
      },
      plotOptions: {
        bar: {
          horizontal: false,
          columnWidth: state.categories.length > 20 ? '80%' : '55%',
          borderRadius: 3,
          dataLabels: {
            // 막대 상단(값 쪽) 기준. vertical일 때 양수 offY=위(바깥), 음수 offY=안쪽(아래)
            position: 'top',
            orientation: 'vertical',
            hideOverflowingLabels: false,
          },
        },
      },
      colors: ['#1d4ed8'],
      dataLabels: {
        enabled: labelsOn,
        formatter: (val) => (val == null || !Number.isFinite(val) ? '' : Number(val).toFixed(2)),
        // vertical+top+양수값: dataLabelsY = newY - offY → 음수로 막대 안쪽 상단에 배치
        offsetY: ({ seriesIndex, dataPointIndex, w }) => {
          try {
            const raw = w.config.series[seriesIndex].data[dataPointIndex];
            const val = Number(raw);
            if (!Number.isFinite(val)) return -18;
            const yCfg = Array.isArray(w.config.yaxis) ? w.config.yaxis[0] : w.config.yaxis;
            const yMin = yCfg && Number.isFinite(yCfg.min) ? yCfg.min : min;
            const yMax = yCfg && Number.isFinite(yCfg.max) ? yCfg.max : max;
            const span = yMax - yMin || 1;
            const gridHeight = (w.globals && w.globals.gridHeight) || 280;
            const barPx = Math.max(0, ((val - yMin) / span) * gridHeight);
            // 상단에서 막대 높이의 ~12%만 내려 안쪽 상단에 붙임
            return -Math.max(14, Math.round(barPx * 0.12));
          } catch (_) {
            return -20;
          }
        },
        offsetX: 0,
        textAnchor: 'middle',
        style: {
          fontSize: '11px',
          fontWeight: 700,
          colors: ['#0f172a'],
        },
        background: {
          enabled: true,
          foreColor: '#0f172a',
          borderRadius: 3,
          padding: 3,
          opacity: 0.92,
          borderWidth: 0,
          backgroundColor: '#ffffff',
        },
        dropShadow: {
          enabled: true,
          top: 1,
          left: 0,
          blur: 2,
          color: '#0f172a',
          opacity: 0.25,
        },
      },
      xaxis: {
        categories: state.categories,
        labels: {
          rotate: -90,
          rotateAlways: true,
          trim: false,
          hideOverlappingLabels: false,
          maxHeight: 160,
        },
      },
      yaxis: {
        min,
        max,
        title: { text: '수신율 (%)' },
        labels: {
          formatter: (val) => (Number.isFinite(val) ? Number(val).toFixed(0) : ''),
        },
      },
      legend: {
        show: true,
        position: 'top',
        horizontalAlign: 'left',
      },
      tooltip: {
        y: {
          formatter: (val) =>
            val == null || !Number.isFinite(val) ? '—' : `${Number(val).toFixed(2)} %`,
        },
      },
      grid: { padding: { top: 8 } },
    };
  }

  async function renderStationRateChart() {
    if (!stationRateChartEl || !stationRateState) return;
    if (typeof ApexCharts === 'undefined') {
      throw new AppError('ApexCharts를 불러오지 못했습니다.', { status: 500, code: 'CHART_LIB_MISSING' });
    }
    const legend = stationRateLegendEl ? stationRateLegendEl.value : '수신율';
    const yMin = parseAxisNumber(stationRateYMinEl, 0);
    const yMax = parseAxisNumber(stationRateYMaxEl, 100);
    const showLabels = stationRateLabelsToggleEl ? !!stationRateLabelsToggleEl.checked : true;
    const options = buildStationRateOptions(stationRateState, legend, yMin, yMax, showLabels);
    destroyStationRateChart();
    stationRateChart = new ApexCharts(stationRateChartEl, options);
    await stationRateChart.render();
  }

  async function openStationRateModal(groupId, opts) {
    const options = opts || {};
    if (!stationRateModalEl || !lastExport || !lastWindow) {
      showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const group = (lastExport.groups || []).find((g) => g.id === groupId);
    if (!group) {
      showError(new AppError('그룹 데이터를 찾을 수 없습니다.', { status: 404, code: 'NO_GROUP' }));
      return;
    }
    const rows = Array.isArray(group.rows) ? group.rows : [];
    if (!rows.length) {
      showError(new AppError('표시할 관측소 수신율이 없습니다.', { status: 404, code: 'NO_ROWS' }));
      return;
    }
    showError(null);
    const scope = options.scope === 'month' ? 'month' : 'quarter';
    const monthIndex = Number(options.monthIndex);
    const month = scope === 'month' && lastExport.months ? lastExport.months[monthIndex] : null;
    if (scope === 'month' && (month == null || !Number.isFinite(Number(month)))) {
      showError(new AppError('월 정보가 올바르지 않습니다.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const periodLabel =
      scope === 'month'
        ? `${lastExport.year}-${pad2(month)}`
        : periodDisplayLabel(lastExport.year, lastExport.quarter);
    const legendName = scope === 'month' ? `${month}월 수신율` : `${periodCodeLabel(lastExport.quarter)} 수신율`;
    const values =
      scope === 'month'
        ? rows.map((r) => {
            const v = r.monthRates && r.monthRates[monthIndex];
            return v == null || !Number.isFinite(v) ? null : v;
          })
        : rows.map((r) => (r.quarterRate == null || !Number.isFinite(r.quarterRate) ? null : r.quarterRate));
    stationRateState = {
      groupId: group.id,
      groupName: group.name,
      periodLabel,
      categories: rows.map((r) => r.station),
      values,
    };
    if (stationRateTitleEl) {
      stationRateTitleEl.textContent = `${group.name} · ${periodLabel} 관측소별 수신율`;
    }
    if (stationRateLegendEl) {
      stationRateLegendEl.value = legendName;
    }
    if (stationRateYMinEl) stationRateYMinEl.value = '0';
    if (stationRateYMaxEl) stationRateYMaxEl.value = '100';
    if (stationRateLabelsToggleEl) stationRateLabelsToggleEl.checked = true;
    stationRateModalEl.removeAttribute('hidden');
    try {
      await renderStationRateChart();
    } catch (e) {
      showError(e);
      closeStationRateModal();
    }
  }

  async function applyStationRateChartOptions() {
    if (!stationRateState) return;
    const yMin = parseAxisNumber(stationRateYMinEl, 0);
    const yMax = parseAxisNumber(stationRateYMaxEl, 100);
    if (!(yMax > yMin)) {
      showError(new AppError('Y축 최대값은 최소값보다 커야 합니다.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showError(null);
    try {
      await renderStationRateChart();
    } catch (e) {
      showError(e);
    }
  }

  async function saveStationRateChartImage() {
    if (!stationRateChart || !stationRateState) {
      showError(new AppError('저장할 차트가 없습니다.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    try {
      const result = await stationRateChart.dataURI({ scale: 2 });
      const uri = result && result.imgURI ? result.imgURI : null;
      if (!uri) throw new Error('이미지 생성 실패');
      const a = document.createElement('a');
      const safeName = String(stationRateState.groupName || 'group').replace(/[\\/:*?"<>|]/g, '_');
      a.href = uri;
      a.download = `관측소별수신율_${safeName}_${stationRateState.periodLabel.replace(/\s+/g, '_')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch (e) {
      showError(e instanceof AppError ? e : AppError.fromUnknown(e, '이미지 저장에 실패했습니다.'));
    }
  }

  function channelsForGroup(groupId) {
    const out = [];
    const prefix = `${groupId}|`;
    stationCache.forEach((entry, key) => {
      if (String(key).slice(0, prefix.length) !== prefix) return;
      (entry.channels || []).forEach((ch) => out.push(ch));
    });
    return out;
  }

  function boundsForScope(scope, monthIndex) {
    if (scope === 'quarter' || scope === 'period') {
      return {
        startMs: lastWindow.rangeStartMs,
        endMs: lastWindow.rangeEndMs,
        periodLabel: periodDisplayLabel(lastWindow.year, lastWindow.quarter),
      };
    }
    const mr = lastWindow.monthRanges[monthIndex];
    if (!mr) return null;
    return {
      startMs: mr.startMs,
      endMs: mr.endMs,
      periodLabel: `${lastWindow.year}-${pad2(mr.month)}`,
    };
  }

  function gnssTooltipHtml(name, point) {
    const value = point.value == null ? '' : `<div>저장값 ${DomEscape.escapeHtml(GnssFormat.formatValue(point.value))}</div>`;
    return (
      `<div class="apexcharts-tooltip-rangebar">` +
      `<div><strong>${DomEscape.escapeHtml(name)} · ${DomEscape.escapeHtml(point.x)}</strong></div>` +
      `<div>시작: ${DomEscape.escapeHtml(GnssFormat.formatDateDoy(point.y[0], true))}</div>` +
      `<div>종료: ${DomEscape.escapeHtml(GnssFormat.formatDateDoy(point.y[1], true))}</div>` +
      value +
      `</div>`
    );
  }

  function openGnssRangeChart(title, rows, startMs, endMs) {
    closeStationRateModal();
    if (!modalEl || !modalChartEl) return;
    if (modalTitleEl) modalTitleEl.textContent = title;
    modalEl.removeAttribute('hidden');
    AvailabilityChart.destroy('quarterly-modal');
    destroyGnssRangeChart();
    modalChartEl.innerHTML = '';
    const host = document.createElement('div');
    host.className = 'availability-range';
    modalChartEl.appendChild(host);
    if (typeof ApexCharts !== 'function' || typeof GnssRange === 'undefined') {
      host.textContent = '차트를 표시할 수 없습니다.';
      return;
    }
    const series = JSON.parse(JSON.stringify(GnssRange.buildRangeSeries(rows, startMs, endMs)));
    gnssRangeChart = new ApexCharts(host, {
      series,
      colors: ['#22c55e', '#ef4444'],
      chart: {
        type: 'rangeBar',
        height: Math.max(300, Math.max(rows.length, 1) * 28),
        toolbar: { show: true },
        zoom: { enabled: true },
        animations: { enabled: false },
        fontFamily: 'Segoe UI, sans-serif',
      },
      plotOptions: { bar: { horizontal: true, rangeBarGroupRows: true, barHeight: '70%' } },
      stroke: { width: 0 },
      dataLabels: { enabled: false },
      xaxis: {
        type: 'datetime',
        min: startMs,
        max: endMs,
        labels: { datetimeUTC: true, format: 'yyyy-MM-dd HH:mm', hideOverlappingLabels: true },
      },
      yaxis: { labels: { maxWidth: 140 } },
      legend: { show: true, position: 'top' },
      grid: { borderColor: '#e2e8f0', padding: { left: 16, right: 0 } },
      tooltip: {
        custom: ({ seriesIndex, dataPointIndex, w }) => {
          const item = w.config.series && w.config.series[seriesIndex];
          const point = item && Array.isArray(item.data) ? item.data[dataPointIndex] : null;
          const name = item && item.name ? String(item.name) : '';
          if (!point || !Array.isArray(point.y)) return '';
          return gnssTooltipHtml(name, point);
        },
      },
    });
    gnssRangeChart.render().catch((error) => console.error(error));
  }

  /** 월·분기 평균 클릭: 그룹 전체 채널을 가용성 타임라인으로 연다. */
  function openGroupAvailability(groupId, scope, monthIndex) {
    if (isGnssProduct()) {
      if (!lastWindow || !lastExport) {
        showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      const group = (lastExport.groups || []).find((g) => g.id === groupId);
      if (!group) {
        showError(new AppError('그룹 데이터를 찾을 수 없습니다.', { status: 404, code: 'NO_GROUP' }));
        return;
      }
      const bounds = boundsForScope(scope, monthIndex);
      if (!bounds) {
        showError(new AppError('월 정보가 올바르지 않습니다.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      const rows = (group.rows || []).map((row) => gnssRows.get(row.station)).filter(Boolean);
      if (!rows.length) {
        showError(new AppError('해당 그룹 차트 데이터가 없습니다. 다시 조회하세요.', { status: 404, code: 'NO_CACHE' }));
        return;
      }
      openGnssRangeChart(`${group.name} · ${bounds.periodLabel} 가용성`, rows, bounds.startMs, bounds.endMs);
      return;
    }
    if (!lastWindow || !lastExport) {
      showError(new AppError('먼저 수신율을 조회하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const group = (lastExport.groups || []).find((g) => g.id === groupId);
    if (!group) {
      showError(new AppError('그룹 데이터를 찾을 수 없습니다.', { status: 404, code: 'NO_GROUP' }));
      return;
    }
    let startMs;
    let endMs;
    let periodLabel;
    if (scope === 'month') {
      const mr = lastWindow.monthRanges[monthIndex];
      if (!mr) {
        showError(new AppError('월 정보가 올바르지 않습니다.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      startMs = mr.startMs;
      endMs = mr.endMs;
      periodLabel = `${lastWindow.year}-${pad2(mr.month)}`;
    } else {
      startMs = lastWindow.rangeStartMs;
      endMs = lastWindow.rangeEndMs;
      periodLabel = periodDisplayLabel(lastWindow.year, lastWindow.quarter);
    }
    const channels = channelsForGroup(groupId);
    if (!channels.length) {
      showError(new AppError('해당 그룹 차트 데이터가 없습니다. 다시 조회하세요.', { status: 404, code: 'NO_CACHE' }));
      return;
    }
    const queryResults = channels.map((ch) => ({
      network: ch.member.network,
      station: ch.member.station,
      location: AvailTime.locationLabel(ch.member.location),
      channel: ch.member.channel,
      timespans: ch.timespans || [],
      stationEpochs: ch.epochs || [],
    }));
    closeStationRateModal();
    openRateModal(
      `${group.name} · ${periodLabel} 가용성`,
      queryResults,
      msToYmd(startMs),
      exclusiveEndToInclusiveYmd(endMs)
    );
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
    if (isGnssProduct()) {
      const row = gnssRows.get(station);
      if (!row) {
        showError(new AppError('해당 관측소 차트 데이터가 없습니다. 다시 조회하세요.', { status: 404, code: 'NO_CACHE' }));
        return;
      }
      const monthIdx = Number(btn.getAttribute('data-month-index'));
      const bounds = boundsForScope(scope, monthIdx);
      if (!bounds) {
        showError(new AppError('월 정보가 올바르지 않습니다.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      openGnssRangeChart(`${station} · ${bounds.periodLabel} 가용성`, [row], bounds.startMs, bounds.endMs);
      return;
    }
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
      periodLabel = periodDisplayLabel(lastWindow.year, lastWindow.quarter);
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

  async function queryGnssGroups(win, groups) {
    const stationOrder = [];
    const seen = new Set();
    groups.forEach((group) => {
      (group.stations || []).forEach((code) => {
        const station = String(code || '').trim();
        if (!station || seen.has(station)) return;
        seen.add(station);
        stationOrder.push(station);
      });
    });
    if (!stationOrder.length) {
      throw new AppError('선택한 그룹에 관측소가 없습니다. 그룹 설정에서 먼저 등록하세요.', {
        status: 400,
        code: 'VALIDATION',
      });
    }
    const startIso = new Date(win.rangeStartMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    const endIso = new Date(win.rangeEndMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
    setLoading(true, `GNSS 수신율 조회 중… (관측소 ${stationOrder.length})`);
    const url = GnssApi.availabilityUrl('query', {
      sta: stationOrder.join(','),
      start: startIso,
      end: endIso,
      threshold: 99,
      orderby: 'station',
    });
    let res;
    try {
      res = await fetch(url);
    } catch (e) {
      throw new AppError('서버에 연결하지 못했습니다.', { status: 0, code: 'NETWORK_ERROR' });
    }
    const text = await res.text();
    if (!res.ok) {
      const parsed = AppError.fromJsonBody(text, res.status);
      throw new AppError(parsed.message || 'GNSS 수신율을 조회하지 못했습니다.', {
        status: res.status,
        code: parsed.code || 'GNSS_QUERY',
      });
    }
    let body;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      throw new AppError('GNSS 응답 JSON이 올바르지 않습니다.', { status: res.status, code: 'INVALID_JSON' });
    }
    const rows = GnssApi.parseRows(body);
    gnssRows = new Map(rows.map((row) => [row.station, row]));
    const exportGroups = groups.map((group) => {
      const groupRows = (group.stations || []).map((code) => gnssRows.get(String(code).trim())).filter(Boolean);
      const table = GnssRate.buildRateTable(groupRows, startIso, endIso);
      const monthCount = Math.max(0, table.columns.length - 1);
      const stationRows = table.stations.map((st) => ({
        station: st.station,
        monthRates: st.cells.slice(0, monthCount),
        quarterRate: st.cells[monthCount] == null ? null : st.cells[monthCount],
      }));
      return {
        id: group.id,
        name: group.name,
        groupAvg: table.groupAverage,
        rows: stationRows,
      };
    });
    lastExport = {
      year: win.year,
      quarter: win.quarter,
      months: win.months.slice(),
      groups: exportGroups,
    };
    setExportEnabled(exportGroups.some((g) => (g.rows || []).length > 0));
    resultsEl.innerHTML = renderGroupsTabbed(
      exportGroups,
      win.months,
      periodCodeLabel(win.quarter),
      periodAvgCaption(win.quarter)
    );
    showQuarterlyResults(true);
  }

  async function runQuery() {
    if (inFlight) return;
    showError(null);
    closeRateModal();
    closeStationRateModal();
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
    showQuarterlyResults(false);
    stationCache.clear();
    gnssRows = new Map();
    lastWindow = win;
    lastExport = null;
    setExportEnabled(false);

    try {
      const doc = await GroupsAPI.load();
      renderGroupPickerList(Array.isArray(doc.groups) ? doc.groups : []);
      const groups = getSelectedGroups(Array.isArray(doc.groups) ? doc.groups : []);
      if (groups.length === 0) {
        throw new AppError('조회할 그룹을 하나 이상 선택하세요.', { status: 400, code: 'VALIDATION' });
      }
      if (isGnssProduct()) {
        await queryGnssGroups(win, groups);
        return;
      }
      const startIso = new Date(win.rangeStartMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const endIso = new Date(win.rangeEndMs).toISOString().replace(/\.\d{3}Z$/, 'Z');
      const failures = [];
      const exportGroups = [];
      const uniqueMembers = [];
      const seenMembers = new Set();
      for (const group of groups) {
        for (const m of group.members || []) {
          if (!FdsnBatch.isUsableMember(m)) {
            failures.push(`${AvailTime.nslcLabel(m && m.network, m && m.station, m && m.location, m && m.channel)}: 채널 정보가 올바르지 않습니다.`);
            continue;
          }
          const key = memberKey(m);
          if (seenMembers.has(key)) continue;
          seenMembers.add(key);
          uniqueMembers.push(m);
        }
      }
      const batchJobs = FdsnBatch.buildJobs(uniqueMembers);
      setLoading(true, `관측소 정보 묶음 조회 중… (채널 ${uniqueMembers.length}, 요청 ${batchJobs.length})`);
      const epochsMap = await fetchEpochsForMembers(uniqueMembers);
      setLoading(true, `가용성 묶음 조회 중… (채널 ${uniqueMembers.length}, 요청 ${batchJobs.length})`);
      const availability = await fetchAvailabilityForMembers(uniqueMembers, startIso, endIso);
      failures.push(...availability.failures);

      for (const group of groups) {
        const members = Array.isArray(group.members) ? group.members : [];
        const channelResults = members.map((m) => {
          const key = FdsnBatch.isUsableMember(m) ? memberKey(m) : '';
          const timespans = key ? availability.timespans.get(key) || [] : [];
          const epochs = key ? epochsMap.get(key) || [] : [];
          if (!key || availability.failed.has(key)) {
            return {
              ok: false,
              member: m,
              timespans: [],
              epochs,
              monthRates: win.months.map(() => null),
              quarterRate: null,
            };
          }
          const monthRates = win.monthRanges.map((mr) =>
            rateForTimespans(timespans, epochs, mr.startMs, mr.endMs)
          );
          const quarterRate = rateForTimespans(timespans, epochs, win.rangeStartMs, win.rangeEndMs);
          return { ok: true, member: m, timespans, epochs, monthRates, quarterRate };
        });

        const byStation = new Map();
        channelResults.forEach((cr) => {
          const sk = stationKey(cr.member);
          let bucket = byStation.get(sk);
          if (!bucket) {
            bucket = {
              station: sk,
              monthBuckets: win.months.map(() => []),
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
      }

      lastExport = {
        year: win.year,
        quarter: win.quarter,
        months: win.months.slice(),
        groups: exportGroups,
      };
      setExportEnabled(exportGroups.some((g) => (g.rows || []).length > 0));

      resultsEl.innerHTML = renderGroupsTabbed(
        exportGroups,
        win.months,
        periodCodeLabel(win.quarter),
        periodAvgCaption(win.quarter)
      );
      showQuarterlyResults(true);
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
      showQuarterlyResults(false);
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
  showQuarterlyResults(false);
  loadGroupPicker();
  const openSettingsBtn = document.getElementById('quarterlyOpenSettings');
  if (openSettingsBtn) {
    openSettingsBtn.addEventListener('click', () => {
      if (window.AppTabs && typeof window.AppTabs.activate === 'function') {
        window.AppTabs.activate('settings');
      }
    });
  }
  queryBtn.addEventListener('click', runQuery);
  if (exportBtn) exportBtn.addEventListener('click', downloadExcel);
  if (gapBtn) gapBtn.addEventListener('click', downloadGaps);
  if (selectAllGroupsBtn) selectAllGroupsBtn.addEventListener('click', () => setAllGroupChecks(true));
  if (deselectAllGroupsBtn) deselectAllGroupsBtn.addEventListener('click', () => setAllGroupChecks(false));
  if (groupChecksEl) {
    groupChecksEl.addEventListener('change', (ev) => {
      if (ev.target && ev.target.matches && ev.target.matches('input[type="checkbox"][data-group-id]')) {
        rememberSelectionFromDom();
      }
    });
  }
  window.addEventListener('app:groups-saved', () => {
    loadGroupPicker();
  });
  window.addEventListener('app:tabchange', (ev) => {
    if (ev.detail && ev.detail.tab === 'quarterly') loadGroupPicker();
  });

  resultsEl.addEventListener('click', (ev) => {
    const tabBtn = ev.target && ev.target.closest ? ev.target.closest('button.group-tab') : null;
    if (tabBtn) {
      const gid = tabBtn.getAttribute('data-group-tab');
      if (gid) activateGroupTab(gid);
      return;
    }
    const chartBtn =
      ev.target && ev.target.closest ? ev.target.closest('button[data-action="station-rate-chart"]') : null;
    if (chartBtn) {
      const gid = chartBtn.getAttribute('data-group');
      const scope = chartBtn.getAttribute('data-scope') || 'quarter';
      const monthIndex = Number(chartBtn.getAttribute('data-month-index'));
      if (gid && (scope === 'month' || chartBtn.getAttribute('data-scope') === 'quarter')) {
        openGroupAvailability(gid, scope, monthIndex);
        return;
      }
      if (gid) {
        openStationRateModal(gid, {
          scope,
          monthIndex: Number.isFinite(monthIndex) ? monthIndex : undefined,
        });
      }
      return;
    }
    const btn = ev.target && ev.target.closest ? ev.target.closest('button.rate-link') : null;
    if (!btn) return;
    showChartForClick(btn);
  });

  if (stationRateApplyBtn) stationRateApplyBtn.addEventListener('click', () => applyStationRateChartOptions());
  if (stationRateSaveBtn) stationRateSaveBtn.addEventListener('click', () => saveStationRateChartImage());
  if (stationRateLabelsToggleEl) {
    stationRateLabelsToggleEl.addEventListener('change', () => {
      if (stationRateState) applyStationRateChartOptions();
    });
  }

  if (modalEl) {
    modalEl.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-modal-close') != null) {
        closeRateModal();
      }
    });
  }
  if (stationRateModalEl) {
    stationRateModalEl.addEventListener('click', (ev) => {
      const t = ev.target;
      if (t && t.getAttribute && t.getAttribute('data-modal-close') != null) {
        closeStationRateModal();
      }
    });
  }
  document.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape') return;
    if (stationRateModalEl && !stationRateModalEl.hasAttribute('hidden')) {
      closeStationRateModal();
      return;
    }
    if (modalEl && !modalEl.hasAttribute('hidden')) {
      closeRateModal();
    }
  });
})();
