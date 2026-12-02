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
- **지진 — 그룹 설정** — 채널 그룹을 `data/app.db`에 저장  
- **GNSS — 분기 수신율** — Influx에 저장된 값을 읽어 월/분기 표와 시간 범위 차트. 파일명은 `GNSS수신율_연도_Q.xls`  
- **GNSS — 그룹 설정** — 관측소 코드 그룹을 같은 `data/app.db`에 저장  
- **기본 설정** — 헤더 우측 톱니에서 FDSN·Influx·화면 기본값을 로컬 DB에 저장  

화면별 절차는 [구동 및 사용 매뉴얼](docs/USER_MANUAL.md)에 있습니다.  

## 요구 사항

- Node.js **22.5 이상** (`node:sqlite`)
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
  Node --> Influx["InfluxDB"]
  Node --> LocalDb["data/app.db"]
  FDSN -.->|"scardac 적재"| DB["DataAvailability"]
```

상세 다이어그램은 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)를 참고하세요.

## 폴더 구조

| 경로 | 설명 |
|------|------|
| `public/` | 지진·GNSS 화면. `/`는 지진, `/gnss/`는 같은 `index.html`을 GNSS로 엽니다 |
| `public/js/core/` | 공통 모듈 (`errors`, `escape`, `time`). 시간 함수는 날짜 구간과 DOY·분기를 한 객체에 둡니다 |
| `public/js/lib/` | GNSS 수신율·차트 계산 |
| `public/vendor/` | ApexCharts 등 (설치 시 자동 복사, git 미추적) |
| `server/` | HTTP 서버, FDSN 프록시, GNSS 조회, 설정 DB |
| `data/` | `app.db` (설정·그룹). `station-groups.json`, `gnss-station-groups.json`은 첫 이관 입력 |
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
npm start
```

`npm start`는 Node 하나(3000)로 지진 화면, GNSS 화면, `/api/gnss`를 함께 띄웁니다.

브라우저: `http://localhost:3000/?useProxy=1` (지진), `http://localhost:3000/gnss/` (GNSS)

## 환경 변수 (.env)

`.env.example` 참고. 주요 항목:

| 변수 | 설명 |
|------|------|
| `PORT`, `HOST` | 바인드 주소 |
| `FDSNWS_TARGET` 등 FDSN·Influx·화면 값 | DB가 비어 있을 때의 초기값. 예시 주소는 `http://fdsn.example:8080`, `http://influx.example:8086`. 이후에는 기본 설정 화면 |
| `APP_DB_PATH` | 설정 DB. 기본 `data/app.db` |
| `STATION_GROUPS_PATH`, `GNSS_GROUPS_PATH` | 첫 이관에만 읽는 기존 그룹 JSON |
| `LOG_LEVEL`, `LOG_DIR` | 로깅 |
| `CORS_ORIGIN` | CORS (운영은 구체 출처 권장) |
| `SECURITY_HEADERS_ENABLED` | CSP 등 보안 헤더 |
| `SSL_CERT_FILE`, `SSL_KEY_FILE` | 둘 다 있으면 공개 입구가 HTTPS. 로컬 시험 인증서는 `npm run certs:dev` |

서버가 `index.html`을 제공할 때 `window.__APP_CONFIG__`를 DB의 FDSN·화면 값으로 주입합니다. Influx 비밀번호는 포함하지 않습니다.

## API 요약

| 메서드 | 경로 | 설명 |
|--------|------|------|
| GET/HEAD | `/api/fdsnws/...` | `?useProxy=1`일 때 FDSNWS로 전달. 앞의 `/api`는 제거 |
| GET/PUT | `/api/app-settings` | 기본 설정. 응답에는 Influx 비밀번호 대신 `passwordSet` |
| GET | `/api/station-groups` | 지진 채널 그룹 조회 |
| PUT | `/api/station-groups` | 지진 채널 그룹 저장 |
| GET/PUT | `/api/gnss/...` | 같은 프로세스의 GNSS 조회·그룹 저장 |

에러 JSON 예:

```json
{ "status": 502, "message": "업스트림 서버에 연결할 수 없습니다.", "code": "PROXY_UPSTREAM_ERROR" }
```

## 보안 참고

- 설정 DB는 고정 SQL과 바인딩 파라미터만 사용합니다  
- 프록시 경로 정규화로 SSRF/경로 혼동 완화, Cookie·Authorization 미전달  
- HTML은 `DomEscape` / `textContent`로 XSS 완화  
- CSP: `script-src 'self' 'nonce-…'`, ApexCharts는 `public/vendor/`  
- FDSN 프록시는 `GET`/`HEAD`만 허용합니다. `/api/gnss`와 `/api/app-settings`는 저장을 위해 `PUT`도 받습니다
- `SSL_CERT_FILE`과 `SSL_KEY_FILE`이 있으면 페이지와 `/api`가 HTTPS입니다. 개인키는 `certs/`에만 두고 커밋하지 않습니다
- 기본 설정 API에는 인증이 없습니다. 이 주소에 닿는 사람은 연결 정보를 바꿀 수 있습니다. Influx 비밀번호는 조회 응답에 나오지 않습니다  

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
