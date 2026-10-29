/**
 * 앱 상태: 선택된 기간, extent 결과, 쿼리 결과, 페이징, 진행중(inFlight)
 */
const AppState = {
  startDate: '',
  endDate: '',
  extentDatasources: [],
  queryResults: [],
  loading: false,
  error: null,
  inFlight: false,
  pageSize: 20,
  currentPage: 1,
  totalChannelCount: 0,

  setDateRange(start, end) {
    this.startDate = start;
    this.endDate = end;
  },

  setExtentDatasources(datasources) {
    this.extentDatasources = datasources || [];
  },

  setQueryResults(results) {
    this.queryResults = results || [];
  },

  setLoading(loading) {
    this.loading = !!loading;
  },

  setError(err) {
    this.error = err ? String(err) : null;
  },

  setInFlight(v) {
    this.inFlight = !!v;
  },

  setCurrentPage(page) {
    this.currentPage = Math.max(1, Math.floor(page));
  },

  setTotalChannelCount(count) {
    this.totalChannelCount = Math.max(0, Math.floor(count));
  },

  getChannelSliceForPage(channels) {
    const list = Array.isArray(channels) ? channels : [];
    const total = list.length;
    this.setTotalChannelCount(total);
    if (total === 0) return [];
    const size = this.pageSize;
    const start = (this.currentPage - 1) * size;
    return list.slice(start, start + size);
  },

  getTotalPages() {
    if (this.totalChannelCount <= 0 || this.pageSize <= 0) return 0;
    return Math.ceil(this.totalChannelCount / this.pageSize);
  },

  hasMultiplePages() {
    return this.totalChannelCount > this.pageSize;
  },
};
