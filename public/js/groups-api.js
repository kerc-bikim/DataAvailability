/**
 * 그룹 설정 클라이언트. GNSS 화면은 /api/gnss/station-groups 를 씁니다.
 */
window.APP_PRODUCT =
  window.location.pathname === '/gnss' || window.location.pathname.indexOf('/gnss/') === 0 ? 'gnss' : 'fdsn';

function groupsEndpoint() {
  return window.APP_PRODUCT === 'gnss' ? '/api/gnss/station-groups' : '/api/station-groups';
}

const GroupsAPI = {
  async load() {
    let res;
    try {
      res = await fetch(groupsEndpoint());
    } catch (e) {
      throw new AppError(`그룹 설정: 네트워크 오류 (${e && e.message ? e.message : '연결 실패'})`, {
        status: 0,
        code: 'NETWORK_ERROR',
      });
    }
    const text = await res.text();
    if (!res.ok) {
      const parsed = AppError.fromJsonBody(text, res.status);
      throw new AppError(parsed.message || '그룹 설정을 불러오지 못했습니다.', {
        status: res.status,
        code: parsed.code || 'GROUPS_HTTP_ERROR',
      });
    }
    let data;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      throw new AppError('그룹 설정 JSON이 올바르지 않습니다.', { status: res.status, code: 'INVALID_JSON' });
    }
    if (!data || !Array.isArray(data.groups)) {
      throw new AppError('groups 배열이 없습니다.', { status: res.status, code: 'INVALID_PAYLOAD' });
    }
    return data;
  },

  async save(doc) {
    let res;
    try {
      res = await fetch(groupsEndpoint(), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify(doc),
      });
    } catch (e) {
      throw new AppError(`그룹 저장: 네트워크 오류 (${e && e.message ? e.message : '연결 실패'})`, {
        status: 0,
        code: 'NETWORK_ERROR',
      });
    }
    const text = await res.text();
    if (!res.ok) {
      const parsed = AppError.fromJsonBody(text, res.status);
      throw new AppError(parsed.message || '그룹 설정을 저장하지 못했습니다.', {
        status: res.status,
        code: parsed.code || 'GROUPS_SAVE_ERROR',
      });
    }
    try {
      return text ? JSON.parse(text) : doc;
    } catch {
      return doc;
    }
  },
};
