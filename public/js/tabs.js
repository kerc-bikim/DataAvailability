/**
 * 상단 탭 전환: availability | quarterly | settings | api
 * 그룹 설정에 미저장 변경이 있으면 다른 탭 이동 전 확인
 */
(function () {
  const tabs = Array.from(document.querySelectorAll('[data-tab]'));
  const panels = {
    availability: document.getElementById('panel-availability'),
    quarterly: document.getElementById('panel-quarterly'),
    settings: document.getElementById('panel-settings'),
    api: document.getElementById('panel-api'),
  };

  let currentTab = 'availability';

  function activate(tabId, opts) {
    if (!panels[tabId]) return false;
    const force = opts && opts.force;
    if (!force && currentTab === 'settings' && tabId !== 'settings') {
      const gs = window.GroupsSettings;
      if (gs && typeof gs.confirmDiscardIfDirty === 'function' && !gs.confirmDiscardIfDirty()) {
        return false;
      }
    }
    if (currentTab === tabId) {
      // 동일 탭이어도 URL/패널 동기화는 허용
    }
    tabs.forEach((btn) => {
      const on = btn.dataset.tab === tabId;
      btn.classList.toggle('active', on);
      if (btn.getAttribute('role') === 'tab') btn.setAttribute('aria-selected', on ? 'true' : 'false');
      else btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    Object.keys(panels).forEach((id) => {
      const el = panels[id];
      if (!el) return;
      const on = id === tabId;
      el.classList.toggle('active', on);
      if (on) el.removeAttribute('hidden');
      else el.setAttribute('hidden', '');
    });
    currentTab = tabId;
    try {
      if (window.history && window.history.replaceState) {
        const url = new URL(window.location.href);
        if (tabId === 'availability') url.searchParams.delete('tab');
        else url.searchParams.set('tab', tabId);
        window.history.replaceState({}, '', url);
      }
    } catch (_) {
      /* ignore */
    }
    window.dispatchEvent(new CustomEvent('app:tabchange', { detail: { tab: tabId } }));
    return true;
  }

  tabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      activate(btn.dataset.tab);
    });
  });

  let initial = 'availability';
  try {
    const q = new URL(window.location.href).searchParams.get('tab');
    if (q && panels[q]) initial = q;
  } catch (_) {
    /* ignore */
  }
  activate(initial, { force: true });

  window.AppTabs = { activate, getCurrent: () => currentTab };
})();
