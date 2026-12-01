# 관측 가용성

한 웹 앱에서 두 조회를 전환합니다.

- **지진(FDSNWS)** — SeisComP FDSNWS(Station / Availability)로 채널 가용성과 분기·연간 수신율을 조회합니다. 주소는 `/` 입니다.
- **GNSS** — InfluxDB에 이미 저장된 시간별 수신율을 읽습니다. 화면은 `/gnss/`, API는 `/api/gnss/` 입니다. 수신율을 다시 계산하지 않습니다.

| 문서 | 설명 |
|------|------|
| [프로그램 구동 및 사용 매뉴얼](docs/USER_MANUAL.md) | 설치, 환경 변수, 로컬·Docker 실행, 지진/GNSS 화면 사용, 장애 대응 |
| [시스템 구성도](docs/ARCHITECTURE.md) | 아키텍처·데이터 흐름 다이어그램 |

## 주요 기능

- **지진 — 가용성 조회** — 기간·네트워크·채널 → 가용/Gap/비운영 타임라인 + 수신율 표  
- **지진 — 분기 수신율** — 연도·Q1~Q4 또는 전체 · 채널 그룹 → 월/기간 표, 타임라인 모달, 관측소별 막대 차트, `분기수신율_연도_Q.xls`, `분기공백_연도_Q.xls`  
- **지진 — 그룹 설정** — 채널 그룹을 `data/station-groups.json`에 저장  
- **GNSS — 분기 수신율** — Influx에 저장된 값을 읽어 월/분기 표와 시간 범위 차트. 파일명은 `GNSS수신율_연도_Q.xls`  
- **GNSS — 그룹 설정** — 관측소 코드 그룹을 `gnss/server/data/station-groups.json`에 저장  

화면별 절차는 [구동 및 사용 매뉴얼](docs/USER_MANUAL.md)에 있습니다.  

## 요구 사항

- Node.js **18 이상**
- npm 9 이상 권장
- Docker 사용 시 Docker Engine + Compose v2

## 런타임 스택

