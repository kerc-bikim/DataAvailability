---
name: FDSNWS Data Availability 웹
overview: SeisComP FDSNWS(172.31.100.205:8080)의 availability API를 사용해 네트워크/스테이션/채널을 다중 선택하고, 날짜 단위 시간 구간에 대한 Data Availability를 JSON으로 조회한 뒤 웹 차트와 요약 통계로 표시하는 단일 페이지 웹 애플리케이션을 구현합니다.
todos: []
isProject: false
---

# FDSNWS Data Availability 웹 표출 계획

## 1. API 및 데이터 소스 정리

- **Base URL**: `http://172.31.100.205:8080`
- **Station API 경로**: `fdsnws/station/1`
- **Availability API 경로**: `fdsnws/availability/1` (구현 반영됨)
  - **Extent** (채널 목록·구간): `GET .../extent?network=...&station=...&channel=...&start=...&end=...&format=json`
  - **Query** (연속 구간): `GET .../query?network=...&station=...&channel=...&location=...&start=...&end=...&format=json`
- **응답**: FDSNWS 표준 JSON
  - **extent**: `datasources[]` — `network`, `station`, `location`, `channel`, `earliest`, `latest`, `timespanCount` 등
  - **query**: `datasources[]` — `timespans` 배열 `[[start, end], ...]` (ISO8601 문자열)

시간은 **날짜 단위**만 사용: `start=YYYY-MM-DD`, `end=YYYY-MM-DD` (필요 시 `T00:00:00`/`T23:59:59` 등으로 보정).

---

## 2. 아키텍처 제안

```mermaid
flowchart LR
  subgraph frontend [웹 클라이언트]
    UI[시간/관측소 선택 UI]
    Chart[가용성 차트]
    Summary[기간별 요약]
  end
  subgraph backend [선택: 백엔드 프록시]
    Proxy[API 프록시]
  end
  FDSNWS[(FDSNWS 172.31.100.205:8080)]
  UI --> Proxy
  Proxy --> FDSNWS
  UI --> Chart
  UI --> Summary
```



- **우선**: 순수 프론트엔드(HTML + JS)에서 FDSNWS를 직접 호출. 서버가 CORS를 허용하면 추가 서버 없이 동작.
- **CORS 불가 시**: Node 서버(`server/`)에서 `/api/*`로 FDSNWS를 프록시하고, 프론트는 `?useProxy=1`로 같은 오리진에만 요청.

---

## 3. 기능 요구사항 매핑


| 요구사항         | 구현 방향                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------- |
| 시간 선택 (시작/끝) | 날짜 입력 2개 (date input 또는 date picker). 전송 시 `start`, `end`를 `YYYY-MM-DD`로 API에 전달.                           |
| 데이터 소스       | `http://172.31.100.205:8080` + availability 경로, `format=json`.                                              |
| 관측소 선택       | 네트워크(필수)·관측소명·채널명 입력 필드로 **Station API** 필터(`level=channel`, `starttime`/`endtime`). 채널 목록 불러오기 후 체크박스로 다중 선택. (관측소명·채널명은 선택, 비우면 전체; 채널 와일드카드 예: `BH?` 지원.) |
| 차트 표출        | ApexCharts rangeBar: 가용 구간 녹색 막대, **Gap(비가용) 구간 빨간색 막대**로 구분. 채널별 행, 범례 및 툴팁 표시.                            |
| 기간별 최종 가용성   | 선택 기간 내 “실제 가용 시간 / 전체 기간” 비율(또는 시간)을 채널별/전체 요약으로 표시 (표 또는 카드).                                             |


---

## 4. 화면/플로우

1. **상단**: 시작일/종료일 입력 (날짜 단위).
2. **관측소 선택**:
  - 네트워크(필수)·관측소명·채널명 입력 후 "채널 목록 불러오기" → **Station API** `.../fdsnws/station/1/query?format=xml&level=channel&network=...&station=...&channel=...&starttime=...&endtime=...` 로 FDSNStationXML 수신 후 채널 목록 표시.
  - 로드된 채널 목록을 체크박스로 다중 선택 (전체 선택/해제 버튼 제공).
