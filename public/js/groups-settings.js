/**
 * 그룹 설정 탭: 그룹 추가/이름수정/삭제 + Station 검색으로 채널 멤버 관리
 */
(function () {
  const networkEl = document.getElementById('settingsNetwork');
  const stationEl = document.getElementById('settingsStation');
  const channelEl = document.getElementById('settingsChannel');
  const searchBtn = document.getElementById('settingsSearchBtn');
  const searchListEl = document.getElementById('settingsSearchList');
  const searchErrorEl = document.getElementById('settingsSearchError');
  const selectAllBtn = document.getElementById('settingsSelectAllBtn');
  const deselectAllBtn = document.getElementById('settingsDeselectAllBtn');
  const targetGroupEl = document.getElementById('settingsTargetGroup');
  const addSelectedBtn = document.getElementById('settingsAddSelectedBtn');
  const addGroupBtn = document.getElementById('settingsAddGroupBtn');
  const saveBtn = document.getElementById('settingsSaveBtn');
  const reloadBtn = document.getElementById('settingsReloadBtn');
  const editorListEl = document.getElementById('groupsEditorList');
  const errorEl = document.getElementById('settingsError');
  const statusEl = document.getElementById('settingsStatus');

  if (!searchBtn || !saveBtn || !editorListEl) return;

  /** @type {{ groups: Array<{id:string,name:string,members:Array}> }} */
  let draft = { groups: [] };
  let dirty = false;
  let inFlight = false;
  /** @type {string} */
  let activeGroupId = '';

  function showError(el, err) {
    if (!el) return;
    if (err == null || err === '') {
      el.textContent = '';
      el.classList.remove('visible');
      return;
    }
    const e = err instanceof AppError ? err : AppError.fromUnknown(err, '오류가 발생했습니다.');
    el.textContent = e.message || '';
    el.classList.toggle('visible', !!e.message);
  }

  function setStatus(msg) {
    if (statusEl) statusEl.textContent = msg || '';
  }

  function setDirty(on) {
    dirty = !!on;
    if (saveBtn) {
      saveBtn.classList.toggle('is-dirty', dirty);
      saveBtn.textContent = dirty ? '그룹 설정 저장 *' : '그룹 설정 저장';
    }
  }

  function memberKey(m) {
    return [m.network, m.station, AvailTime.locationLabel(m.location), m.channel].join('|');
  }

  function getGroup(id) {
    return (draft.groups || []).find((g) => g.id === id);
  }

  function newGroupId() {
    return `g_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
  }

  function ensureDraftShape(doc) {
    const groups = Array.isArray(doc && doc.groups) ? doc.groups : [];
    draft = {
      groups: groups.map((g) => ({
        id: String(g.id || newGroupId()),
        name: String(g.name || g.id || '새 그룹').trim() || '새 그룹',
        members: Array.isArray(g.members)
          ? g.members.map((m) => ({
              network: m.network,
              station: m.station,
              location: AvailTime.locationLabel(m.location),
              channel: m.channel,
            }))
          : [],
      })),
    };
  }

  function refreshTargetGroupSelect(preferredId) {
    if (!targetGroupEl) return;
    const prev = preferredId || targetGroupEl.value;
    targetGroupEl.innerHTML = '';
    if (!draft.groups.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '(그룹 없음 — 먼저 그룹을 추가하세요)';
      targetGroupEl.appendChild(opt);
      targetGroupEl.disabled = true;
      return;
    }
    targetGroupEl.disabled = false;
    draft.groups.forEach((g) => {
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = g.name;
      targetGroupEl.appendChild(opt);
    });
    if (prev && draft.groups.some((g) => g.id === prev)) {
      targetGroupEl.value = prev;
    } else {
      targetGroupEl.value = draft.groups[0].id;
    }
  }

  function resolveActiveGroupId(preferredId) {
    if (preferredId && draft.groups.some((g) => g.id === preferredId)) return preferredId;
    if (activeGroupId && draft.groups.some((g) => g.id === activeGroupId)) return activeGroupId;
    return draft.groups.length ? draft.groups[0].id : '';
  }

  function activateGroupTab(groupId) {
    activeGroupId = groupId || '';
    editorListEl.querySelectorAll('.group-tab').forEach((btn) => {
      const on = btn.getAttribute('data-group-tab') === activeGroupId;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    });
    editorListEl.querySelectorAll('.group-editor-card').forEach((panel) => {
      const on = panel.getAttribute('data-group-id') === activeGroupId;
      panel.classList.toggle('active', on);
      if (on) panel.removeAttribute('hidden');
      else panel.setAttribute('hidden', '');
    });
    if (activeGroupId && targetGroupEl && !targetGroupEl.disabled) {
      targetGroupEl.value = activeGroupId;
    }
    layoutVisibleMemberList();
  }

  function renderMembersInto(wrap, group) {
    const members = group.members || [];
    if (members.length === 0) {
      wrap.innerHTML = '<p class="no-data">등록된 채널이 없습니다. 위에서 검색해 추가하세요.</p>';
      return;
    }
    const rows = members
      .map((m, i) => {
        const label = AvailTime.nslcLabel(m.network, m.station, m.location, m.channel);
        const n = i + 1;
        return (
          `<div class="group-member-item" data-index="${i}" data-origin="${i}">` +
          `<span class="group-member-order" draggable="true" tabindex="0" title="끌어서 순서 변경" aria-label="${n}번. 끌거나 방향키로 순서를 바꿉니다.">${n}</span>` +
          `<span class="group-member-code">${DomEscape.escapeHtml(label)}</span>` +
          `<button type="button" data-action="remove-member" data-group="${DomEscape.escapeAttr(group.id)}" data-index="${i}" class="btn-danger remove-member-btn">삭제</button>` +
          '</div>'
        );
      })
      .join('');
    wrap.innerHTML =
      '<p class="group-member-caption">채널 (NET.STA.LOC.CHA)</p>' +
      '<p class="hint group-member-hint">번호는 왼쪽 열의 위에서 아래로 이어집니다. 번호를 끌거나 방향키로 바꿀 수 있습니다.</p>' +
      '<div class="group-member-list">' +
      rows +
      '</div>';
    const list = wrap.querySelector('.group-member-list');
    if (list) bindMemberReorder(list, group.id);
  }

  let dragItem = null;
  let dragSnapshot = null;
  let dragDropped = false;

  function renumberMembers(list) {
    list.querySelectorAll('.group-member-item').forEach((item, i) => {
      const badge = item.querySelector('.group-member-order');
      if (!badge) return;
      const n = i + 1;
      badge.textContent = String(n);
      badge.setAttribute('aria-label', `${n}번. 끌거나 방향키로 순서를 바꿉니다.`);
    });
  }

  function insertionReference(list, x, y) {
    const items = [...list.querySelectorAll('.group-member-item:not(.is-dragging)')];
    let best = null;
    let bestDist = Infinity;
    items.forEach((el) => {
      const rect = el.getBoundingClientRect();
      const dx = x - (rect.left + rect.width / 2);
      const dy = y - (rect.top + rect.height / 2);
      const dist = dx * dx + dy * dy;
      if (dist < bestDist) {
        bestDist = dist;
        best = { el, dy };
      }
    });
    if (!best) return null;
    if (best.dy < 0) return best.el;
    let next = best.el.nextElementSibling;
    if (next && next.classList.contains('is-dragging')) next = next.nextElementSibling;
    return next;
  }

  function commitMemberOrder(groupId, list) {
    const group = getGroup(groupId);
    if (!group) return;
    const items = [...list.querySelectorAll('.group-member-item')];
    const order = items.map((el) => Number(el.dataset.origin));
    if (order.length !== group.members.length) return;
    if (order.some((i) => !Number.isFinite(i) || i < 0 || i >= group.members.length)) return;
    if (order.every((origin, i) => origin === i)) return;
    group.members = order.map((i) => group.members[i]);
    items.forEach((el, i) => {
      el.dataset.origin = String(i);
      el.dataset.index = String(i);
      const btn = el.querySelector('[data-action="remove-member"]');
      if (btn) btn.setAttribute('data-index', String(i));
    });
    renumberMembers(list);
    setDirty(true);
    setStatus('채널 순서를 바꿨습니다. 저장을 눌러 반영하세요.');
  }

  function moveMemberBy(list, groupId, item, delta) {
    const items = [...list.querySelectorAll('.group-member-item')];
    const index = items.indexOf(item);
    const target = index + delta;
    if (index < 0 || target < 0 || target >= items.length) return;
    if (delta < 0) list.insertBefore(item, items[target]);
    else list.insertBefore(item, items[target].nextElementSibling);
    renumberMembers(list);
    commitMemberOrder(groupId, list);
    const moved = list.querySelectorAll('.group-member-item')[target];
    const handle = moved && moved.querySelector('.group-member-order');
    if (handle) handle.focus();
  }

  function bindMemberReorder(list, groupId) {
    list.addEventListener('dragstart', (ev) => {
      const handle = ev.target && ev.target.closest ? ev.target.closest('.group-member-order') : null;
      if (!handle || !list.contains(handle)) return;
      const item = handle.closest('.group-member-item');
      if (!item) return;
      dragItem = item;
      dragSnapshot = [...list.querySelectorAll('.group-member-item')];
      dragDropped = false;
      item.classList.add('is-dragging');
      ev.dataTransfer.effectAllowed = 'move';
      try {
        ev.dataTransfer.setData('text/plain', item.dataset.origin || '');
        ev.dataTransfer.setDragImage(item, 20, 16);
      } catch (_) {
        /* ignore */
      }
    });
    list.addEventListener('dragover', (ev) => {
      if (!dragItem || !list.contains(dragItem)) return;
      ev.preventDefault();
      if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'move';
      const over = ev.target && ev.target.closest ? ev.target.closest('.group-member-item') : null;
      if (over === dragItem) return;
      const next = insertionReference(list, ev.clientX, ev.clientY);
      if (next === dragItem) return;
      if (next) list.insertBefore(dragItem, next);
      else list.appendChild(dragItem);
      renumberMembers(list);
    });
    list.addEventListener('drop', (ev) => {
      if (!dragItem || !list.contains(dragItem)) return;
      ev.preventDefault();
      dragDropped = true;
    });
    list.addEventListener('dragend', () => {
      if (!dragItem || !list.contains(dragItem)) {
        dragItem = null;
        dragSnapshot = null;
        dragDropped = false;
        return;
      }
      dragItem.classList.remove('is-dragging');
      if (!dragDropped && dragSnapshot) {
        dragSnapshot.forEach((node) => list.appendChild(node));
        renumberMembers(list);
      } else {
        commitMemberOrder(groupId, list);
      }
      dragItem = null;
      dragSnapshot = null;
      dragDropped = false;
    });
    list.addEventListener('keydown', (ev) => {
      const handle = ev.target && ev.target.closest ? ev.target.closest('.group-member-order') : null;
      if (!handle || !list.contains(handle)) return;
      if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight' && ev.key !== 'ArrowUp' && ev.key !== 'ArrowDown') return;
      ev.preventDefault();
      const item = handle.closest('.group-member-item');
      if (!item) return;
      const rows = Number(list.dataset.rows) || 1;
      let delta = 1;
      if (ev.key === 'ArrowUp') delta = -1;
      else if (ev.key === 'ArrowDown') delta = 1;
      else if (ev.key === 'ArrowLeft') delta = -rows;
      else if (ev.key === 'ArrowRight') delta = rows;
      moveMemberBy(list, groupId, item, delta);
    });
  }

  function buildGroupCard(group, active) {
    const card = document.createElement('div');
    card.className = 'group-editor-card' + (active ? ' active' : '');
    card.dataset.groupId = group.id;
    card.setAttribute('role', 'tabpanel');
    if (!active) card.setAttribute('hidden', '');

    const header = document.createElement('div');
    header.className = 'group-editor-header';

    const nameInput = document.createElement('input');
    nameInput.type = 'text';
    nameInput.className = 'group-name-input';
    nameInput.value = group.name;
    nameInput.maxLength = 80;
    nameInput.setAttribute('aria-label', '그룹 이름');
    nameInput.dataset.groupId = group.id;
    nameInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        nameInput.blur();
      }
    });
    nameInput.addEventListener('change', () => {
      const g = getGroup(group.id);
      if (!g) return;
      const next = (nameInput.value || '').trim().slice(0, 80);
      if (!next) {
        nameInput.value = g.name;
        showError(errorEl, new AppError('그룹 이름은 비울 수 없습니다.', { status: 400, code: 'VALIDATION' }));
        return;
      }
      nameInput.value = next;
      g.name = next;
      setDirty(true);
      editorListEl.querySelectorAll('.group-tab').forEach((tabBtn) => {
        if (tabBtn.getAttribute('data-group-tab') !== g.id) return;
        const count = (g.members || []).length;
        tabBtn.innerHTML =
          `${DomEscape.escapeHtml(g.name)} <span class="group-tab-avg">${count}채널</span>`;
      });
      refreshTargetGroupSelect(g.id);
      setStatus('그룹 이름을 수정했습니다. 저장을 눌러 반영하세요.');
    });

    const count = document.createElement('span');
    count.className = 'member-count';
    count.textContent = `${(group.members || []).length}개 채널`;

    const actions = document.createElement('div');
    actions.className = 'group-card-actions';

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'danger-btn';
    delBtn.textContent = '그룹 삭제';
    delBtn.dataset.action = 'delete-group';
    delBtn.dataset.group = group.id;

    actions.appendChild(delBtn);
    header.appendChild(nameInput);
    header.appendChild(count);
    header.appendChild(actions);

    const wrap = document.createElement('div');
    wrap.className = 'group-member-table-wrap';
    renderMembersInto(wrap, group);

    card.appendChild(header);
    card.appendChild(wrap);
    return card;
  }

  const memberListObserver = new ResizeObserver((entries) => {
    entries.forEach((entry) => layoutMemberColumns(entry.target));
  });

  function layoutMemberColumns(list) {
    if (!list || !list.isConnected) return;
    const count = list.querySelectorAll('.group-member-item').length;
    if (!count) return;
    const width = list.clientWidth;
    if (width < 40) return;
    const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const minCol = 14.5 * root;
    const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    let cols = Math.floor((width + gap) / (minCol + gap));
    cols = Math.max(1, Math.min(count, cols));
    const rows = Math.ceil(count / cols);
    if (list.dataset.cols === String(cols) && list.dataset.rows === String(rows) && list.style.gridAutoFlow === 'column') return;
    list.dataset.cols = String(cols);
    list.dataset.rows = String(rows);
    list.style.gridAutoFlow = 'column';
    list.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    list.style.gridTemplateRows = `repeat(${rows}, auto)`;
  }

  function layoutVisibleMemberList() {
    editorListEl.querySelectorAll('.group-member-list').forEach((list) => {
      memberListObserver.observe(list);
      layoutMemberColumns(list);
    });
  }

  function renderAllGroups(preferredId) {
    editorListEl.querySelectorAll('.group-member-list').forEach((list) => memberListObserver.unobserve(list));
    editorListEl.innerHTML = '';
    if (!draft.groups.length) {
      activeGroupId = '';
      editorListEl.innerHTML =
        '<p class="no-data">등록된 그룹이 없습니다. 「그룹 추가」로 새 그룹을 만드세요.</p>';
      refreshTargetGroupSelect();
      return;
    }

    activeGroupId = resolveActiveGroupId(preferredId);

    const shell = document.createElement('div');
    shell.className = 'settings-groups-tabs';

    const tabList = document.createElement('div');
    tabList.className = 'group-tabs';
    tabList.setAttribute('role', 'tablist');
    tabList.setAttribute('aria-label', '그룹 목록');

    draft.groups.forEach((group) => {
      const active = group.id === activeGroupId;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'group-tab' + (active ? ' active' : '');
      btn.setAttribute('role', 'tab');
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
      btn.dataset.groupTab = group.id;
      btn.innerHTML =
        `${DomEscape.escapeHtml(group.name)} <span class="group-tab-avg">${(group.members || []).length}채널</span>`;
      tabList.appendChild(btn);
    });

    const panels = document.createElement('div');
    panels.className = 'settings-group-panels';
    draft.groups.forEach((group) => {
      panels.appendChild(buildGroupCard(group, group.id === activeGroupId));
    });

    shell.appendChild(tabList);
    shell.appendChild(panels);
    editorListEl.appendChild(shell);

    refreshTargetGroupSelect(activeGroupId);
    layoutVisibleMemberList();
  }

  const MAX_GROUPS = 50;

  function addGroup() {
    if (draft.groups.length >= MAX_GROUPS) {
      showError(errorEl, new AppError(`그룹은 최대 ${MAX_GROUPS}개까지 만들 수 있습니다.`, { status: 400, code: 'VALIDATION' }));
      return;
    }
    const name = window.prompt('새 그룹 이름을 입력하세요.', `새 그룹 ${(draft.groups.length || 0) + 1}`);
    if (name == null) return;
    const trimmed = String(name).trim().slice(0, 80);
    if (!trimmed) {
      showError(errorEl, new AppError('그룹 이름을 입력하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const id = newGroupId();
    draft.groups.push({ id, name: trimmed, members: [] });
    setDirty(true);
    showError(errorEl, null);
    renderAllGroups(id);
    setStatus(`「${trimmed}」 그룹을 추가했습니다. 저장을 눌러 반영하세요.`);
  }

  function deleteGroup(groupId) {
    const g = getGroup(groupId);
    if (!g) return;
    if (!window.confirm(`「${g.name}」 그룹을 삭제할까요? (채널 목록도 함께 삭제됩니다)`)) return;
    const idx = draft.groups.findIndex((x) => x.id === groupId);
    draft.groups = draft.groups.filter((x) => x.id !== groupId);
    const nextId =
      draft.groups[Math.min(Math.max(idx, 0), draft.groups.length - 1)]?.id || draft.groups[0]?.id || '';
    setDirty(true);
    renderAllGroups(nextId);
    setStatus(`「${g.name}」 그룹을 삭제했습니다. 저장을 눌러 반영하세요.`);
  }

  async function reloadFromServer() {
    showError(errorEl, null);
    setStatus('불러오는 중…');
    try {
      const doc = await GroupsAPI.load();
      ensureDraftShape(doc);
      setDirty(false);
      renderAllGroups();
      setStatus('서버에서 그룹 설정을 불러왔습니다.');
    } catch (e) {
      showError(errorEl, e);
      setStatus('');
    }
  }

  async function searchChannels() {
    if (inFlight) return;
    const network = (networkEl.value || '').trim();
    if (!network) {
      showError(searchErrorEl, new AppError('네트워크 코드를 입력하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showError(searchErrorEl, null);
    inFlight = true;
    searchBtn.disabled = true;
    searchListEl.innerHTML = '<p class="hint">검색 중…</p>';
    try {
      const params = { network };
      const station = (stationEl.value || '').trim();
      const channel = (channelEl.value || '').trim();
      if (station) params.station = station;
      if (channel) params.channel = channel;
      const xml = await FDSNWS.station(params);
      const channels = FDSNWS.parseStationXML(xml);
      const seen = new Set();
      const unique = [];
      for (const c of channels) {
        const key = memberKey(c);
        if (seen.has(key)) continue;
        seen.add(key);
        unique.push({
          network: c.network,
          station: c.station,
          location: AvailTime.locationLabel(c.location),
          channel: c.channel,
        });
      }
      if (unique.length === 0) {
        searchListEl.innerHTML = '<p class="no-data">검색된 채널이 없습니다.</p>';
        return;
      }
      searchListEl.innerHTML = '';
      unique.forEach((d, i) => {
        const id = 'settings-ch-' + i;
        const label = AvailTime.nslcLabel(d.network, d.station, d.location, d.channel);
        const div = document.createElement('div');
        div.className = 'channel-item';
        div.innerHTML =
          `<input type="checkbox" id="${id}" data-network="${DomEscape.escapeAttr(d.network)}" data-station="${DomEscape.escapeAttr(d.station)}" data-location="${DomEscape.escapeAttr(d.location)}" data-channel="${DomEscape.escapeAttr(d.channel)}" />` +
          `<label for="${id}">${DomEscape.escapeHtml(label)}</label>`;
        searchListEl.appendChild(div);
      });
    } catch (e) {
      searchListEl.innerHTML = '';
      showError(searchErrorEl, e);
    } finally {
      inFlight = false;
      searchBtn.disabled = false;
    }
  }

  function setAllSearchChecked(checked) {
    if (!searchListEl) return;
    searchListEl.querySelectorAll('input[type="checkbox"]').forEach((cb) => {
      cb.checked = !!checked;
    });
  }

  function addSelected() {
    const groupId = targetGroupEl.value;
    const group = getGroup(groupId);
    if (!group) {
      showError(errorEl, new AppError('추가할 그룹이 없습니다. 먼저 그룹을 추가하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    const checks = searchListEl.querySelectorAll('input[type="checkbox"]:checked');
    if (checks.length === 0) {
      showError(errorEl, new AppError('추가할 채널을 선택하세요.', { status: 400, code: 'VALIDATION' }));
      return;
    }
    showError(errorEl, null);
    const seen = new Set(group.members.map(memberKey));
    let added = 0;
    checks.forEach((cb) => {
      const m = {
        network: cb.dataset.network || '',
        station: cb.dataset.station || '',
        location: AvailTime.locationLabel(cb.dataset.location),
        channel: cb.dataset.channel || '',
      };
      const k = memberKey(m);
      if (seen.has(k)) return;
      seen.add(k);
      group.members.push(m);
      added += 1;
    });
    setDirty(true);
    renderAllGroups(groupId);
    setStatus(added > 0 ? `${added}개 채널을 추가했습니다. 저장을 눌러 반영하세요.` : '이미 등록된 채널만 선택되었습니다.');
  }

  function removeMember(groupId, index) {
    const group = getGroup(groupId);
    if (!group) return;
    group.members.splice(index, 1);
    setDirty(true);
    renderAllGroups(groupId);
    setStatus('채널을 삭제했습니다. 저장을 눌러 반영하세요.');
  }

  async function save() {
    if (inFlight) return;
    if (!draft.groups.length) {
      if (!window.confirm('그룹이 하나도 없습니다. 빈 목록으로 저장할까요?')) return;
    }
    for (const g of draft.groups) {
      if (!(g.name || '').trim()) {
        showError(errorEl, new AppError('이름이 비어 있는 그룹이 있습니다.', { status: 400, code: 'VALIDATION' }));
        return;
      }
    }
    showError(errorEl, null);
    inFlight = true;
    saveBtn.disabled = true;
    setStatus('저장 중…');
    try {
      const saved = await GroupsAPI.save(draft);
      ensureDraftShape(saved);
      setDirty(false);
      renderAllGroups();
      setStatus('그룹 설정을 저장했습니다.');
      window.dispatchEvent(new CustomEvent('app:groups-saved', { detail: saved }));
      window.alert('저장되었습니다.');
    } catch (e) {
      showError(errorEl, e);
      setStatus('');
    } finally {
      inFlight = false;
      saveBtn.disabled = false;
    }
  }

  function isDirty() {
    return !!dirty;
  }

  function confirmDiscardIfDirty(message) {
    if (!dirty) return true;
    return window.confirm(
      message || '저장하지 않은 그룹 설정 변경이 있습니다. 이동하면 변경 내용이 사라집니다. 계속할까요?'
    );
  }

  editorListEl.addEventListener('click', (ev) => {
    const tabBtn = ev.target && ev.target.closest ? ev.target.closest('button.group-tab') : null;
    if (tabBtn) {
      const gid = tabBtn.getAttribute('data-group-tab');
      if (gid) activateGroupTab(gid);
      return;
    }
    const btn = ev.target && ev.target.closest ? ev.target.closest('button[data-action]') : null;
    if (!btn) return;
    const action = btn.getAttribute('data-action');
    const groupId = btn.getAttribute('data-group');
    if (action === 'delete-group' && groupId) {
      deleteGroup(groupId);
      return;
    }
    if (action === 'remove-member' && groupId) {
      const index = Number(btn.getAttribute('data-index'));
      if (!Number.isFinite(index)) return;
      removeMember(groupId, index);
    }
  });

  searchBtn.addEventListener('click', searchChannels);
  if (selectAllBtn) selectAllBtn.addEventListener('click', () => setAllSearchChecked(true));
  if (deselectAllBtn) deselectAllBtn.addEventListener('click', () => setAllSearchChecked(false));
  addSelectedBtn.addEventListener('click', addSelected);
  if (addGroupBtn) addGroupBtn.addEventListener('click', addGroup);
  saveBtn.addEventListener('click', save);
  reloadBtn.addEventListener('click', () => {
    if (dirty && !window.confirm('저장하지 않은 변경이 있습니다. 다시 불러올까요?')) return;
    reloadFromServer();
  });

  window.addEventListener('app:tabchange', (ev) => {
    if (ev.detail && ev.detail.tab === 'settings' && draft.groups.length === 0 && !dirty) {
      reloadFromServer();
    }
  });

  window.addEventListener('beforeunload', (ev) => {
    if (!dirty) return;
    ev.preventDefault();
    ev.returnValue = '';
  });

  window.GroupsSettings = {
    isDirty,
    confirmDiscardIfDirty,
  };

  reloadFromServer();
})();
