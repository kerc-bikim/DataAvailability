# 시스템 구성도

관측 가용성 앱의 구성 요소와 데이터 흐름을 정리합니다.  
구동 절차와 화면 사용은 [USER_MANUAL.md](./USER_MANUAL.md)가 기준입니다.

---

## 1. 전체 구성

하나의 Node 프로세스가 정적 화면, FDSN 프록시, GNSS 조회, 설정 DB를 담당합니다. 브라우저는 FDSNWS와 InfluxDB에 직접 붙지 않습니다.

```mermaid
flowchart TB
  subgraph client [브라우저]
    UI["public/index.html<br/>지진/공중음파 · GNSS · API 작성"]
    Charts["ApexCharts<br/>타임라인 · 막대 차트"]
    UI --> Charts
  end

  subgraph appServer [Node.js]
    Static["정적 파일 public/"]
    Proxy["FDSN 프록시 /api/fdsnws"]
    Rates["수신율 · 공백 API"]
    Gnss["GNSS 조회 /api/gnss"]
    Settings["기본 설정 · 그룹"]
  end

  subgraph storage [로컬]
    Db["data/app.db"]
    Logs["logs/"]
  end

  subgraph seiscomp [SeisComP]
    FDSN["fdsnws<br/>station/1 · availability/1"]
    SCARDAC["scardac"]
    AvailDb["DataAvailability"]
    SCARDAC --> AvailDb
    AvailDb --> FDSN
  end

  Influx["InfluxDB 1.x<br/>Data_availability"]

  UI -->|"/ ?useProxy=1"| Static
  UI -->|"/gnss/"| Static
  UI --> Proxy
  UI --> Rates
  UI --> Gnss
  UI --> Settings
  Proxy --> FDSN
  Gnss --> Influx
  Rates --> FDSN
  Rates --> Gnss
  Settings --> Db
  appServer --> Logs
```

`/`는 지진/공중음파, `/gnss/`는 같은 HTML을 GNSS로 엽니다. 구분 값은 서버가 넣는 `window.APP_PRODUCT`입니다.

---

## 2. 논리 계층

| 계층 | 역할 | 주요 경로 |
|------|------|-----------|
| 화면 | 탭, 표, 모달, 차트 | `public/index.html`, `public/css/style.css`, `public/js/` |
| 앱 서버 | 정적 서빙, FDSN 프록시, GNSS 조회, 수신율·공백, 설정 | `server/` |
| 저장 | 설정과 두 종류 그룹 | `data/app.db` |
| 외부 | Station / Availability | SeisComP `fdsnws` |
| 외부 | 시간별 저장 수신율 | InfluxDB 1.x |

FDSN·Influx·화면 기본값은 DB가 비어 있을 때 `.env`에서 한 번 복사됩니다. 그 주소 기본값은 자리 표시입니다. 지진/공중음파는 `http://fdsn.example:8080`, GNSS는 `http://influx.example:8086`입니다. 이후에는 헤더 톱니의 기본 설정이 우선합니다. `PORT`, 로그, CORS, TLS는 계속 `.env`를 읽습니다.

---

## 3. 서버 모듈

`server/` 한 디렉터리에 둡니다. 제품별 하위 폴더는 없습니다.

| 파일 | 역할 |
|------|------|
| `index.js` | 프로세스 시작 |
| `http-server.js` | 정적 파일, `/gnss/`, `/api/*` 분기, CSP |
| `config.js` | 포트, 로그, CORS, TLS. DB 설정을 실행 중에 읽음 |
| `app-db.js` | `data/app.db`. 키는 `settings`, `groups.fdsn`, `groups.gnss` |
| `groups.js` | `normalizeFdsnDocument`(채널), `normalizeGnssDocument`(관측소 코드) |
| `api.js` | `/api/gnss` 뒤의 조회, 그룹, 수신율 표 |
| `influx.js` | InfluxQL 읽기. 쓰기는 하지 않음 |
| `stations.js` | 관측소 필터를 Influx 정규식으로 바꿈 |
| `service.js` | 시간 슬롯을 가용 구간과 Gap으로 묶음 |
| `gaps.js` | GNSS 공백 행 |
| `timeutil.js` | UTC 시각 파싱 |
| `rates-api.js` | `/api/rates`. 지진 표와 GNSS `buildRateTable` |
| `gap-api.js` | `/api/gaps`, `/api/groups` |
| `chart-image.js` | 수신율 차트 PNG/SVG |
| `api-text.js` | `lang=en` / `lang=ko` 문구 |
| `tls.js` | 인증서와 키가 둘 다 있을 때만 HTTPS |

첫 기동 때 `data/station-groups.json`과 `data/gnss-station-groups.json`이 있고 DB에 그룹이 없으면 그 JSON을 한 번 가져옵니다. 이후 그룹 저장은 DB만 사용합니다.

---

## 4. 화면 모듈

