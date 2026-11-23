# 시스템 구성도

Data Availability 앱의 구성 요소와 데이터 흐름을 정리합니다.  
구동 절차와 화면 사용은 [USER_MANUAL.md](./USER_MANUAL.md)가 기준입니다.

---

## 1. 전체 구성

```mermaid
flowchart TB
  subgraph client [브라우저]
    UI["SPA UI<br/>가용성 / 분기 수신율 / 그룹 설정"]
    Charts["ApexCharts<br/>타임라인 · 막대 차트"]
    UI --> Charts
  end

  subgraph appServer [Node.js 앱 서버]
    Static["정적 파일<br/>public/"]
    Proxy["FDSNWS 프록시<br/>/fdsnws/*"]
    GroupsAPI["그룹 API<br/>GET/PUT /api/station-groups"]
    Config["config + __APP_CONFIG__"]
  end

  subgraph storage [로컬 저장]
    GroupsJSON["data/station-groups.json"]
    Logs["logs/"]
  end

  subgraph seiscomp [SeisComP]
    FDSN["fdsnws<br/>station/1 · availability/1"]
    SCARDAC["scardac"]
    DB["DataAvailability DB"]
    SCARDAC --> DB
    DB --> FDSN
  end

  UI -->|"/?useProxy=1"| Static
  UI --> Proxy
  UI --> GroupsAPI
  GroupsAPI --> GroupsJSON
  Proxy --> FDSN
  Config -.-> Static
  appServer --> Logs
```

---

## 2. 논리 계층

| 계층 | 역할 | 주요 경로 |
|------|------|-----------|
| 프레젠테이션 | 탭 UI, 표, 모달, 차트 | `public/index.html`, `public/css/`, `public/js/` |
| 앱 서버 | 정적 서빙, CORS 우회 프록시, 그룹 CRUD, CSP/보안 헤더 | `server/` |
| 설정·데이터 | 환경 변수, 그룹 JSON | `.env`, `data/station-groups.json` |
| 외부 서비스 | Station / Availability FDSNWS | SeisComP `fdsnws` |

---

## 3. 프론트엔드 모듈

```mermaid
flowchart LR
  index["index.html"] --> tabs["tabs.js"]
  index --> app["app.js<br/>가용성 조회"]
  index --> quarterly["quarterly.js<br/>분기 수신율"]
  index --> groups["groups-settings.js<br/>그룹 설정"]

  app --> api["api.js<br/>FDSNWS 클라이언트"]
  quarterly --> api
  groups --> api
  quarterly --> groupsApi["groups-api.js"]
  groups --> groupsApi

  app --> chart["chart.js"]
  quarterly --> chart
  app --> summary["summary.js"]
  app --> state["state.js"]

  api --> core["core/<br/>errors · escape · time"]
  chart --> core
  summary --> core
```

---

## 4. API·프록시 경로

```mermaid
sequenceDiagram
  participant B as Browser
  participant N as Node Server
  participant F as FDSNWS
  participant J as station-groups.json

  Note over B,N: 가용성 / 분기 수신율
  B->>N: GET /fdsnws/station/1/query?...
  N->>F: 프록시 전달
  F-->>N: StationXML / 204
  N-->>B: 응답

  B->>N: GET /fdsnws/availability/1/query?...
  N->>F: 프록시 전달
  F-->>N: timespans JSON / 204
  N-->>B: 응답

  Note over B,J: 그룹 설정
  B->>N: GET /api/station-groups
  N->>J: 읽기
  N-->>B: { groups: [...] }

  B->>N: PUT /api/station-groups
  N->>J: atomic 쓰기
  N-->>B: 정규화된 문서
```

---

## 5. 분기 수신율 처리 흐름

```mermaid
flowchart TD
  A["연도 · 기간 Q1~Q4/전체 · 그룹 체크"] --> B["GroupsAPI.load"]
  B --> C["선택 그룹만 필터"]
  C --> D["그룹별 멤버 채널"]
  D --> E["Station: epoch"]
  D --> F["Availability: timespans"]
  E --> G["월별 · 기간 수신율 계산<br/>clip + round 2decimals"]
  F --> G
  G --> H["관측소 평균 행"]
  H --> I["그룹 탭 · 표"]
  H --> J["관측소별 bar 차트 모달"]
  H --> K["엑셀 내보내기"]
  I --> L["셀 클릭 → 가용성 타임라인 모달"]
```

---

## 6. 배포 구성 (Docker)

```mermaid
flowchart LR
  User["사용자 브라우저"] --> Host["호스트 :3000"]
  Host --> App["app<br/>node:22-alpine"]
  App -->|"/api/fdsnws"| Upstream["SeisComP fdsnws"]
  App -->|"GNSS_API_URL"| Gnss["gnss-api<br/>python:3.12"]
  Gnss --> Influx["InfluxDB"]
  App --> FdsnData["볼륨 app-data"]
  Gnss --> GnssData["볼륨 gnss-data"]
```

- `app`: `Dockerfile`. Node 22. 이미지 빌드 때 GNSS 화면을 `public/gnss`에 넣습니다. 시작 스크립트가 볼륨 권한과 없는 그룹 파일을 맞춘 뒤 비루트 `sc`로 Node를 실행합니다. `SSL_CERT_FILE`과 `SSL_KEY_FILE`이 있으면 이 입구만 HTTPS입니다. `GNSS_API_URL`은 `http://gnss-api:8000` 입니다. `gnss-api`가 그룹 조회에 응답한 뒤에 올라옵니다.
- `gnss-api`: `gnss/server/Dockerfile`. FastAPI가 Influx를 읽고, 그룹 파일은 볼륨 `/app/data` 입니다.
- 오케스트레이션: `docker-compose.yml`. 호스트에는 3000만 엽니다.

---

## 7. 보안 경계 (요약)

- 브라우저 ↔ 앱 서버: CSP, 보안 헤더, XSS 이스케이프  
- 앱 서버 ↔ FDSNWS: GET/HEAD만, 경로 정규화, Cookie/Authorization 미전달  
- 앱 서버 ↔ GNSS API: GET/HEAD/PUT. 그룹 저장 PUT만 본문을 넘깁니다  
- 그룹 JSON: 서버 측 정규화(최대 그룹 수·멤버 수, id/name sanitize). 지진과 GNSS 파일이 분리됩니다

## 8. GNSS 조회 경로

브라우저는 `/gnss/` 정적 파일과 `/api/gnss/...`만 부릅니다. Node는 `/api/gnss`를 떼고 FastAPI의 `/api/...`로 전달합니다. FastAPI는 InfluxQL로 `value`를 읽고, 수신율을 다시 계산하지 않습니다. 그룹 쓰기는 FastAPI의 `station-groups.json`이며 지진 그룹 파일과 다릅니다.

자세한 운영·환경 변수·화면 절차는 [USER_MANUAL.md](./USER_MANUAL.md)를 참고하세요.
