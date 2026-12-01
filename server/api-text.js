/**
 * API 응답 문구. lang을 빼면 en이고, ko만 한글입니다.
 */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const PHRASES = {
  lang: ['lang must be en or ko.', 'lang는 en 또는 ko 입니다.'],
  product: ['product must be fdsn or gnss.', 'product는 fdsn 또는 gnss 입니다.'],
  format: ['format must be {list}.', 'format은 {list} 입니다.'],
  groupLimit: ['A request can include at most {max} groups.', 'group은 {max}개까지입니다.'],
  fdsnWindow: ['FDSN uses only year, period, and group.', '지진/공중음파는 year, period, group만 사용합니다.'],
  needYearPeriod: ['year and period are required.', 'year와 period가 필요합니다.'],
  needGroup: ['group is required.', 'group이 필요합니다.'],
  oneWindow: ['Send either year and period, or start and end.', 'year와 period, 또는 start와 end 중 하나만 보내세요.'],
  oneTarget: ['Send either group or sta.', 'group 또는 sta 중 하나만 보내세요.'],
  needTarget: ['group or sta is required.', 'group 또는 sta가 필요합니다.'],
  needStartEnd: ['Both start and end are required.', 'start와 end가 모두 필요합니다.'],
  needWindow: ['year and period, or start and end, are required.', 'year와 period, 또는 start와 end가 필요합니다.'],
  yearRange: ['year must be from 1970 to 2100.', 'year는 1970부터 2100까지입니다.'],
  periodValues: ['period must be 1, 2, 3, 4, or all.', 'period는 1, 2, 3, 4 또는 all 입니다.'],
  groupMissing: ['Group was not found.', '그룹을 찾지 못했습니다.'],
  gnssRates: ['Could not load GNSS availability.', 'GNSS 수신율을 조회하지 못했습니다.'],
  gnssGroups: ['Could not read GNSS groups.', 'GNSS 그룹을 읽지 못했습니다.'],
  gnssGaps: ['Could not load GNSS gaps.', 'GNSS 공백을 조회하지 못했습니다.'],
  oneGroup: ['{name} requires exactly one group.', '{name}는 그룹이 하나여야 합니다.'],
  chartName: ['chart', '차트'],
  timelineName: ['timeline', '타임라인'],
  mustNumber: ['{name} must be a number.', '{name}은 숫자여야 합니다.'],
  scope: ['scope must be month or period.', 'scope는 month 또는 period 입니다.'],
  monthRange: ['month must be from 1 to 12.', 'month는 1부터 12까지입니다.'],
  monthMissing: ['That month is outside the period.', '해당 월이 기간에 없습니다.'],
  stationMissing: ['Station was not found.', '관측소를 찾지 못했습니다.'],
  badRange: ['start and end are not valid.', 'start와 end가 올바르지 않습니다.'],
  channelsProduct: ['The channel table accepts only product=fdsn.', '채널 표는 product=fdsn 만 사용할 수 있습니다.'],
  channelsTarget: ['group or network is required.', 'group 또는 network가 필요합니다.'],
  channelsOneGroup: ['The channel table accepts only one group.', '채널 표의 group은 하나여야 합니다.'],
  fdsnDown: ['Could not reach FDSNWS.', 'FDSNWS에 연결할 수 없습니다.'],
  fdsnRead: ['Could not read the FDSNWS response.', 'FDSNWS 응답을 읽지 못했습니다.'],
  yOrder: ['ymax must be greater than ymin.', 'Y축 최대값은 최소값보다 커야 합니다.'],
  method: ['Only GET is allowed.', 'GET만 허용됩니다.'],
  notFound: ['The requested resource was not found.', '요청한 리소스가 없습니다.'],
  ratesFail: ['Could not load availability.', '수신율을 조회하지 못했습니다.'],
  gapsFail: ['Could not load gaps.', '공백을 조회하지 못했습니다.'],
  upstreamLarge: ['The upstream response is too large.', '업스트림 응답이 너무 큽니다.'],
  group: ['Group', '그룹'],
  station: ['Station', '관측소'],
  average: ['Average', '평균'],
  summary: ['Summary', '요약'],
  yearMeta: ['Year: {year}', '연도: {year}'],
  periodMeta: ['Period: {period}', '기간: {period}'],
  groupMeta: ['Group: {name}', '그룹: {name}'],
  rateTitle: ['{year} {period} availability', '{year}년 {period} 수신율'],
  sheetRate: ['Availability', '수신율'],
  yAxis: ['Availability (%)', '수신율 (%)'],
  legend: ['{label} availability', '{label} 수신율'],
  complete: ['Complete', '완전'],
  partial: ['Partial', '부분'],
  gapWord: ['Gap', 'Gap'],
  fileQuarter: ['quarterly-availability', '분기수신율'],
  fileGnss: ['gnss-availability', 'GNSS수신율'],
  fileChart: ['station-availability', '관측소별수신율'],
  fileTimeline: ['timeline', '타임라인'],
  fileChannel: ['channel-availability', '채널수신율'],
  all: ['All', '전체'],
  rangeWord: ['range', '구간'],
  periodWord: ['period', '기간'],
  gapStation: ['station', '관측소명'],
  gapChannel: ['channel', '채널명'],
  gapStart: ['gap_start', '공백시작시간'],
  gapEnd: ['gap_end', '공백끝시간'],
  gapSeconds: ['gap_seconds', '공백기간(초)'],
};

function readLang(params) {
  const raw = (params.get('lang') || 'en').trim().toLowerCase();
  if (raw === 'en' || raw === 'english') return 'en';
  if (raw === 'ko' || raw === 'kr' || raw === 'korean') return 'ko';
  const error = new Error(PHRASES.lang[0]);
  error.status = 400;
  error.code = 'BAD_QUERY';
  throw error;
}

function say(lang, key, vars = {}) {
  const pair = PHRASES[key];
  const text = pair[lang === 'ko' ? 1 : 0];
  return text.replace(/\{(\w+)\}/g, (_, name) => (vars[name] == null ? '' : String(vars[name])));
}

function columnText(column, lang) {
  const monthFromLabel = /^(\d+)월$/.exec(String(column.label || ''));
  const month = column.month || (monthFromLabel ? Number(monthFromLabel[1]) : null);
  if (month) return lang === 'ko' ? `${month}월` : MONTHS[month - 1];
  const raw = String(column.label || '');
  if (column.kind === 'all' || raw === '전체' || raw === 'All') return say(lang, 'all');
  return raw;
}

function localizeTitle(title, lang) {
  if (title === '그룹 평균 분기 수신율') {
    return lang === 'ko' ? title : 'Group average quarterly availability';
  }
  return title || '';
}

module.exports = {
  readLang,
  say,
  columnText,
  localizeTitle,
};
