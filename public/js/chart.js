/**
 * 가용성 타임라인 차트 (ApexCharts rangeBar)
 * 가용: 녹색, Gap(운영 중 비가용): 빨강, 비운영(epoch 밖): 회색
 */
const AvailabilityChart = {
  chart: null,
  /** @type {Record<string, any>} */
  _instances: {},
  containerId: 'chartContainer',

  _aggregateByLabel(queryResults) {
    const map = new Map();
    (queryResults || []).forEach((ds) => {
      if (!ds || typeof ds !== 'object') return;
      const label = AvailTime.nslcLabel(ds.network, ds.station, ds.location, ds.channel) || '(unknown)';
      let bucket = map.get(label);
      if (!bucket) {
        bucket = { label, timespans: [], stationEpochs: [] };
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

  /**
   * @param {Array} queryResults
   * @param {string} startDate YYYY-MM-DD
   * @param {string} endDate YYYY-MM-DD (포함)
   * @param {{ container?: HTMLElement, instanceKey?: string }} [opts]
   */
  render(queryResults, startDate, endDate, opts = {}) {
    const instanceKey = opts.instanceKey || 'main';
    const container = opts.container || document.getElementById(this.containerId);
    if (!container) return;

    const { startMs: rangeStart, endMs: rangeEnd } = AvailTime.utcDayRangeMs(startDate, endDate);
    if (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart >= rangeEnd) {
      console.warn('AvailabilityChart: 유효하지 않은 조회 기간입니다.');
      this.destroy(instanceKey);
      container.innerHTML = '';
      return;
    }

    const availableData = [];
    const gapData = [];
    const outOfOpData = [];
    const labels = [];

    this._aggregateByLabel(queryResults).forEach((ds) => {
      const label = ds.label;
      labels.push(label);

      const opIntervals = AvailTime.clipEpochsToRange(ds.stationEpochs, rangeStart, rangeEnd);
      const outOfOp = AvailTime.gapsOutside(opIntervals, rangeStart, rangeEnd);
      outOfOp.forEach(([start, end]) => outOfOpData.push({ x: label, y: [start, end] }));

      if (opIntervals.length === 0) return;

      const available = AvailTime.availableInsideEpochs(ds.timespans, opIntervals);
      available.forEach(([start, end]) => availableData.push({ x: label, y: [start, end] }));

      const gaps = AvailTime.gapsInsideEpochs(available, opIntervals);
      gaps.forEach(([start, end]) => gapData.push({ x: label, y: [start, end] }));
    });

    labels.sort();
    const seriesList = [
      { name: '가용 구간', data: availableData },
      { name: 'Gap (비가용)', data: gapData },
      { name: '비운영 (운영 기간 외)', data: outOfOpData },
    ];

    const options = {
      series: seriesList,
      chart: {
        type: 'rangeBar',
        height: Math.max(300, Math.max(labels.length, 1) * 28),
        toolbar: { show: true },
        zoom: { enabled: true },
      },
      colors: ['#22c55e', '#ef4444', '#94a3b8'],
      plotOptions: {
        bar: {
          horizontal: true,
          rangeBarGroupRows: true,
          barHeight: '70%',
        },
      },
      xaxis: {
        type: 'datetime',
        min: rangeStart,
        max: rangeEnd,
        labels: {
          datetimeUTC: true,
          format: 'yyyy-MM-dd HH:mm',
        },
      },
      yaxis: {
        labels: { maxWidth: 260 },
      },
      tooltip: {
        x: { format: 'yyyy-MM-dd HH:mm:ss' },
        custom: function ({ seriesIndex, dataPointIndex, w }) {
          const series = w.globals.initialSeries[seriesIndex];
          const d = series && series.data ? series.data[dataPointIndex] : null;
          if (!d || !Array.isArray(d.y) || d.y.length < 2) {
            return '';
          }
          const t0 = Number(d.y[0]);
          const t1 = Number(d.y[1]);
          if (!Number.isFinite(t0) || !Number.isFinite(t1)) {
            return '';
          }
          const types = ['가용', 'Gap (비가용)', '비운영 (운영 기간 외)'];
          const type = types[seriesIndex] != null ? types[seriesIndex] : '구간';
          const start = DomEscape.escapeHtml(new Date(t0).toISOString());
          const end = DomEscape.escapeHtml(new Date(t1).toISOString());
          const typeEsc = DomEscape.escapeHtml(type);
          return (
            '<div class="apexcharts-tooltip-rangebar"><div><strong>' +
            typeEsc +
            '</strong></div><div>시작: ' +
            start +
            '</div><div>종료: ' +
            end +
            '</div></div>'
          );
        },
      },
      legend: {
        show: true,
        position: 'top',
      },
      grid: { padding: { left: 16 } },
    };

    try {
      this.destroy(instanceKey);
      container.innerHTML = '';
      if (typeof ApexCharts === 'undefined') {
        throw new AppError('ApexCharts를 불러오지 못했습니다.', { status: 500, code: 'CHART_LIB_MISSING' });
      }
      const chart = new ApexCharts(container, options);
      this._instances[instanceKey] = chart;
      if (instanceKey === 'main') this.chart = chart;
      chart.render();
    } catch (e) {
      this._instances[instanceKey] = null;
      if (instanceKey === 'main') this.chart = null;
      throw e instanceof AppError ? e : AppError.fromUnknown(e, '차트 렌더 오류');
    }
  },

  destroy(instanceKey) {
    const key = instanceKey || 'main';
    const chart = this._instances[key] || (key === 'main' ? this.chart : null);
    if (chart) {
      try {
        chart.destroy();
      } catch (_) {
        /* ignore */
      }
    }
    delete this._instances[key];
    if (key === 'main') this.chart = null;
  },
};