3. **가용성 조회**: 선택한 NSLC + 시작/끝 날짜로 `/query` 호출 (선택 채널별 순차 호출 후 결과 병합).
4. **차트 영역**:
  - 가용 구간: 녹색 막대. **Gap(비가용) 구간: 빨간색 막대** (선택 기간 내 timespans 밖 구간을 계산해 별도 시리즈로 표시).
  - X축: 시간, Y축: 채널(NSLC) 라벨. 범례 및 툴팁으로 구간 타입·시작/종료 시간 표시.
5. **요약 영역**: 선택 기간 내 채널별 가용률(%) 또는 가용 시간(시간/일) 표 (또는 카드). “최종 데이터 가용성”은 이 요약 테이블로 제공.

---

## 5. 기술 스택 (구현 반영)

- **프런트엔드**: 단일 HTML + Vanilla JS.
  - **차트**: **ApexCharts** rangeBar. **CDN이 아닌 자체 호스팅**(`public/vendor/apexcharts.min.js`) 방식으로 서빙해 CSP `script-src`를 `'self' + nonce`로 좁혔음. 현재 픽스 버전은 `^6.8.0`.
  - **부트스트랩 설정**: 인라인 `<script data-app-config>`에 요청별 nonce 부여, 서버가 `.env` 값으로 `window.__APP_CONFIG__` 치환.
- **백엔드**: Node ≥18 `server/http-server.js`가 `/api/*` → `FDSNWS_TARGET` 프록시와 `public/` 정적 서빙을 담당 (`npm start`).
  - 설정: `dotenv` `^17.4.2` (v17 stderr 로그를 `{ quiet: true }`로 억제)
  - 로깅: `winston` `^3.19.0` (5MB × 5 롤링, uncaughtException/unhandledRejection 별도 파일)
- **벤더 파이프라인**: `scripts/copy-vendor.js`가 `npm install`의 `postinstall` 훅으로 `node_modules/apexcharts/dist/apexcharts.min.js`를 `public/vendor/`에 복사. 저장소에는 `public/vendor/`를 커밋하지 않음(`.gitignore`).

---

## 6. 디렉터리/파일 구조 (구현 반영)

```
Data_Availability/
├── public/                        # 정적 문서 루트
│   ├── index.html                 # SPA 진입점 (__APP_CONFIG__ 기본값, 서버가 .env로 치환)
│   ├── css/style.css              # 다이나믹 UI 스타일
│   ├── vendor/                    # 자체 호스팅 프런트엔드 라이브러리 (git ignore, postinstall 재생성)
│   │   └── apexcharts.min.js      # node_modules/apexcharts/dist 에서 복사
│   └── js/
│       ├── core/errors.js         # AppError { status, message, code }
│       ├── core/escape.js         # XSS 완화 이스케이프 (>, <, &, ", ' 이스케이프)
│       ├── api.js                 # FDSNWS Station(level=channel) + availability query, useProxy=1 시 /api
│       ├── state.js               # 기간, extent 결과, query 결과, 페이징, inFlight 플래그
│       ├── chart.js               # ApexCharts rangeBar, 가용/갭 시리즈, computeGaps()
│       ├── summary.js             # 가용률(%) + 가용 시간(h) 테이블, NSLC별 병합
│       └── app.js                 # UI 바인딩, Station 목록 로드, query, 차트·요약 갱신, 재진입 방어
├── server/
│   ├── index.js                   # 진입점 (uncaughtException/unhandledRejection 포함)
│   ├── config.js                  # dotenv({quiet:true}) + FDSNWS_TARGET 등
│   ├── logger.js                  # winston 로그 (5MB × 5 롤링, exception/rejection 별도 파일)
│   ├── http-server.js             # 정적 서빙 + /api/* 프록시 + CSP(nonce) + CORS 프리플라이트
│   └── http-errors.js             # JSON 에러 { status, message, code }
├── scripts/
│   └── copy-vendor.js             # node_modules → public/vendor 복사 (postinstall / npm run copy:vendor)
├── package.json                   # apexcharts ^6.8.0, dotenv ^17.4.2, winston ^3.19.0
├── package-lock.json              # 픽스된 버전 및 서플라이체인 검증용
├── .env / .env.example            # PORT, FDSNWS_TARGET, LOG_LEVEL, SECURITY_HEADERS_ENABLED 등
├── logs/                          # error.log, combined.log, exceptions.log, rejections.log
└── README.md
```

