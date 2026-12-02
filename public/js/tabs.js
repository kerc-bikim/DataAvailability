/**
 * 상단 탭 전환: availability | quarterly | settings | api
 * 주소에 tab이 없으면 분기 수신율이 기본 화면이다.
 * 그룹 설정에 미저장 변경이 있으면 다른 탭 이동 전 확인
 */
(function () {
  const DEFAULT_TAB = 'quarterly';
  const tabs = Array.from(document.querySelectorAll('[data-tab]'));
  const panels = {
    availability: document.getElementById('panel-availability'),
    quarterly: document.getElementById('panel-quarterly'),
    settings: document.getElementById('panel-settings'),
    api: document.getElementById('panel-api'),
  };

  let currentTab = DEFAULT_TAB;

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
    const shell = document.querySelector('.app-shell-top');
    const gnssProduct = window.APP_PRODUCT === 'gnss';
    if (shell) {
      shell.classList.toggle('is-api', tabId === 'api');
      shell.classList.toggle('mode-gnss', gnssProduct);
      shell.classList.toggle('mode-fdsn', !gnssProduct);
    }
    const fdsnLink = document.querySelector('.product-link-fdsn');
    const gnssLink = document.querySelector('.product-link-gnss');
    if (fdsnLink) {
      const onProduct = !gnssProduct && tabId !== 'api';
      fdsnLink.classList.toggle('active', onProduct);
      if (onProduct) fdsnLink.setAttribute('aria-current', 'page');
      else fdsnLink.removeAttribute('aria-current');
    }
    if (gnssLink) {
      const onProduct = gnssProduct && tabId !== 'api';
      gnssLink.classList.toggle('active', onProduct);
      if (onProduct) gnssLink.setAttribute('aria-current', 'page');
      else gnssLink.removeAttribute('aria-current');
    }
    const tablist = document.querySelector('.app-tabs');
    if (tablist) tablist.setAttribute('aria-hidden', tabId === 'api' ? 'true' : 'false');
    try {
      if (window.history && window.history.replaceState) {
        const url = new URL(window.location.href);
        if (tabId === DEFAULT_TAB) url.searchParams.delete('tab');
        else url.searchParams.set('tab', tabId);
        if (tabId !== 'api') url.searchParams.delete('product');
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

  if (window.APP_PRODUCT === 'gnss') {
    const availabilityTab = document.querySelector('[data-tab="availability"]');
    if (availabilityTab) availabilityTab.hidden = true;
  }

  let initial = DEFAULT_TAB;
  try {
    const q = new URL(window.location.href).searchParams.get('tab');
    if (q && panels[q]) initial = q;
  } catch (_) {
    /* ignore */
  }
  if (window.APP_PRODUCT === 'gnss' && initial === 'availability') initial = DEFAULT_TAB;
  activate(initial, { force: true });

  const fdsnLink = document.querySelector('.product-link-fdsn');
  if (fdsnLink) {
    fdsnLink.addEventListener('click', (ev) => {
      const path = window.location.pathname || '/';
      if (path !== '/' && path !== '/index.html') return;
      ev.preventDefault();
      activate(DEFAULT_TAB);
    });
  }
  const gnssLink = document.querySelector('.product-link-gnss');
  if (gnssLink) {
    gnssLink.addEventListener('click', (ev) => {
      const path = window.location.pathname || '/';
      if (path !== '/gnss' && path !== '/gnss/') return;
      ev.preventDefault();
      activate(DEFAULT_TAB);
    });
  }

  window.AppTabs = { activate, getCurrent: () => currentTab };
})();
