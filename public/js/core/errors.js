/**
 * 클라이언트 표준 에러: { status, message, code }
 */
(function (global) {
  class AppError extends Error {
    constructor(message, options = {}) {
      super(message);
      this.name = 'AppError';
      this.status = options.status != null ? Number(options.status) : 500;
      this.code = options.code != null ? String(options.code) : 'APP_ERROR';
    }

    toJSON() {
      return {
        status: this.status,
        message: this.message,
        code: this.code,
      };
    }

    static fromUnknown(err, fallbackMessage) {
      if (err instanceof AppError) return err;
      if (typeof err === 'string' && err) {
        return new AppError(err, { status: 500, code: 'UNKNOWN' });
      }
      const msg =
        err && typeof err.message === 'string' && err.message
          ? err.message
          : fallbackMessage || '알 수 없는 오류가 발생했습니다.';
      const status = err && Number.isFinite(err.status) ? Number(err.status) : 500;
      const code = err && typeof err.code === 'string' && err.code ? err.code : 'UNKNOWN';
      return new AppError(msg, { status, code });
    }

    /**
     * 서버/프록시 JSON 에러 본문 { status, message, code } 파싱 시도
     */
    static fromJsonBody(text, httpStatus) {
      if (!text || typeof text !== 'string') {
        return new AppError(`요청 실패 (${httpStatus})`, {
          status: httpStatus,
          code: 'HTTP_ERROR',
        });
      }
      try {
        const o = JSON.parse(text);
        if (o && typeof o.message === 'string') {
          return new AppError(o.message, {
            status: Number(o.status) || httpStatus,
            code: typeof o.code === 'string' ? o.code : 'HTTP_ERROR',
          });
        }
      } catch {
        /* ignore */
      }
      return new AppError(text.length > 200 ? text.slice(0, 200) + '…' : text, {
        status: httpStatus,
        code: 'HTTP_ERROR',
      });
    }
  }

  global.AppError = AppError;
})(typeof window !== 'undefined' ? window : globalThis);
