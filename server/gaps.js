/** Flat gap rows. Times stay UTC without a suffix. */

const { parseTime } = require('./timeutil');

function periodWindow(year, period) {
  if (year < 1970 || year > 2100) throw new Error('year는 1970부터 2100까지입니다.');
  const text = String(period).trim().toLowerCase();
  if (text === 'all') {
    return {
      start: new Date(Date.UTC(year, 0, 1)),
      end: new Date(Date.UTC(year + 1, 0, 1)),
      period: 'all',
    };
  }
  if (!['1', '2', '3', '4'].includes(text)) throw new Error('period는 1, 2, 3, 4 또는 all 입니다.');
  const startMonth = (Number(text) - 1) * 3;
  const start = new Date(Date.UTC(year, startMonth, 1));
  const end = startMonth === 9
    ? new Date(Date.UTC(year + 1, 0, 1))
    : new Date(Date.UTC(year, startMonth + 3, 1));
  return { start, end, period: text };
}

function formatPlain(value) {
  return value.toISOString().replace(/\.\d{3}Z$/, '').replace(/Z$/, '');
}

function flatGaps(rows) {
  const items = [];
  for (const row of rows) {
    for (const gap of row.gaps) {
      const start = parseTime(gap.start);
      const end = parseTime(gap.end);
      const seconds = Math.round((end.getTime() - start.getTime()) / 1000);
      if (seconds <= 0) continue;
      items.push({
        station: row.station,
        channel: '',
        start: formatPlain(start),
        end: formatPlain(end),
        seconds,
      });
    }
  }
  items.sort((a, b) => a.station.localeCompare(b.station) || a.channel.localeCompare(b.channel) || a.start.localeCompare(b.start));
  return items;
}

function gapListResponse(rows, meta) {
  return {
    year: meta.year,
    period: meta.period,
    group: meta.group,
    groupName: meta.groupName,
    start: formatPlain(meta.start),
    end: formatPlain(meta.end),
    gaps: flatGaps(rows),
  };
}

module.exports = { periodWindow, formatPlain, flatGaps, gapListResponse };
