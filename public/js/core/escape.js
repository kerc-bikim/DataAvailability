/**
 * XSS 완화: HTML/속성 이스케이프 (사용자·외부 데이터를 DOM에 넣을 때)
 */
(function (global) {
  const DomEscape = {
    escapeHtml(s) {
      const div = document.createElement('div');
      div.textContent = s == null ? '' : String(s);
      return div.innerHTML;
    },
    escapeAttr(s) {
      return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
    },
  };
  global.DomEscape = DomEscape;
})(typeof window !== 'undefined' ? window : globalThis);
