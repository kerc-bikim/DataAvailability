/**
 * 가용성 타임라인 차트 (ApexCharts rangeBar)
 * 가용 구간: 녹색, Gap(비가용): 빨간색, 비운영(관측소 start/end 밖): 회색
 */
const AvailabilityChart = {
  chart: null,
  containerId: 'chartContainer',

  _spanToMsPair(span) {
    if (!Array.isArray(span) || span.length < 2) return null;
    const a = new Date(span[0]).getTime();
    const b = new Date(span[1]).getTime();
    if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) return null;
    return [a, b];
  },

  computeGaps(timespans, rangeStart, rangeEnd) {
    if (
      rangeStart == null ||
      rangeEnd == null ||
      !Number.isFinite(rangeStart) ||
      !Number.isFinite(rangeEnd) ||
      rangeStart >= rangeEnd
    ) {
      return [];
    }
    const sorted = (timespans || [])
      .map((s) => this._spanToMsPair(s))
      .filter((pair) => pair != null && pair[1] > rangeStart && pair[0] < rangeEnd)
      .sort((a, b) => a[0] - b[0]);
    const gaps = [];
    let prevEnd = rangeStart;
    for (const [s, e] of sorted) {
      if (s > prevEnd) gaps.push([prevEnd, Math.min(s, rangeEnd)]);
      prevEnd = Math.max(prevEnd, e);
    }
    if (prevEnd < rangeEnd) gaps.push([prevEnd, rangeEnd]);
    return gaps;
  },

  render(queryResults, startDate, endDate) {
    const container = document.getElementById(this.containerId);
    if (!container) return;

    const rangeStart = startDate ? new Date(startDate + 'T00:00:00Z').getTime() : null;
    const rangeEnd = endDate ? new Date(endDate + 'T23:59:59.999Z').getTime() : null;
    if (
      rangeStart != null &&
      rangeEnd != null &&
      (!Number.isFinite(rangeStart) || !Number.isFinite(rangeEnd) || rangeStart >= rangeEnd)
    ) {
      console.warn('AvailabilityChart: 유효하지 않은 조회 기간입니다.');
      try {
        if (this.chart) this.chart.destroy();
      } catch (_) {
        /* ignore */
      }
      this.chart = null;
      container.innerHTML = '';
      return;
    }

    const availableData = [];
    const gapData = [];
    const outOfOpData = [];
    const uniqueLabels = new Set();

    (queryResults || []).forEach((ds) => {
      if (!ds || typeof ds !== 'object') return;
      const label = [ds.network, ds.station, ds.location || '--', ds.channel].filter(Boolean).join(' ') || '(unknown)';
      uniqueLabels.add(label);
      const rs = rangeStart != null && Number.isFinite(rangeStart) ? rangeStart : null;
      const re = rangeEnd != null && Number.isFinite(rangeEnd) ? rangeEnd : null;
      const stationStart =
        ds.stationStart != null && Number.isFinite(ds.stationStart) ? ds.stationStart : rs;
      const stationEnd = ds.stationEnd != null && Number.isFinite(ds.stationEnd) ? ds.stationEnd : re;
      const effectiveStart = Math.max(rs != null ? rs : 0, stationStart != null ? stationStart : rs != null ? rs : 0);
      const effectiveEnd = Math.min(re != null ? re : 0, stationEnd != null ? stationEnd : re != null ? re : 0);
      if (!Number.isFinite(effectiveStart) || !Number.isFinite(effectiveEnd) || effectiveStart >= effectiveEnd) {
        return;
      }

      const timespans = ds.timespans || [];
      timespans.forEach((span) => {
        const pair = this._spanToMsPair(span);
        if (!pair) return;
        const [start, end] = pair;
        const clipStart = Math.max(start, effectiveStart);
        const clipEnd = Math.min(end, effectiveEnd);
        if (clipEnd > clipStart) availableData.push({ x: label, y: [clipStart, clipEnd] });
      });
      const gaps = this.computeGaps(timespans, effectiveStart, effectiveEnd);
      gaps.forEach(([start, end]) => {
        gapData.push({ x: label, y: [start, end] });
      });
      if (rs != null && effectiveStart > rs) {
        outOfOpData.push({ x: label, y: [rs, effectiveStart] });
      }
      if (re != null && re > effectiveEnd) {
        outOfOpData.push({ x: label, y: [effectiveEnd, re] });
      }
    });

    const labels = Array.from(uniqueLabels).sort();
    const seriesList = [
      { name: '가용 구간', data: availableData },
      { name: 'Gap (비가용)', data: gapData },
      { name: '비운영 (운영 기간 외)', data: outOfOpData },
    ];

    const options = {
      series: seriesList,
      chart: {
        type: 'rangeBar',
        height: Math.max(300, labels.length * 28),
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
      if (this.chart) {
        try {
          this.chart.destroy();
        } catch (_) {
          this.chart = null;
        }
      }
      if (typeof ApexCharts === 'undefined') {
        throw new AppError('ApexCharts를 불러오지 못했습니다.', { status: 500, code: 'CHART_LIB_MISSING' });
      }
      this.chart = new ApexCharts(container, options);
      this.chart.render();
    } catch (e) {
      this.chart = null;
      throw e instanceof AppError ? e : AppError.fromUnknown(e, '차트 렌더 오류');
    }
  },

  destroy() {
    if (this.chart) {
      try {
        this.chart.destroy();
      } catch (_) {
        /* ignore */
      }
      this.chart = null;
    }
  },
};
