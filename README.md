# FDSNWS Data Availability

SeisComP FDSNWS availability API로 네트워크·스테이션·채널을 선택하고, 기간별 데이터 가용성을 차트와 요약 테이블로 보여 주는 웹 앱입니다.

## 요구 사항

- Node.js **18 이상** (WHATWG `URL`, 최신 `http` 모듈 사용)
- npm 9 이상 권장
- Docker로 실행할 때는 Docker Engine과 Docker Compose v2

## 런타임 스택

| 계층      | 라이브러리                                                | 버전         |
| ------- | ---------------------------------------------------- | ---------- |
| 프런트엔드 차트 | [ApexCharts](https://apexcharts.com/) (자체 호스팅)      | `^6.8.0`  |
| 서버 설정    | [dotenv](https://github.com/motdotla/dotenv)         | `^17.4.2` |
| 서버 로깅    | [winston](https://github.com/winstonjs/winston)      | `^3.19.0` |

의존성 버전은 `package-lock.json`에 픽스되며, 프런트엔드 라이브러리는 CDN이 아닌 `public/vendor/`에서 서빙됩니다.

## 폴더 구조


| 경로                | 설명                                                                       |
| ----------------- | ------------------------------------------------------------------------ |
| `public/`         | 정적 자산 (HTML, `css/`, `js/`, `vendor/`). Node 서버의 문서 루트                   |
| `public/js/core/` | 공통 모듈 (`errors.js` 표준 에러, `escape.js` XSS 완화)                            |
| `public/vendor/`  | 자체 호스팅 프런트엔드 라이브러리 (예: `apexcharts.min.js`). `npm install` 시 자동 복사      |
| `server/`         | HTTP 서버·프록시 (`index.js` 진입점, `config.js`, `logger.js`, `http-server.js`) |
| `scripts/`        | 운영 스크립트 (`copy-vendor.js` — node_modules → public/vendor 복사)             |
| `data/`           | 공유 설정 (`station-groups.json` — 사용자 정의 채널 그룹)                            |
| `logs/`           | 실행 시 생성되는 로그 파일 (`error.log`, `combined.log`)                            |
| `Dockerfile`      | 프로덕션 이미지 (`node:22-alpine`, 비루트 `sc` 사용자, 작업 디렉터리 `/home/sc/DA`) |
| `docker-compose.yml` | 포트 `3000` 게시, `.env` 선택 로드, 로그 볼륨                                   |


## SeisComP 연동 참고

- Availability 데이터는 **scardac**가 아카이브를 스캔해 DB `DataAvailability`에 채운 뒤, **fdsnws**가 서비스를 제공합니다. scardac가 주기적으로 돌지 않으면 `/query`가 비거나 오래됩니다.
- SeisComP 7.4.0 기준 URL은 `http://<host>:8080/fdsnws/availability/1/...` 입니다. 공식 문서 일부에 나오는 `fdsnws/ext/availability`는 구표기이며, 이 저장소 기본값(`FDSNWS_AVAILABILITY_PATH`)은 라이브 7.x와 맞춥니다.
- JSON/`text`/`geocsv` 응답의 timespan은 요청 `start`/`end`로 **잘리지 않습니다**(SeisComP 문서 Feature Notes). 이 앱은 차트·가용률 계산 시 조회 기간으로 clip 합니다.
- 매칭 결과가 없으면 FDSN/SeisComP는 **HTTP 204**를 반환합니다. 앱은 이를 “데이터 없음(전 구간 Gap)”으로 처리합니다.

## 빠른 시작

### Docker

1. (선택) 환경 복사: `.env.example`을 `.env`로 복사 후 `FDSNWS_TARGET` 등 수정. 파일이 없으면 이미지 기본값으로 기동합니다.
2. 빌드·실행: `docker compose up --build -d`
3. 브라우저: `http://localhost:3000/?useProxy=1`
4. 중지: `docker compose down`

컨테이너는 `PORT=3000`, `HOST=0.0.0.0`으로 수신하고 로그는 이름 있는 볼륨 `app-logs`(`/home/sc/DA/logs`)에 남습니다. `FDSNWS_TARGET`은 **컨테이너에서 도달 가능한 주소**여야 합니다. 호스트의 LAN 주소(예: `172.31.100.205`)는 보통 그대로 쓰고, 호스트에서만 떠 있는 서비스는 `http://host.docker.internal:포트`를 사용합니다.

이미지 빌드는 `npm ci`로 의존성을 설치한 뒤 `postinstall`이 ApexCharts를 `public/vendor/`로 복사합니다. 런타임 사용자는 `sc`이며 작업 디렉터리는 `/home/sc/DA`입니다.

### 로컬 Node

1. 의존성 설치: `npm install`  
   설치 후 `postinstall` 훅이 `node_modules/apexcharts/dist/apexcharts.min.js`를 `public/vendor/`로 복사합니다. 수동 복사가 필요하면 `npm run copy:vendor`.
2. 환경 복사: `.env.example`을 `.env`로 복사 후 값 수정
3. 서버 실행: `npm start`
4. 브라우저: `http://localhost:3000/?useProxy=1` (CORS 우회 시)

직접 FDSN에 붙을 수 있으면 `public/index.html`을 연 뒤 프록시 없이 사용할 수 있습니다. 이 경우 `window.__APP_CONFIG__`의 `fdsnwsDirectBase`가 사용됩니다.

## 환경 변수 (.env)

`.env.example` 참고. 주요 항목:

- `PORT`, `HOST` — 바인드 주소
- `FDSNWS_TARGET` — 프록시 업스트림 베이스 URL
- `FDSNWS_AVAILABILITY_PATH`, `FDSNWS_STATION_PATH` — 서비스 경로
- `AVAILABILITY_MERGE` — availability query `merge` 값 (예: `quality,samplerate,overlap`, 빈 값이면 미전송)
- `STATION_NODATA` — Station API `nodata` (`204` 또는 `404`)
- `DEFAULT_RANGE_DAYS` — UI 기본 조회 일수
- `PAGE_SIZE` — 채널 페이지당 개수
- `PROXY_TIMEOUT_MS` — 업스트림 프록시 타임아웃
- `STATION_GROUPS_PATH` — 채널 그룹 정의 JSON 경로 (기본 `data/station-groups.json`, 그룹 설정 탭에서 추가·수정·삭제)
- `LOG_LEVEL`, `LOG_DIR` — 로깅
- `CORS_ORIGIN` — 운영에서는 구체 출처 권장 (`*`는 개발용)
- `SECURITY_HEADERS_ENABLED` — CSP 등 보안 헤더

서버가 `index.html`을 제공할 때 `window.__APP_CONFIG__`를 `.env` 값으로 덮어씁니다.

## 탭 기능

- **가용성 조회** — 기존 SCNL·기간 차트/요약
- **분기 수신율** — 연·분기 선택 후 그룹별 월/분기 수신율·그룹 평균
- **그룹 설정** — 그룹 추가·이름 수정·삭제, Station API로 채널을 검색해 그룹에 등록 (`GET`/`PUT /api/station-groups`)

## 에러 응답 형식

서버 JSON 에러(프록시 실패·정적 404 등):

```json
{ "status": 502, "message": "업스트림 서버에 연결할 수 없습니다.", "code": "PROXY_UPSTREAM_ERROR" }
```

클라이언트는 `AppError`(`status`, `message`, `code`)로 동일한 개념을 사용합니다.

## 보안 참고

- 이 앱은 **SQL DB를 사용하지 않아** SQL Injection 해당 사항이 없습니다.
- 프록시 경로는 `//`, `..`, 백슬래시 등을 거부해 **SSRF/경로 혼동**을 완화합니다.
- 업스트림으로 **Cookie·Authorization** 헤더를 전달하지 않고, 응답의 hop-by-hop 헤더와 `content-length`도 제거합니다.
- HTML 출력은 `DomEscape`·`textContent` 기반 이스케이프로 **XSS**를 줄입니다.
- **CSP**는 `script-src 'self' 'nonce-…'`, `connect-src 'self' <FDSNWS origin>`, `frame-ancestors 'none'`, `object-src 'none'` 등을 적용합니다. ApexCharts는 CDN이 아닌 `public/vendor/`에서 서빙되므로 외부 도메인이 스크립트 출처에 남지 않습니다. 서버는 매 요청마다 nonce를 생성해 `window.__APP_CONFIG__` 부트스트랩 스크립트에만 부여합니다.
- 프록시는 `GET`/`HEAD`만 허용하며 `OPTIONS` 프리플라이트에 응답합니다.
- winston 파일 로그는 5MB × 5개로 롤링되며, `uncaughtException` / `unhandledRejection`도 별도 파일에 기록합니다.
- `dotenv` 로더는 `{ quiet: true }`로 호출되어 v17에서 새로 추가된 stderr 안내 로그(“injected env from .env”)를 억제합니다. 로깅은 winston 채널로만 흐릅니다.

## 벤더 자산 관리

- `apexcharts` 등 프런트엔드 라이브러리는 `npm` 의존성으로만 관리하며, 배포 자산은 `scripts/copy-vendor.js`가 `node_modules/*/dist/*` → `public/vendor/*`로 복사합니다.
- 트리거:
  - `npm install` 완료 시 `postinstall` 훅이 자동 실행
  - 수동 실행은 `npm run copy:vendor`
- 저장소에는 `public/vendor/`를 커밋하지 않고(`.gitignore`) 매 설치에서 재생성해 “의존성 버전 = 배포 자산 버전” 원칙을 유지합니다.
- 새 라이브러리를 자체 호스팅으로 추가하려면 `scripts/copy-vendor.js`의 `ASSETS` 배열에 한 줄 추가하고 `index.html`에서 `vendor/<file>`을 참조하면 됩니다. CSP는 이미 `'self'`만 허용하므로 추가 완화가 필요 없습니다.

## 의존성 최신화

`npm outdated`로 상태를 확인한 뒤 `npm install <pkg>@latest --save`로 caret 범위를 올립니다. dotenv v17은 기본 로그가 활성화되도록 바뀌었기 때문에 이 저장소는 `server/config.js`에서 `require('dotenv').config({ quiet: true })`를 명시합니다.