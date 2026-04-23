/**
 * 앱 상태: 선택된 기간, 네트워크/스테이션/채널, 쿼리 결과, 페이징
 */
const AppState = {
  startDate: '',
  endDate: '',
  extentDatasources: [],
  selectedChannels: [],
  queryResults: [],
  loading: false,
  error: null,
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

  setSelectedChannels(channels) {
    this.selectedChannels = channels || [];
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

  setCurrentPage(page) {
    this.currentPage = Math.max(1, Math.floor(page));
  },

  setTotalChannelCount(count) {
    this.totalChannelCount = Math.max(0, Math.floor(count));
  },

  getSelectedNSLC() {
    return this.selectedChannels.map((c) => ({
      network: c.network,
      station: c.station,
      location: c.location || '',
      channel: c.channel,
    }));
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
