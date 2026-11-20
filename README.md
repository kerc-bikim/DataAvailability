# 관측 가용성

한 웹 앱에서 두 조회를 전환합니다.

- **지진(FDSNWS)** — SeisComP FDSNWS(Station / Availability)로 채널 가용성과 분기·연간 수신율을 조회합니다. 주소는 `/` 입니다.
- **GNSS** — InfluxDB에 이미 저장된 시간별 수신율을 읽습니다. 화면은 `/gnss/`, API는 `/api/gnss/` 입니다. 수신율을 다시 계산하지 않습니다.

| 문서 | 설명 |
|------|------|
| [사용자 매뉴얼](docs/USER_MANUAL.md) | 화면별 사용 방법 |
| [시스템 구성도](docs/ARCHITECTURE.md) | 아키텍처·데이터 흐름 다이어그램 |

## 주요 기능

- **가용성 조회** — 기간·네트워크·채널 선택 → 가용/Gap/비운영 타임라인 차트 + 수신율 표  
- **분기 수신율** — 연도·Q1~Q4 또는 **전체(1–12월)** · 그룹 체크박스 선택 → 월/기간 수신율 표, 그룹 탭, 엑셀 다운로드  
  - 셀 클릭: 가용성 타임라인 모달  
  - **관측소별 차트**: 막대 차트(범례·Y축·데이터 레이블·이미지 저장)  
- **그룹 설정** — 그룹 추가/이름 수정/삭제, 채널 검색으로 멤버 등록, 그룹 탭 UI, 서버 JSON 저장  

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
  Browser["브라우저 UI"] -->|"정적 + API"| Node["Node 서버"]
  Node -->|"프록시"| FDSN["SeisComP FDSNWS"]
  Node -->|"읽기/쓰기"| JSON["station-groups.json"]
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
npm start
```

GNSS API는 별도 프로세스로 띄웁니다. `gnss/server`에서 `pip install -r requirements.txt` 후 `python -m uvicorn app.main:app --host 127.0.0.1 --port 8000` 입니다. Node는 `GNSS_API_URL`(기본 `http://127.0.0.1:8000`)으로 `/api/gnss`를 FastAPI의 `/api`로 넘깁니다.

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
| `GNSS_API_URL` | GNSS FastAPI 주소. `/api/gnss`가 이 주소의 `/api`로 전달됩니다 |

서버가 `index.html`을 제공할 때 `window.__APP_CONFIG__`를 `.env` 값으로 주입합니다.

## API 요약

| 메서드 | 경로 | 설명 |
|--------|------|------|
| GET/HEAD | `/fdsnws/...` | FDSNWS 프록시 |
| GET | `/api/station-groups` | 그룹 목록 조회 |
| PUT | `/api/station-groups` | 그룹 저장 (정규화·atomic write) |

에러 JSON 예:

```json
{ "status": 502, "message": "업스트림 서버에 연결할 수 없습니다.", "code": "PROXY_UPSTREAM_ERROR" }
```

## 보안 참고

- SQL DB 미사용 → SQL Injection 해당 없음  
- 프록시 경로 정규화로 SSRF/경로 혼동 완화, Cookie·Authorization 미전달  
- HTML은 `DomEscape` / `textContent`로 XSS 완화  
- CSP: `script-src 'self' 'nonce-…'`, ApexCharts는 `public/vendor/`  
- 프록시는 `GET`/`HEAD`만 허용  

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