- **설정**: `.env`의 `FDSNWS_TARGET`, 경로 등이 서버 응답 HTML에 주입되는 `window.__APP_CONFIG__`와 동기화됨.
- **자체 호스팅 원칙**: 프런트엔드 라이브러리는 `npm` 의존성 → `postinstall` 복사 → `public/vendor/`에서 서빙. CSP는 `script-src 'self' 'nonce-…'`만 허용해 외부 CDN 도메인을 남기지 않음.

---

## 7. API 호출 상세

- **Extent** (채널 목록·범위):  
`GET {base}/fdsnws/station/1/network={net}&station={sta}&channel={cha}&level=channel&start=...&end=...`  
→ output 형식은 FDSNStationXML 형식
→ station, channel은 선택(필터). 응답으로 스테이션/채널 목록 및 earliest/latest 확인.
- **Query** (구간별 가용성):  
`GET {base}/fdsnws/availability/1/query?network=...&station=...&channel=...&location=...&start=...&end=...&format=json`  
→ `datasources[].timespans`를 차트와 요약 계산에 사용.
- 다중 스테이션/채널: 선택된 각 NSLC별로 요청 후 결과 병합 (구현: 순차 호출).

---

## 8. 차트 데이터 가공

- **query** 응답의 `timespans`를 “시작–끝” 구간 리스트로 해석.
- 선택한 전체 기간(시작일 00:00 ~ 종료일 23:59:59)을 기준으로:
  - **차트**: 가용 구간은 녹색 시리즈, **Gap(비가용)** 은 선택 기간 내 timespans에 포함되지 않는 구간을 `computeGaps()`로 계산해 빨간색 시리즈로 표시. 각 (채널, 구간)을 rangeBar 막대로 표시.
  - **요약**: `sum(구간 길이) / (종료 − 시작)` 로 가용률 계산 후 퍼센트 및 가용 시간(h)으로 표시.

---

## 9. 확인 필요 사항 (반영 완료)

- **Availability 경로**: `fdsnws/availability/1` 로 확정·구현됨.
- **CORS**: 직접 호출 불가 시 `npm start` 후 `http://localhost:3000/?useProxy=1` 로 접속.

---

## 10. 구현 순서 (완료)

1. 설정 및 API 래퍼 (api.js) — 완료.
2. 시간 선택 UI + 관측소 선택 UI (네트워크·관측소명·채널명 입력, extent 로드, 체크박스) — 완료.
3. Query 연동 및 state — 완료.
4. 차트 연동 (가용 녹색 / Gap 빨간색) — 완료.
5. 요약 표시 — 완료.
6. 스타일 및 CORS 프록시 (`server/`, `public/`, `/api/*`) — 완료.
7. **다이나믹 UI 반영** — 완료: CSS 트랜지션·호버·포커스, 로딩 스피너, 등장 애니메이션, 채널 목록 스태거, 결과 영역 페이드인(visible), 에러 shake, 테이블/버튼 호버 등.

이 순서대로 진행한 결과, 날짜 단위 시간 선택 → FDSNWS JSON → 네트워크/관측소/채널 필터·다중 선택 → 차트(가용/갭 색 구분) + 기간별 최종 가용성 + 다이나믹 UI가 모두 반영되어 있습니다. “최종 데이터 가용성”

---

## 11. 다이나믹 UI 요약 (구현 반영)

- **배경·카드**: 그라데이션 배경, 카드 등장 시 translateY·fade, 호버 시 그림자 강화.
- **헤더**: 그라데이션 텍스트, 하단 보더 그라데이션, 등장 애니메이션.
- **입력·버튼**: 포커스 시 테두리·그림자·translateY, 버튼 호버 시 올라감·그림자, primary 버튼 그라데이션.
- **채널 목록**: 스크롤바 스타일, 항목 호버 시 배경·translateX, 선택 시 굵은 글자·primary 색, 로드 시 channelItemIn 스태거 애니메이션.
- **로딩**: 회전 스피너 + 텍스트, fadeIn 표시.
- **에러**: 표시 시 shake 애니메이션, 왼쪽 빨간 세로 띠.
- **결과 영역**: 초기 숨김 후 조회 완료 시 `.visible`로 페이드인·slide up, 차트·테이블 호버 스타일. “날짜 단위 시간 선택 → FDSNWS JSON → 다중 관측소 선택 → 차트 + 기간별 최종 가용성”