```mermaid
flowchart LR
  index["index.html"] --> tabs["tabs.js"]
  index --> app["app.js<br/>지진 가용성"]
  index --> quarterly["quarterly.js<br/>분기 수신율"]
  index --> groups["groups-settings.js"]
  index --> settings["app-settings.js"]
  index --> builder["api-builder.js"]

  app --> fdsn["api.js"]
  quarterly --> fdsn
  groups --> fdsn
  quarterly --> groupsApi["groups-api.js"]
  groups --> groupsApi
  quarterly --> gnssLib["lib/<br/>rate-table · range-series"]

  app --> chart["chart.js"]
  quarterly --> chart
  app --> summary["summary.js"]
  app --> state["state.js"]
```

`public/js/core/time.js`는 지진 epoch 자르기와 GNSS DOY·분기를 `AvailTime` 하나에 둡니다. GNSS 수신율 표는 `public/js/lib/rate-table.js`가 화면에서 만들고, 같은 계산이 `server/rates-api.js`의 `storedMean`에도 있습니다.

---

## 5. 요청 경로

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Node
  participant F as FDSNWS
  participant I as InfluxDB
  participant D as app.db

  Note over B,F: 지진/공중음파, useProxy=1
  B->>N: GET /api/fdsnws/station/1/query
  N->>F: GET /fdsnws/station/1/query
  F-->>N: StationXML 또는 204/404
  N-->>B: 같은 상태

  B->>N: GET /api/fdsnws/availability/1/query
  N->>F: GET /fdsnws/availability/1/query
  F-->>N: timespans JSON 또는 204/404
  N-->>B: 같은 상태

  Note over B,I: GNSS
  B->>N: GET /api/gnss/availability/query
  N->>I: InfluxQL SELECT value
  I-->>N: 시간별 점
  N-->>B: 관측소별 timespans

  Note over B,D: 설정과 그룹
  B->>N: GET/PUT /api/app-settings
  N->>D: settings
  B->>N: GET/PUT /api/station-groups
  N->>D: groups.fdsn
  B->>N: GET/PUT /api/gnss/station-groups
  N->>D: groups.gnss
```

공개 수신율과 공백은 제품을 쿼리로 나눕니다.

| 메서드 | 경로 | 역할 |
|--------|------|------|
| GET | `/api/rates` | 수신율 표. `product=fdsn` 또는 `gnss` |
| GET | `/api/rates/chart` | 관측소 막대 PNG/SVG |
| GET | `/api/rates/timeline` | 한 칸의 가용 구간 |
| GET | `/api/rates/channels` | 지진 채널 최종 표 |
| GET | `/api/gaps` | 공백 행 |
| GET | `/api/groups` | 그룹 id, 이름, 개수 |

`product`가 없으면 400입니다. 지진 그룹 저장은 `/api/station-groups`, GNSS 그룹 저장은 `/api/gnss/station-groups`입니다.

---

## 6. 수신율과 차트

지진/공중음파는 Station 운영 epoch와 Availability timespan을 자른 뒤 채널 수신율을 구하고, 관측소 행은 그 채널들의 평균입니다. 결과 없음은 Station nodata 설정에 따라 HTTP 204(내용 없음) 또는 404(찾을 수 없음)이고, 앱은 그 구간을 Gap으로 봅니다.

GNSS는 저장된 `value`를 다시 계산하지 않습니다. 표의 한 칸은 그 열의 전체 시간을 분모로 합니다. 월 열은 그 달 1일 0시부터 다음 달 1일 0시까지이고, 12월은 12월 1일부터 31일까지입니다. 점이 없거나 값이 0인 시간은 0입니다.

가용성 차트 범례는 두 제품이 같습니다. 녹색은 **가용 구간**, 빨간색은 **Gap (비가용)**입니다. GNSS는 비운영 구간을 그리지 않습니다. 저장값이 0보다 크면 가용이고, 0이거나 빈 시간은 Gap입니다.

---

## 7. 배포

```mermaid
flowchart LR
  User["브라우저"] --> Host["호스트 :3000"]
  Host --> App["app<br/>node:22-alpine"]
  App -->|"/api/fdsnws"| Upstream["SeisComP fdsnws"]
  App --> Influx["InfluxDB"]
  App --> Volume["볼륨 app-data<br/>data/app.db"]
```

`Dockerfile`이 `public/`과 `server/`를 이미지에 넣습니다. 시작 스크립트는 볼륨에 그룹 JSON이 없을 때만 이미지 시드를 복사하고, DB가 없으면 그 JSON을 한 번 가져옵니다. 이미 DB가 있으면 그 DB를 유지합니다. `SSL_CERT_FILE`과 `SSL_KEY_FILE`이 있으면 입구만 HTTPS입니다. Compose는 호스트 3000만 엽니다.

---

## 8. 보안 경계

- 브라우저와 앱 서버: CSP, 보안 헤더, HTML 이스케이프
- 앱 서버와 FDSNWS: GET/HEAD만 전달하고, Cookie와 Authorization은 넘기지 않습니다
- 앱 서버와 InfluxDB: InfluxQL 읽기. 사용자와 비밀번호가 둘 다 있을 때만 기본 인증을 붙입니다. 조회 응답에는 비밀번호 대신 `passwordSet`만 나갑니다
- 설정과 그룹: `data/app.db`의 JSON 문서. 지진 채널 그룹과 GNSS 관측소 그룹은 키가 다릅니다

운영 절차는 [USER_MANUAL.md](./USER_MANUAL.md)를 참고하세요.
