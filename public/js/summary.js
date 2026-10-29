/**
 * 기간별 가용률 계산 및 최종 데이터 수신율 테이블
 * - 동일 NSLC datasource 병합
 * - 여러 StationXML epoch 구간만 분모로 사용 (epoch 간 공백은 비운영)
 * - 겹치는 timespan은 merge 후 합산
 */
const Summary = {
  finalTableContainerId: 'finalAvailabilityTable',

  _labelOf(ds) {
    return AvailTime.nslcLabel(ds.network, ds.station, ds.location, ds.channel);
  },

  _aggregateByLabel(queryResults) {
    const map = new Map();
    (queryResults || []).forEach((ds) => {
      if (!ds || typeof ds !== 'object') return;
      const label = this._labelOf(ds);
      let bucket = map.get(label);
      if (!bucket) {
        bucket = {
          label,
          timespans: [],
          stationEpochs: [],
        };
        map.set(label, bucket);
      }
      if (Array.isArray(ds.timespans)) {
        for (const span of ds.timespans) bucket.timespans.push(span);
      }
      if (Array.isArray(ds.stationEpochs) && ds.stationEpochs.length) {
        for (const ep of ds.stationEpochs) bucket.stationEpochs.push(ep);
      } else if (ds.stationStart != null || ds.stationEnd != null) {
        bucket.stationEpochs.push({ startMs: ds.stationStart, endMs: ds.stationEnd });
      }
    });
    return Array.from(map.values());
  },

  renderFinalAvailabilityTable(queryResults, startDate, endDate) {
    const container = document.getElementById(this.finalTableContainerId);
    if (!container) return;

    if (!queryResults || queryResults.length === 0) {
      container.innerHTML = '<p class="no-data">조회 결과가 없습니다.</p>';
      return;
    }

    const { startMs: rangeStart, endMs: rangeEnd } = AvailTime.utcDayRangeMs(startDate, endDate);
    if (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart >= rangeEnd) {
      container.innerHTML = '<p class="no-data">조회 기간이 유효하지 않습니다.</p>';
      return;
    }

    const aggregated = this._aggregateByLabel(queryResults);

    const rows = aggregated.map((ds) => {
      const opIntervals = AvailTime.clipEpochsToRange(ds.stationEpochs, rangeStart, rangeEnd);
      const effectiveTotalMs = AvailTime.totalMs(opIntervals);
      const available = AvailTime.availableInsideEpochs(ds.timespans, opIntervals);
      const availableMs = AvailTime.totalMs(available);
      let rate = effectiveTotalMs > 0 ? (availableMs / effectiveTotalMs) * 100 : 0;
      if (!Number.isFinite(rate)) rate = 0;
      if (rate > 100) rate = 100;
      if (rate < 0) rate = 0;
      rate = AvailTime.roundRatePercent(rate);
      const availableHours = availableMs / (1000 * 60 * 60);
      return { label: ds.label, rate, availableHours };
    });

    const parts = [
      '<table class="summary-table final-availability-table">',
      '<thead><tr>',
      '<th>채널 (Network.Station.Location.Channel)</th>',
      '<th>최종 가용률 (%)</th>',
      '<th>가용 시간 (h)</th>',
      '</tr></thead>',
      '<tbody>',
    ];
    for (const r of rows) {
      const h = Number.isFinite(r.availableHours) ? r.availableHours.toFixed(2) : '0.00';
      const rate = AvailTime.formatRatePercent(r.rate);
      parts.push(
        '<tr>',
        `<td>${DomEscape.escapeHtml(r.label)}</td>`,
        `<td>${rate === '—' ? '0.00' : rate} %</td>`,
        `<td>${h}</td>`,
        '</tr>'
      );
    }
    parts.push('</tbody></table>');
    container.innerHTML = parts.join('');
  },

  render(queryResults, startDate, endDate) {
    this.renderFinalAvailabilityTable(queryResults, startDate, endDate);
  },
};
