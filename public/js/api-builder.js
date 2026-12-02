/**
 * API 작성 탭. 고른 값으로 /api/rates 계열 주소를 만들고 결과를 미리 본다.
 */
(function () {
  const kindEl = document.getElementById('apiKind');
  const productEl = document.getElementById('apiProduct');
  const formatEl = document.getElementById('apiFormat');
  const modeEl = document.getElementById('apiMode');
  const yearEl = document.getElementById('apiYear');
  const periodEl = document.getElementById('apiPeriod');
  const groupsEl = document.getElementById('apiGroups');
  const urlEl = document.getElementById('apiUrl');
  if (!kindEl || !productEl || !formatEl || !urlEl) return;

  const fields = {
    product: document.getElementById('apiProductField'),
    window: document.getElementById('apiWindowFields'),
    mode: document.getElementById('apiModeField'),
    year: document.getElementById('apiYearField'),
    period: document.getElementById('apiPeriodField'),
    start: document.getElementById('apiStartField'),
    end: document.getElementById('apiEndField'),
    target: document.getElementById('apiTargetFields'),
    groups: document.getElementById('apiGroupsField'),
    timeline: document.getElementById('apiTimelineFields'),
    month: document.getElementById('apiMonthField'),
    chart: document.getElementById('apiChartFields'),
    channel: document.getElementById('apiChannelFields'),
  };
  const helpEl = document.getElementById('apiKindHelp');
  const kindPills = Array.from(document.querySelectorAll('.api-kind-pill'));
  const kindHelp = {
    rates: '연도와 기간, 그룹으로 수신율 표를 만듭니다. 그룹은 최대 8개입니다.',
    chart: '그룹 하나의 관측소 막대 차트입니다.',
    timeline: '그룹 하나, 또는 관측소 하나의 가용 구간입니다.',
    channels: '지진/공중음파 채널의 최종 수신율입니다.',
    gaps: '그룹 하나의 데이터 공백 목록입니다.',
    groups: '선택한 데이터종류에 등록된 그룹 목록입니다.',
  };
  const formatLabel = { json: 'JSON', csv: 'CSV', text: '텍스트', xls: '엑셀', png: 'PNG', svg: 'SVG' };
  const hintEl = document.getElementById('apiGroupsHint');
  const errorEl = document.getElementById('apiError');
  const statusEl = document.getElementById('apiStatus');
  const textEl = document.getElementById('apiPreviewText');
  const imageEl = document.getElementById('apiPreviewImage');
  let imageUrl = '';

  const formats = {
    rates: ['json', 'csv', 'text', 'xls'],
    chart: ['png', 'svg'],
    timeline: ['json', 'text', 'png'],
    channels: ['json', 'csv', 'text'],
    gaps: ['json', 'csv', 'text'],
    groups: ['json', 'csv', 'text'],
  };

  function fillYears() {
    if (!yearEl) return;
    const now = new Date();
    const year = now.getUTCFullYear();
    yearEl.innerHTML = '';
    for (let offset = 0; offset < 8; offset += 1) {
      const value = year - offset;
      const option = document.createElement('option');
      option.value = String(value);
      option.textContent = String(value);
      yearEl.appendChild(option);
    }
    yearEl.value = String(year);
    if (periodEl) periodEl.value = String(Math.floor(now.getUTCMonth() / 3) + 1);
  }

  function selectedGroups() {
    if (!groupsEl) return [];
    return Array.from(groupsEl.selectedOptions).map((option) => option.value).filter(Boolean);
  }

  function show(el, on) {
    if (!el) return;
    if (on) el.removeAttribute('hidden');
    else el.setAttribute('hidden', '');
  }

  function groupHint() {
    if (!groupsEl || !groupsEl.options.length) return '등록된 그룹이 없습니다.';
    if (kindEl.value === 'rates') return '여러 그룹을 고를 수 있습니다. 최대 8개입니다.';
    return '그룹 하나만 고릅니다.';
  }

  function syncFields() {
    const kind = kindEl.value;
    const product = productEl.value;
    const ranged = product === 'gnss' && modeEl && modeEl.value === 'range';
    const needsWindow = kind === 'rates' || kind === 'chart' || kind === 'timeline' || kind === 'gaps';
    const needsGroup = kind === 'rates' || kind === 'chart' || kind === 'timeline' || kind === 'gaps';
    const singleGroup = kind === 'chart' || kind === 'timeline' || kind === 'gaps';
    if (kind === 'channels' && productEl.value !== 'fdsn') productEl.value = 'fdsn';
    productEl.disabled = kind === 'channels';
    show(fields.product, kind !== 'channels');
    show(fields.window, needsWindow);
    show(fields.mode, needsWindow && product === 'gnss');
    show(fields.year, needsWindow && !ranged);
    show(fields.period, needsWindow && !ranged);
    show(fields.start, needsWindow && ranged);
    show(fields.end, needsWindow && ranged);
    show(fields.target, needsGroup);
    show(fields.groups, needsGroup);
    show(fields.timeline, kind === 'timeline');
    show(fields.month, kind === 'timeline' && document.getElementById('apiScope') && document.getElementById('apiScope').value === 'month');
    show(fields.chart, kind === 'chart');
    show(fields.channel, kind === 'channels');
    if (groupsEl) {
      groupsEl.multiple = !singleGroup;
      groupsEl.size = singleGroup ? 1 : 5;
    }
    const allowed = formats[kind] || ['json'];
    const current = formatEl.value;
    formatEl.innerHTML = '';
    allowed.forEach((format) => {
      const option = document.createElement('option');
      option.value = format;
      option.textContent = formatLabel[format] || format;
      formatEl.appendChild(option);
    });
    formatEl.value = allowed.includes(current) ? current : allowed[0];
    if (hintEl && groupsEl && groupsEl.options.length) hintEl.textContent = groupHint();
    if (helpEl) helpEl.textContent = kindHelp[kind] || '';
    kindPills.forEach((pill) => {
      pill.setAttribute('aria-pressed', pill.dataset.kind === kind ? 'true' : 'false');
    });
  }

  function buildUrl() {
    const kind = kindEl.value;
    const product = productEl.value;
    const path =
      kind === 'chart'
        ? '/api/rates/chart'
        : kind === 'timeline'
          ? '/api/rates/timeline'
          : kind === 'channels'
            ? '/api/rates/channels'
            : kind === 'gaps'
              ? '/api/gaps'
              : kind === 'groups'
                ? '/api/groups'
                : '/api/rates';
    const url = new URL(path, window.location.origin);
    const langEl = document.getElementById('apiLang');
    url.searchParams.set('product', kind === 'channels' ? 'fdsn' : product);
    url.searchParams.set('format', formatEl.value || 'json');
    url.searchParams.set('lang', langEl && langEl.value === 'ko' ? 'ko' : 'en');
    const needsWindow = kind === 'rates' || kind === 'chart' || kind === 'timeline' || kind === 'gaps';
    const ranged = product === 'gnss' && modeEl && modeEl.value === 'range';
    if (needsWindow && ranged) {
      const start = document.getElementById('apiStart');
      const end = document.getElementById('apiEnd');
      if (start && start.value.trim()) url.searchParams.set('start', start.value.trim());
      if (end && end.value.trim()) url.searchParams.set('end', end.value.trim());
    } else if (needsWindow) {
      if (yearEl && yearEl.value) url.searchParams.set('year', yearEl.value);
      if (periodEl && periodEl.value) url.searchParams.set('period', periodEl.value);
    }
    if (kind !== 'groups' && kind !== 'channels') {
      const ids = selectedGroups();
      const chosen = groupsEl && !groupsEl.multiple && ids.length > 1 ? [ids[0]] : ids;
      if (chosen.length) url.searchParams.set('group', chosen.join(','));
    }
    if (kind === 'timeline') {
      const station = document.getElementById('apiTimelineStation');
      const scope = document.getElementById('apiScope');
      const month = document.getElementById('apiMonth');
      if (station && station.value.trim()) url.searchParams.set('station', station.value.trim());
      url.searchParams.set('scope', scope ? scope.value : 'period');
      if (scope && scope.value === 'month' && month && month.value) url.searchParams.set('month', month.value);
    }
    if (kind === 'chart') {
      const legend = document.getElementById('apiLegend');
      const ymin = document.getElementById('apiYmin');
      const ymax = document.getElementById('apiYmax');
      const labels = document.getElementById('apiLabels');
      if (legend && legend.value.trim()) url.searchParams.set('legend', legend.value.trim());
      if (ymin && ymin.value !== '') url.searchParams.set('ymin', ymin.value);
      if (ymax && ymax.value !== '') url.searchParams.set('ymax', ymax.value);
      if (labels) url.searchParams.set('labels', labels.value);
    }
    if (kind === 'channels') {
      const values = {
        start: 'apiChannelStart',
        end: 'apiChannelEnd',
        network: 'apiNetwork',
        station: 'apiChannelStation',
        channel: 'apiChannel',
        location: 'apiLocation',
      };
      Object.keys(values).forEach((key) => {
        const input = document.getElementById(values[key]);
        if (input && input.value.trim()) url.searchParams.set(key, input.value.trim());
      });
    }
    urlEl.value = url.toString();
    return url.toString();
  }

  async function loadGroups() {
    if (!groupsEl) return;
    const previous = new Set(selectedGroups());
    const product = kindEl.value === 'channels' ? 'fdsn' : productEl.value;
    if (hintEl) hintEl.textContent = '그룹 목록을 불러오는 중…';
    try {
      const response = await fetch(`/api/groups?product=${encodeURIComponent(product)}`);
      const body = await response.json();
      groupsEl.innerHTML = '';
      const groups = body && Array.isArray(body.groups) ? body.groups : [];
      groups.forEach((group) => {
        const option = document.createElement('option');
        option.value = group.id;
        option.textContent = group.name || group.id;
        option.selected = previous.has(group.id);
        groupsEl.appendChild(option);
      });
      if (!previous.size && groupsEl.options.length) groupsEl.options[0].selected = true;
      if (hintEl) hintEl.textContent = groupHint();
    } catch (error) {
      if (hintEl) hintEl.textContent = '그룹 목록을 불러오지 못했습니다.';
    }
    buildUrl();
  }

  function setError(message) {
    if (!errorEl) return;
    errorEl.textContent = message || '';
    errorEl.classList.toggle('visible', !!message);
  }

  function clearPreview() {
    if (textEl) {
      textEl.textContent = '';
      textEl.setAttribute('hidden', '');
    }
    if (imageEl) {
      imageEl.removeAttribute('src');
      imageEl.setAttribute('hidden', '');
    }
    if (imageUrl) {
      URL.revokeObjectURL(imageUrl);
      imageUrl = '';
    }
  }

  async function copyUrl() {
    const text = buildUrl();
    try {
      await navigator.clipboard.writeText(text);
      if (statusEl) statusEl.textContent = '주소를 복사했습니다.';
    } catch (error) {
      urlEl.focus();
      urlEl.select();
      if (statusEl) statusEl.textContent = '주소를 선택했습니다. 복사하세요.';
    }
  }

  async function runPreview() {
    const address = buildUrl();
    clearPreview();
    setError('');
    if (statusEl) statusEl.textContent = '조회 중…';
    try {
      const response = await fetch(address);
      const type = response.headers.get('content-type') || '';
      if (!response.ok) {
        setError(await response.text());
        if (statusEl) statusEl.textContent = '';
        return;
      }
      const format = formatEl.value;
      if (format === 'xls' || type.includes('excel') || type.includes('spreadsheetml')) {
        const blob = await response.blob();
        const header = response.headers.get('content-disposition') || '';
        const encoded = /filename\*=UTF-8''([^;]+)/.exec(header);
        const anchor = document.createElement('a');
        anchor.href = URL.createObjectURL(blob);
        anchor.download = encoded ? decodeURIComponent(encoded[1]) : 'rates.xls';
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        setTimeout(() => URL.revokeObjectURL(anchor.href), 1000);
        if (statusEl) statusEl.textContent = '엑셀 파일을 내려받았습니다.';
        return;
      }
      if (type.startsWith('image/') || format === 'png' || format === 'svg') {
        const blob = await response.blob();
        imageUrl = URL.createObjectURL(blob);
        if (imageEl) {
          imageEl.src = imageUrl;
          imageEl.removeAttribute('hidden');
        }
        if (statusEl) statusEl.textContent = '이미지를 표시했습니다.';
        return;
      }
      if (textEl) {
        if (type.includes('json')) {
          textEl.textContent = JSON.stringify(await response.json(), null, 2);
        } else {
          textEl.textContent = await response.text();
        }
        textEl.removeAttribute('hidden');
      }
      if (statusEl) statusEl.textContent = '결과를 표시했습니다.';
    } catch (error) {
      setError(error && error.message ? error.message : '요청에 실패했습니다.');
      if (statusEl) statusEl.textContent = '';
    }
  }

  productEl.value = window.APP_PRODUCT === 'gnss' ? 'gnss' : 'fdsn';
  fillYears();
  syncFields();
  buildUrl();
  kindPills.forEach((pill) => {
    pill.addEventListener('click', () => {
      if (kindEl.value === pill.dataset.kind) return;
      kindEl.value = pill.dataset.kind;
      kindEl.dispatchEvent(new Event('change', { bubbles: true }));
    });
  });
  kindEl.addEventListener('change', () => {
    syncFields();
    if (kindEl.value === 'channels') loadGroups();
    else buildUrl();
  });
  productEl.addEventListener('change', () => {
    syncFields();
    loadGroups();
  });
  document.getElementById('panel-api').addEventListener('input', () => buildUrl());
  document.getElementById('panel-api').addEventListener('change', (event) => {
    if (event.target === kindEl || event.target === productEl) return;
    syncFields();
    buildUrl();
  });
  const copyBtn = document.getElementById('apiCopyBtn');
  const runBtn = document.getElementById('apiRunBtn');
  if (copyBtn) copyBtn.addEventListener('click', () => copyUrl());
  if (runBtn) runBtn.addEventListener('click', () => runPreview());
  window.addEventListener('app:tabchange', (event) => {
    if (event.detail && event.detail.tab === 'api') loadGroups();
  });
  if (window.AppTabs && window.AppTabs.getCurrent() === 'api') loadGroups();
})();
