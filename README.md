# FDSNWS Data Availability

SeisComP FDSNWS availability API로 네트워크·스테이션·채널을 선택하고, 기간별 데이터 가용성을 차트와 요약 테이블로 보여 주는 웹 앱입니다.

## 폴더 구조


| 경로                | 설명                                                                       |
| ----------------- | ------------------------------------------------------------------------ |
| `public/`         | 정적 자산 (HTML, `css/`, `js/`). Node 서버의 문서 루트                              |
| `public/js/core/` | 공통 모듈 (`errors.js` 표준 에러, `escape.js` XSS 완화)                            |
| `server/`         | HTTP 서버·프록시 (`index.js` 진입점, `config.js`, `logger.js`, `http-server.js`) |
| `logs/`           | 실행 시 생성되는 로그 파일 (`error.log`, `combined.log`)                            |


## 빠른 시작

1. 의존성 설치: `npm install`
2. 환경 복사: `.env.example`을 `.env`로 복사 후 값 수정
3. 서버 실행: `npm start`
4. 브라우저: `http://localhost:3000/?useProxy=1` (CORS 우회 시)

직접 FDSN에 붙을 수 있으면 `public/index.html`을 연 뒤 프록시 없이 사용할 수 있습니다. 이 경우 `window.__APP_CONFIG__`의 `fdsnwsDirectBase`가 사용됩니다.

## 환경 변수 (.env)

`.env.example` 참고. 주요 항목:

- `PORT`, `HOST` — 바인드 주소
- `FDSNWS_TARGET` — 프록시 업스트림 베이스 URL
- `FDSNWS_AVAILABILITY_PATH`, `FDSNWS_STATION_PATH` — 서비스 경로
- `LOG_LEVEL`, `LOG_DIR` — 로깅
- `CORS_ORIGIN` — 운영에서는 구체 출처 권장 (`*`는 개발용)
- `SECURITY_HEADERS_ENABLED` — CSP 등 보안 헤더

서버가 `index.html`을 제공할 때 `window.__APP_CONFIG__`를 `.env` 값으로 덮어씁니다.

## 에러 응답 형식

서버 JSON 에러(프록시 실패·정적 404 등):

```json
{ "status": 502, "message": "업스트림 서버에 연결할 수 없습니다.", "code": "PROXY_UPSTREAM_ERROR" }
```

클라이언트는 `AppError`(`status`, `message`, `code`)로 동일한 개념을 사용합니다.

## 보안 참고

- 이 앱은 **SQL DB를 사용하지 않아** SQL Injection 해당 사항이 없습니다.
- 프록시 경로는 `//`, `..`, 백슬래시 등을 거부해 **SSRF/경로 혼동**을 완화합니다.
- 업스트림으로 **Cookie·Authorization** 헤더를 전달하지 않습니다.
- HTML 출력은 `DomEscape`·`textContent` 기반 이스케이프로 **XSS**를 줄입니다.
- 운영 시 `Content-Security-Policy` 등 헤더가 적용됩니다(CDN ApexCharts 허용 포함).