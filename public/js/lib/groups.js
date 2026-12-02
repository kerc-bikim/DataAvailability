/**
 * GNSS 관측소 그룹에서 조회할 관측소 코드를 고릅니다.
 */
(function (global) {
  function newGroupId() {
    const salt = Math.random().toString(36).slice(2, 7);
    return `g_${Date.now().toString(36)}_${salt}`;
  }

  function stationsInGroups(groups, selectedIds) {
    const chosen = new Set(selectedIds);
    const codes = [];
    const seen = new Set();
    for (const group of groups) {
      if (!chosen.has(group.id)) continue;
      for (const station of group.stations) {
        const code = station.trim();
        if (!code || seen.has(code)) continue;
        seen.add(code);
        codes.push(code);
      }
    }
    return codes;
  }

  const api = { newGroupId, stationsInGroups };
  global.GnssGroups = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