| 계층 | 라이브러리 | 버전 |
|------|------------|------|
| 프런트엔드 차트 | [ApexCharts](https://apexcharts.com/) (자체 호스팅) | `^8.5.0` |
| 서버 설정 | [dotenv](https://github.com/motdotla/dotenv) | `^18.0.9` |
| 서버 로깅 | [winston](https://github.com/winstonjs/winston) | `^3.19.0` |

의존성 버전은 `package-lock.json`에 고정되며, 차트 라이브러리는 CDN이 아닌 `public/vendor/`에서 서빙됩니다.

## 시스템 구성 개요

```mermaid
flowchart LR
  Browser["브라우저"] -->|"/ 와 /gnss/"| Node["Node 서버"]
  Node -->|"/api/fdsnws"| FDSN["SeisComP FDSNWS"]
  Node -->|"/api/gnss"| Api["GNSS FastAPI"]
  Node --> FdsnJson["data/station-groups.json"]
  Api --> GnssJson["gnss station-groups.json"]
  Api --> Influx["InfluxDB"]
  FDSN -.->|"scardac 적재"| DB["DataAvailability"]
```

상세 다이어그램은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)를 참고하세요.

## 폴더 구조

| 경로 | 설명 |
|------|------|
| `public/` | 지진파(FDSNWS) 화면 (HTML, `css/`, `js/`, `vendor/`) |
| `gnss/web/` | GNSS 화면 소스 (Vite + React). `npm run build` 결과는 `public/gnss/` |
| `public/gnss/` | GNSS 화면 빌드 결과. git에 올리지 않고 이미지 빌드 때 생성 |
| `gnss/server/` | GNSS Influx 조회 API (FastAPI) |
| `public/js/core/` | 공통 모듈 (`errors`, `escape`, `time`) |
| `public/vendor/` | ApexCharts 등 (설치 시 자동 복사, git 미추적) |
| `server/` | HTTP 서버·프록시·그룹 API |
| `data/` | `station-groups.json` (사용자 정의 채널 그룹) |
| `docs/` | 사용자 매뉴얼·아키텍처 문서 |
| `scripts/` | `copy-vendor.js`, 스모크 테스트 |
| `logs/` | 런타임 로그 |
| `Dockerfile` / `docker-compose.yml` | 컨테이너 배포 |

## SeisComP 연동 참고

- Availability는 **scardac**가 DB `DataAvailability`를 채운 뒤 **fdsnws**가 제공합니다.  
- SeisComP 7.x URL: `http://<host>:8080/fdsnws/availability/1/...`  
  (`fdsnws/ext/availability`는 구표기)  
- timespan은 요청 기간으로 서버가 자르지 않으므로, 앱에서 **clip** 합니다.  
- 결과 없음은 **HTTP 204** → “데이터 없음(전 구간 Gap)”으로 처리합니다.

## 빠른 시작

절차, 환경 변수 표, 화면 사용, 장애 대응은 [docs/USER_MANUAL.md](docs/USER_MANUAL.md)에 있습니다. 아래는 명령만 모은 것입니다.

### Docker

1. (선택) `.env.example` → `.env` 복사 후 `FDSNWS_TARGET` 등 수정  
2. `docker compose up --build -d`  
3. `http://localhost:3000/?useProxy=1`  
4. 중지: `docker compose down`

컨테이너에서 `FDSNWS_TARGET`은 **컨테이너가 도달 가능한 주소**여야 합니다.

### 로컬 Node

```bash
npm install
cp .env.example .env   # Windows: copy .env.example .env
npm run build:gnss
python -m pip install -r gnss/server/requirements.txt
npm start
```

`npm start`는 Node 웹(3000)과 GNSS FastAPI(8000)를 함께 띄웁니다. 웹만 쓰려면 `npm run start:web`, GNSS API만 쓰려면 `npm run start:gnss` 입니다. Node는 `GNSS_API_URL`(기본 `http://127.0.0.1:8000`)으로 `/api/gnss`를 FastAPI의 `/api`로 넘깁니다.

브라우저: `http://localhost:3000/?useProxy=1` (지진), `http://localhost:3000/gnss/` (GNSS)

## 환경 변수 (.env)

`.env.example` 참고. 주요 항목:

| 변수 | 설명 |
|------|------|
| `PORT`, `HOST` | 바인드 주소 |
| `FDSNWS_TARGET` | 프록시 업스트림 |
| `FDSNWS_AVAILABILITY_PATH`, `FDSNWS_STATION_PATH` | 서비스 경로 |
| `AVAILABILITY_MERGE` | availability `merge` (빈 값이면 미전송) |
| `STATION_NODATA` | Station `nodata` (`204` / `404`) |
| `DEFAULT_RANGE_DAYS`, `PAGE_SIZE` | UI 기본값 |
| `PROXY_TIMEOUT_MS` | 프록시 타임아웃 |
| `STATION_GROUPS_PATH` | 그룹 JSON 경로 |
| `LOG_LEVEL`, `LOG_DIR` | 로깅 |
| `CORS_ORIGIN` | CORS (운영은 구체 출처 권장) |
| `SECURITY_HEADERS_ENABLED` | CSP 등 보안 헤더 |
| `GNSS_API_URL` | GNSS FastAPI 주소. `/api/gnss`가 이 주소의 `/api`로 전달됩니다. 내부 구간은 HTTP |
| `INFLUX_URL`, `INFLUX_DATABASE`, `INFLUX_MEASUREMENT` | GNSS FastAPI가 읽는 InfluxDB 1.x 연결 |
| `INFLUX_USER`, `INFLUX_PASSWORD` | 둘 다 있으면 Influx 기본 인증 |
| `SSL_CERT_FILE`, `SSL_KEY_FILE` | 둘 다 있으면 공개 Node 입구가 HTTPS. 로컬 시험 인증서는 `npm run certs:dev` |

서버가 `index.html`을 제공할 때 `window.__APP_CONFIG__`를 `.env` 값으로 주입합니다.

## API 요약

| 메서드 | 경로 | 설명 |
|--------|------|------|
| GET/HEAD | `/api/fdsnws/...` | `?useProxy=1`일 때 FDSNWS로 전달. 앞의 `/api`는 제거 |
| GET | `/api/station-groups` | 지진 채널 그룹 조회 |
| PUT | `/api/station-groups` | 지진 채널 그룹 저장 |
| GET/PUT | `/api/gnss/...` | GNSS FastAPI의 `/api/...` 로 전달 |

에러 JSON 예:

```json
{ "status": 502, "message": "업스트림 서버에 연결할 수 없습니다.", "code": "PROXY_UPSTREAM_ERROR" }
```

## 보안 참고

- SQL DB 미사용 → SQL Injection 해당 없음  
- 프록시 경로 정규화로 SSRF/경로 혼동 완화, Cookie·Authorization 미전달  
- HTML은 `DomEscape` / `textContent`로 XSS 완화  
- CSP: `script-src 'self' 'nonce-…'`, ApexCharts는 `public/vendor/`  
- FDSN 프록시는 `GET`/`HEAD`만 허용합니다. GNSS 프록시(`/api/gnss`)는 그룹 저장을 위해 `PUT`도 넘깁니다
- `SSL_CERT_FILE`과 `SSL_KEY_FILE`이 있으면 페이지와 `/api`가 HTTPS입니다. Node에서 GNSS API로 가는 내부 호출은 `GNSS_API_URL` 그대로이며 기본은 HTTP입니다. 개인키는 `certs/`에만 두고 커밋하지 않습니다  

## 벤더 자산

- `npm install` → `postinstall` → `scripts/copy-vendor.js`  
- 수동: `npm run copy:vendor`  
- `public/vendor/`는 커밋하지 않고 설치 시 재생성합니다.

## 의존성 업데이트

```bash
npm outdated
npm install <pkg>@latest --save
```

## 라이선스·문의

내부 운영용 프로젝트입니다. 배포·연동 문의는 담당자에게 연락하세요.
