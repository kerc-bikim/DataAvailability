/**
 * 월별·분기 수신율 표.
 * 각 칸은 그 달 1일부터 말일까지 전체 시간을 분모로 합니다. 점이 없거나 0인 시간은 0으로 둡니다.
 */
(function (global) {
  const time = typeof module === 'object' && module.exports ? require('../core/time') : global.AvailTime;

  function rateColumns(startIso, endIso) {
    const startMs = Date.parse(startIso);
    const endMs = Date.parse(endIso);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || !(endMs > startMs)) {
      return { columns: [], periodTitle: '수신율' };
    }

    const columns = [];
    let year = new Date(startMs).getUTCFullYear();
    let month = new Date(startMs).getUTCMonth();
    while (Date.UTC(year, month, 1) < endMs) {
      const monthStart = Date.UTC(year, month, 1);
      const monthEnd = Date.UTC(year, month + 1, 1);
      const colStart = Math.max(monthStart, startMs);
      const colEnd = Math.min(monthEnd, endMs);
      if (colEnd > colStart) {
        columns.push({
          key: `${year}-${month + 1}`,
          label: `${month + 1}월`,
          startMs: colStart,
          endMs: colEnd,
        });
      }
      month += 1;
      if (month === 12) {
        month = 0;
        year += 1;
      }
    }

    const period = time.rangePeriod(time.toUtcInput(startMs), time.toUtcInput(endMs));
    const periodLabel = period && period.period === 'all' ? '전체' : period ? `Q${period.period}` : '구간';
    const periodTitle =
      period && period.period === 'all' ? '그룹 평균 연간 수신율' : period ? '그룹 평균 분기 수신율' : '그룹 평균 수신율';
    columns.push({ key: 'period', label: periodLabel, startMs, endMs });
    return { columns, periodTitle };
  }

  function storedMean(row, startMs, endMs) {
    if (!(endMs > startMs)) return null;
    let sum = 0;
    for (const span of row.timespans || []) {
      if (span.value == null) continue;
      const spanStart = Date.parse(span.start);
      const spanEnd = Date.parse(span.end);
      if (Number.isNaN(spanStart) || Number.isNaN(spanEnd)) continue;
      const overlap = Math.max(0, Math.min(spanEnd, endMs) - Math.max(spanStart, startMs));
      if (overlap <= 0) continue;
      sum += span.value * overlap;
    }
    return sum / (endMs - startMs);
  }

  function meanOf(values) {
    const present = values.filter((value) => value != null);
    if (present.length === 0) return null;
    return present.reduce((total, value) => total + value, 0) / present.length;
  }

  function buildRateTable(rows, startIso, endIso) {
    const { columns, periodTitle } = rateColumns(startIso, endIso);
    const stations = rows.map((row) => ({
      station: row.station,
      cells: columns.map((column) => storedMean(row, column.startMs, column.endMs)),
    }));
    const average = columns.map((_, index) => meanOf(stations.map((station) => station.cells[index] ?? null)));
    return {
      columns,
      stations,
      average,
      groupAverage: average[average.length - 1] ?? null,
      periodTitle,
    };
  }

  function roundStoredRate(value) {
    if (value == null || !Number.isFinite(value)) return null;
    return Math.round((value + Number.EPSILON) * 100) / 100;
  }

  function periodRateLabel(year, period) {
    if (period === 'all') return { periodLabel: `${year} 전체`, legend: '전체 수신율' };
    return { periodLabel: `${year} Q${period}`, legend: `Q${period} 수신율` };
  }

  const api = { rateColumns, storedMean, buildRateTable, roundStoredRate, periodRateLabel };
  global.GnssRate = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
