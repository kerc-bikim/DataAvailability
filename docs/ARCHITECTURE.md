# 시스템 구성도

Data Availability 앱의 구성 요소와 데이터 흐름을 정리합니다.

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
  Host --> Ctr["컨테이너<br/>node:22-alpine / sc 사용자"]
  Ctr --> App["/home/sc/DA<br/>npm start"]
  App --> Vol["볼륨 app-logs"]
  App -->|"FDSNWS_TARGET"| Upstream["SeisComP fdsnws"]
```

- 이미지: `Dockerfile` (`node:22-alpine`, 비루트 `sc`)  
- 오케스트레이션: `docker-compose.yml` (포트 3000, `.env` 로드, 로그 볼륨)

---

## 7. 보안 경계 (요약)

- 브라우저 ↔ 앱 서버: CSP, 보안 헤더, XSS 이스케이프  
- 앱 서버 ↔ FDSNWS: GET/HEAD만, 경로 정규화, Cookie/Authorization 미전달  
- 그룹 JSON: 서버 측 정규화(최대 그룹 수·멤버 수, id/name sanitize)

자세한 운영·환경 변수는 [README.md](../README.md)를 참고하세요.
