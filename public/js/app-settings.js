/**
 * 헤더 톱니에서 여는 기본 설정 모달.
 * 지진 화면과 GNSS 화면이 같은 스크립트를 사용합니다.
 */
(function () {
  const TABS = [
    { id: 'fdsn', label: '지진/공중음파' },
    { id: 'gnss', label: 'GNSS' },
    { id: 'ui', label: '화면 기본값' },
  ];

  let current = null;
  let tab = 'fdsn';
  let dialog = null;

  function field(label, id, value, hint, type) {
    return (
      '<label class="app-settings-field" for="' + id + '">' +
      '<span>' + label + '</span>' +
      '<input id="' + id + '" type="' + (type || 'text') + '" value="' + escapeAttr(value) + '">' +
      (hint ? '<small>' + hint + '</small>' : '') +
      '</label>'
    );
  }

  function escapeAttr(value) {
    return String(value == null ? '' : value)
      .replace(/&/g, '&amp;')
      .replace(/"/g, '&quot;')
      .replace(/</g, '&lt;');
  }

  function ensureDialog() {
    if (dialog) return dialog;
    const style = document.createElement('style');
    style.textContent = [
      '.app-settings-backdrop{position:fixed;inset:0;z-index:80;background:rgba(15,23,42,.45);display:flex;align-items:flex-start;justify-content:center;padding:8vh 16px 24px;}',
      '.app-settings-backdrop[hidden]{display:none;}',
      '.app-settings-dialog{width:min(720px,100%);background:#fff;color:#1e293b;border:1px solid #e2e8f0;border-radius:12px;padding:20px;}',
      '.app-settings-head{display:flex;justify-content:space-between;align-items:center;gap:12px;}',
      '.app-settings-head h2{margin:0;font-size:1.15rem;}',
      '.app-settings-tabs{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0;}',
      '.app-settings-tabs button,.app-settings-actions button{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:6px 12px;cursor:pointer;}',
      '.app-settings-tabs button[aria-selected="true"],.app-settings-actions .is-primary{background:#2563eb;color:#fff;border-color:#2563eb;}',
      '.app-settings-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px;}',
      '.app-settings-field{display:flex;flex-direction:column;gap:4px;margin-bottom:12px;font-size:.9rem;}',
      '.app-settings-field input,.app-settings-field select{border:1px solid #cbd5e1;border-radius:8px;padding:8px;}',
      '.app-settings-field small,.app-settings-note{color:#64748b;font-size:.8rem;}',
      '.app-settings-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:8px;}',
      '.app-settings-status{min-height:1.2em;margin:8px 0 0;font-size:.85rem;}',
      '@media(max-width:640px){.app-settings-grid{grid-template-columns:1fr;}}',
    ].join('');
    document.head.appendChild(style);
    dialog = document.createElement('div');
    dialog.className = 'app-settings-backdrop';
    dialog.hidden = true;
    dialog.innerHTML =
      '<div class="app-settings-dialog" role="dialog" aria-modal="true" aria-labelledby="appSettingsTitle">' +
      '<div class="app-settings-head"><h2 id="appSettingsTitle">기본 설정</h2>' +
      '<button type="button" data-close aria-label="닫기">×</button></div>' +
      '<div class="app-settings-tabs" role="tablist"></div>' +
      '<form class="app-settings-form"></form>' +
      '<p class="app-settings-status" role="status"></p>' +
      '<div class="app-settings-actions"><button type="button" data-close>취소</button>' +
      '<button type="button" class="is-primary" data-save>저장</button></div></div>';
    document.body.appendChild(dialog);
    dialog.addEventListener('click', (event) => {
      if (event.target === dialog || event.target.closest('[data-close]')) closeModal();
    });
    dialog.querySelector('[data-save]').addEventListener('click', save);
    dialog.querySelector('.app-settings-tabs').addEventListener('click', (event) => {
      const button = event.target.closest('button[data-tab]');
      if (!button) return;
      readForm();
      tab = button.getAttribute('data-tab');
      render();
    });
    return dialog;
  }

  function render() {
    const root = ensureDialog();
    const tabs = root.querySelector('.app-settings-tabs');
    tabs.innerHTML = TABS.map((item) => (
      '<button type="button" data-tab="' + item.id + '" aria-selected="' + (item.id === tab) + '">' + item.label + '</button>'
    )).join('');
    const fdsn = current.fdsn;
    const gnss = current.gnss;
    const ui = current.ui;
    const form = root.querySelector('form');
    if (tab === 'fdsn') {
      form.innerHTML =
        field('FDSNWS 서버 URL', 'fdsnTarget', fdsn.target) +
        '<div class="app-settings-grid">' +
        field('Availability 경로', 'fdsnAvail', fdsn.availabilityPath) +
        field('Station 경로', 'fdsnStation', fdsn.stationPath) +
        '</div>' +
        field('Availability merge', 'fdsnMerge', fdsn.availabilityMerge, '빈 값이면 merge 파라미터를 보내지 않습니다.') +
        '<label class="app-settings-field"><span>Station nodata</span><select id="fdsnNodata">' +
        '<option value="204"' + (Number(fdsn.stationNodata) === 204 ? ' selected' : '') + '>204 (내용 없음)</option>' +
        '<option value="404"' + (Number(fdsn.stationNodata) === 404 ? ' selected' : '') + '>404 (찾을 수 없음)</option>' +
        '</select></label>' +
        field('프록시 타임아웃 (ms)', 'fdsnTimeout', fdsn.proxyTimeoutMs, '', 'number');
    } else if (tab === 'gnss') {
      form.innerHTML =
        field('InfluxDB URL', 'gnssUrl', gnss.influxUrl, '', 'url') +
        '<div class="app-settings-grid">' +
        field('데이터베이스', 'gnssDb', gnss.database) +
        field('Measurement', 'gnssMeasurement', gnss.measurement) +
        '</div>' +
        '<div class="app-settings-grid">' +
        field('사용자 (선택)', 'gnssUser', gnss.user) +
        field('비밀번호 (변경 시에만)', 'gnssPassword', '', gnss.passwordSet ? '저장됨. 비워 두면 유지됩니다.' : '', 'password') +
        '</div>' +
        '<div class="app-settings-grid">' +
        field('가용성 임계값', 'gnssThreshold', gnss.threshold, '', 'number') +
        field('슬롯 간격 (초)', 'gnssSlot', gnss.slotSeconds, '', 'number') +
        '</div>';
    } else {
      form.innerHTML =
        '<div class="app-settings-grid">' +
        field('기본 조회 기간 (일)', 'uiDays', ui.defaultRangeDays, '', 'number') +
        field('채널 페이지 크기', 'uiPage', ui.pageSize, '', 'number') +
        '</div>';
    }
  }

  function valueOf(id) {
    const el = dialog.querySelector('#' + id);
    return el ? el.value : '';
  }

  function readForm() {
    if (!dialog || !current) return;
    if (tab === 'fdsn') {
      current.fdsn.target = valueOf('fdsnTarget').trim();
      current.fdsn.availabilityPath = valueOf('fdsnAvail').trim();
      current.fdsn.stationPath = valueOf('fdsnStation').trim();
      current.fdsn.availabilityMerge = valueOf('fdsnMerge');
      current.fdsn.stationNodata = Number(valueOf('fdsnNodata'));
      current.fdsn.proxyTimeoutMs = Number(valueOf('fdsnTimeout'));
    } else if (tab === 'gnss') {
      current.gnss.influxUrl = valueOf('gnssUrl').trim();
      current.gnss.database = valueOf('gnssDb').trim();
      current.gnss.measurement = valueOf('gnssMeasurement').trim();
      current.gnss.user = valueOf('gnssUser');
      current.gnss.threshold = Number(valueOf('gnssThreshold'));
      current.gnss.slotSeconds = Number(valueOf('gnssSlot'));
      const password = valueOf('gnssPassword');
      if (password) current.gnss.password = password;
      else delete current.gnss.password;
    } else {
      current.ui.defaultRangeDays = Number(valueOf('uiDays'));
      current.ui.pageSize = Number(valueOf('uiPage'));
    }
  }

  function setStatus(message) {
    const status = dialog && dialog.querySelector('.app-settings-status');
    if (status) status.textContent = message || '';
  }

  async function openModal() {
    ensureDialog();
    setStatus('불러오는 중…');
    dialog.hidden = false;
    try {
      const response = await fetch('/api/app-settings', { headers: { Accept: 'application/json' } });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || '설정을 불러오지 못했습니다.');
      current = body;
      tab = 'fdsn';
      render();
      setStatus('');
    } catch (error) {
      setStatus(error.message || '설정을 불러오지 못했습니다.');
    }
  }

  function closeModal() {
    if (dialog) dialog.hidden = true;
  }

  async function save() {
    readForm();
    setStatus('저장하는 중…');
    const payload = {
      fdsn: current.fdsn,
      gnss: {
        influxUrl: current.gnss.influxUrl,
        database: current.gnss.database,
        measurement: current.gnss.measurement,
        user: current.gnss.user,
        threshold: current.gnss.threshold,
        slotSeconds: current.gnss.slotSeconds,
      },
      ui: current.ui,
    };
    if (current.gnss.password) payload.gnss.password = current.gnss.password;
    try {
      const response = await fetch('/api/app-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.message || '저장하지 못했습니다.');
      current = body;
      delete current.gnss.password;
      render();
      setStatus('저장했습니다. 지진 화면의 주소와 기본값은 새로고침 후 적용됩니다.');
    } catch (error) {
      setStatus(error.message || '저장하지 못했습니다.');
    }
  }

  function bind(root) {
    root.querySelectorAll('[data-app-settings]').forEach((button) => {
      if (button.dataset.settingsBound) return;
      button.dataset.settingsBound = '1';
      button.addEventListener('click', openModal);
    });
  }

  bind(document);
  const observer = new MutationObserver(() => bind(document));
  observer.observe(document.documentElement, { childList: true, subtree: true });
})();
