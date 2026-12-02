/**
 * GNSS 화면의 시각·수신율 표시.
 */
(function (global) {
  const time = typeof module === 'object' && module.exports ? require('../core/time') : global.AvailTime;

  function formatDateDoy(ms, withTime = false) {
    if (!Number.isFinite(ms)) return '—';
    const date = new Date(ms);
    const pad = (part) => String(part).padStart(2, '0');
    const ymd = `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
    const clock = `${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
    const midnight = date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0;
    const head = withTime || !midnight ? `${ymd} ${clock}` : ymd;
    return `${head} (DOY ${time.dayOfYear(ms)})`;
  }

  function formatIso8601(value) {
    const ms = Date.parse(value);
    if (Number.isNaN(ms)) return '';
    const date = new Date(ms);
    const pad = (part) => String(part).padStart(2, '0');
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}T${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())}`;
  }

  function formatUtc(value) {
    const ms = typeof value === 'number' ? value : Date.parse(value);
    if (Number.isNaN(ms)) return '—';
    const date = new Date(ms);
    const pad = (part) => String(part).padStart(2, '0');
    return `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}`;
  }

  function formatValue(value) {
    const rounded = Math.round(value * 100) / 100;
    const text = Number.isInteger(rounded) ? String(rounded) : String(rounded);
    return `${text}%`;
  }

  function formatStored(min, max) {
    if (min == null || max == null) return '—';
    if (Math.abs(min - max) < 0.001) return formatValue(min);
    return `${formatValue(min)} ~ ${formatValue(max)}`;
  }

  function formatHours(hours) {
    if (!Number.isFinite(hours)) return '—';
    const rounded = Math.round(hours * 100) / 100;
    const text = Number.isInteger(rounded) ? rounded.toFixed(0) : String(rounded);
    return `${text}시간`;
  }

  function formatDuration(seconds, gapCount) {
    if (gapCount <= 0) return '—';
    const total = Math.max(0, Math.round(seconds));
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const secs = total % 60;
    const parts = [];
    if (days) parts.push(`${days}일`);
    if (hours) parts.push(`${hours}시간`);
    if (minutes) parts.push(`${minutes}분`);
    if (secs && total < 3600) parts.push(`${secs}초`);
    return parts.length > 0 ? parts.join(' ') : '0초';
  }

  const api = {
    formatDateDoy,
    formatIso8601,
    formatUtc,
    formatValue,
    formatStored,
    formatHours,
    formatDuration,
  };
  global.GnssFormat = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
