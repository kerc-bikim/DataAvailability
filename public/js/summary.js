/**
 * 기간별 가용률 계산 및 최종 데이터 수신율 테이블 표시
 */
const Summary = {
  finalTableContainerId: 'finalAvailabilityTable',

  renderFinalAvailabilityTable(queryResults, startDate, endDate) {
    const container = document.getElementById(this.finalTableContainerId);
    if (!container) return;

    if (!queryResults || queryResults.length === 0) {
      container.innerHTML = '<p class="no-data">조회 결과가 없습니다.</p>';
      return;
    }

    const rangeStart = startDate ? new Date(startDate + 'T00:00:00Z').getTime() : null;
    const rangeEnd = endDate ? new Date(endDate + 'T23:59:59.999Z').getTime() : null;
    if (
      rangeStart != null &&
      rangeEnd != null &&
      (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart >= rangeEnd)
    ) {
      container.innerHTML = '<p class="no-data">조회 기간이 유효하지 않습니다.</p>';
      return;
    }

    const rows = queryResults.map((ds) => {
      if (!ds || typeof ds !== 'object') {
        return { label: '(invalid)', rate: 0, availableHours: 0 };
      }
      const rs = rangeStart != null && Number.isFinite(rangeStart) ? rangeStart : null;
      const re = rangeEnd != null && Number.isFinite(rangeEnd) ? rangeEnd : null;
      const stationStart =
        ds.stationStart != null && Number.isFinite(ds.stationStart) ? ds.stationStart : rs;
      const stationEnd = ds.stationEnd != null && Number.isFinite(ds.stationEnd) ? ds.stationEnd : re;
      const effectiveStart = Math.max(rs != null ? rs : 0, stationStart != null ? stationStart : rs != null ? rs : 0);
      const effectiveEnd = Math.min(re != null ? re : 0, stationEnd != null ? stationEnd : re != null ? re : 0);
      const effectiveTotalMs = Math.max(0, effectiveEnd - effectiveStart);

      const timespans = ds.timespans || [];
      let availableMs = 0;
      timespans.forEach((span) => {
        if (!Array.isArray(span) || span.length < 2) return;
        const rawStart = new Date(span[0]).getTime();
        const rawEnd = new Date(span[1]).getTime();
        if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd) || rawEnd <= rawStart) return;
        const start = Math.max(rawStart, effectiveStart);
        const end = Math.min(rawEnd, effectiveEnd);
        if (end > start) availableMs += end - start;
      });
      let rate = effectiveTotalMs > 0 ? (availableMs / effectiveTotalMs) * 100 : 0;
      if (!Number.isFinite(rate)) rate = 0;
      const availableHours = availableMs / (1000 * 60 * 60);
      const label = [ds.network, ds.station, ds.location || '--', ds.channel].filter(Boolean).join(' ');
      return { label, rate, availableHours };
    });

    let table = `
      <table class="summary-table final-availability-table">
        <thead>
          <tr>
            <th>채널 (Network.Station.Location.Channel)</th>
            <th>최종 가용률 (%)</th>
            <th>가용 시간 (h)</th>
          </tr>
        </thead>
        <tbody>
    `;
    rows.forEach((r) => {
      const h = Number.isFinite(r.availableHours) ? r.availableHours.toFixed(2) : '0.00';
      table += `
        <tr>
          <td>${DomEscape.escapeHtml(r.label)}</td>
          <td>${Number.isFinite(r.rate) ? r.rate.toFixed(2) : '0.00'} %</td>
          <td>${h}</td>
        </tr>
      `;
    });
    table += '</tbody></table>';

    container.innerHTML = table;
  },

  render(queryResults, startDate, endDate) {
    this.renderFinalAvailabilityTable(queryResults, startDate, endDate);
  },
};