## 12. 버그수정

1. **증상**: Availability API로 다중 채널을 조회할 때, 일부 채널에 데이터가 없거나(빈 `datasources`) 요청이 실패하면 전체 차트가 그려지지 않거나 해당 채널이 빠지는 문제.
2. **원인**: 채널별 `query` 중 하나라도 예외가 나면 상위 `try` 전체가 실패함. 또한 빈 배열이면 `results`에 행이 추가되지 않아 차트 Y축에 채널이 없음.
3. **조치 (반영됨)**: `public/js/app.js`에서 채널마다 `query`를 `try/catch`로 격리하고, 빈 `datasources` 또는 오류 시 `timespans: []`인 플레이스홀더 datasource를 넣음. 차트의 `computeGaps`가 운영 구간 전체를 Gap(빨간색)으로 채워 동일하게 표시됨.

---

## 13. 프런트엔드 자산 자체 호스팅 (반영 완료)

### 배경
초기에는 ApexCharts를 `https://cdn.jsdelivr.net/npm/apexcharts` CDN으로 로드했는데, 이는
(a) 외부 도메인이 CSP `script-src`에 포함되어 공격 표면이 넓어지고,
(b) CDN 장애·서플라이체인 오염(태그 이동, 계정 탈취 등)에 노출되며,
(c) 오프라인/폐쇄망에서 앱이 뜨지 않는 문제를 유발했다.

### 방침
- **의존성은 npm으로 픽스**: `apexcharts@^6.8.0`을 `package.json`에 등록하고 `package-lock.json`으로 정확한 버전을 잠근다.
- **배포 자산은 `public/vendor/`로 복사**: `scripts/copy-vendor.js`가 `node_modules/apexcharts/dist/apexcharts.min.js`를 `public/vendor/apexcharts.min.js`로 복사한다.
- **자동화**: `npm install` 완료 시 `postinstall` 훅이 위 스크립트를 실행한다. 수동은 `npm run copy:vendor`.
- **저장소 위생**: `public/vendor/`는 `.gitignore`에 추가해 이중 저장을 막고, 항상 npm 의존성으로부터 재생성한다.
- **서버 라우팅**: `http-server.js`가 `/vendor/` 프리픽스를 허용하고 (`serveStatic`, `createServer`), 그 외 경로는 여전히 403으로 차단한다.
- **CSP 강화**: `script-src`에서 `https://cdn.jsdelivr.net`을 제거해 `'self' 'nonce-…'`만 남긴다. 새 라이브러리를 추가해도 자체 호스팅이면 CSP를 완화할 필요가 없다.

### 사용 방법
```bash
npm install                # postinstall 로 public/vendor 자동 생성
npm run copy:vendor        # 필요 시 수동 재복사
```
`index.html`은 `<script src="vendor/apexcharts.min.js"></script>`로 로드한다.

### 검증
- `GET /` 응답 CSP: `script-src 'self' 'nonce-…'` (jsdelivr 없음)
- `HEAD /vendor/apexcharts.min.js` → `200 application/javascript; charset=utf-8` (862,713 bytes)

### 후속 라이브러리 추가 절차
1. `npm install <pkg> --save`
2. `scripts/copy-vendor.js`의 `ASSETS`에 소스/대상 경로 한 줄 추가
3. `index.html`에서 `vendor/<file>` 참조
4. CSP는 별도 수정 없음 (`'self'`로 충분)

---

## 14. 의존성 정책 & 최신화 이력

- **런타임 라이브러리**
  - `apexcharts` `^6.8.0` — 차트 (자체 호스팅)
  - `dotenv` `^17.4.2` — `.env` 로더
  - `winston` `^3.19.0` — 서버 로깅
- **최신화 트리거**: `npm outdated` → `npm install <pkg>@latest --save`
- **v16 → v17 dotenv 브레이킹**: 17.0.0부터 `quiet` 기본값이 `true`에서 `false`로 바뀌어 stderr에 "injected env from .env" 안내 로그가 나온다. 이 저장소는 서버 로그가 winston 채널로만 흐르도록 `server/config.js`에서 `require('dotenv').config({ path, quiet: true })`로 명시한다.
- **Node 요구 버전**: `engines.node` `>=18` (WHATWG `URL`, `crypto.randomBytes`, `fetch` 기반 개발 도구용).