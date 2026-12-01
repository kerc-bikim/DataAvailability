# 관측 가용성 — 프로그램 구동 및 사용 매뉴얼

지진파(FDSNWS)와 GNSS 수신율을 **한 웹 앱**에서 전환해 쓰는 방법을 적습니다.  
설치, 환경 변수, 실행, 화면 사용, 자주 막히는 지점까지 이 문서가 기준입니다.

관련 요약은 [README.md](../README.md), 구성도는 [ARCHITECTURE.md](./ARCHITECTURE.md), GNSS API 세부 경로는 [gnss/server/README.md](../gnss/server/README.md)에 있습니다.

---

## 1. 화면이 나뉘는 방식

상단의 **지진(FDSNWS)** / **GNSS** 로 옮깁니다. 주소는 서로 다릅니다.

| 메뉴 | 주소 | 데이터 |
|------|------|--------|
| 지진(FDSNWS) | `http://localhost:3000/?useProxy=1` | SeisComP FDSNWS Station / Availability |
| GNSS | `http://localhost:3000/gnss/` | InfluxDB에 이미 저장된 시간별 수신율 |

`useProxy=1`은 지진 화면만 해당합니다. 브라우저가 FDSNWS를 직접 부르지 않고, Node가 `/api/fdsnws/...` 를 `FDSNWS_TARGET`으로 넘깁니다. GNSS 화면은 이 쿼리가 없어도 됩니다.

두 기능의 그룹 파일은 따로입니다.

- 지진 채널 그룹: `data/station-groups.json`
- GNSS 관측소 그룹: `gnss/server/data/station-groups.json`

GNSS는 수신율을 다시 계산하지 않습니다. 적재 스크립트와 measurement도 이 앱이 바꾸지 않습니다. 한 점 `Data_availability,station=HDBG value=100.00` 은 그 UTC 정시부터 다음 정시까지의 저장 퍼센트이고, `100.00`은 100%입니다.

---

## 2. 사전 준비

| 항목 | 로컬 실행 | Docker |
|------|-----------|--------|
| Node.js 18 이상, npm | 필요 | 이미지 안에서 처리 |
| Python 3.11 이상 (`fastapi`, `uvicorn`, `httpx`) | GNSS API에 필요 | `gnss-api` 이미지가 Python 3.12 |
| Docker Engine + Compose v2 | 선택 | 필요 |
| SeisComP FDSNWS | 지진 조회 시 앱 서버에서 도달 | 컨테이너에서 도달하는 주소 |
| InfluxDB 1.x (기본 1.11, 포트 8086) | GNSS 조회 시 API 프로세스에서 도달 | `gnss-api` 컨테이너에서 도달 |

브라우저에서 InfluxDB나 FDSNWS로 직접 붙지 않습니다.

---

## 3. 환경 변수

저장소 루트에서 예제를 복사합니다.

```powershell
cd D:\dev\Data_Availability
copy .env.example .env
```

`.env`는 git에 올리지 않습니다. Node는 이 파일을 읽고, Docker Compose는 같은 파일로 `${변수}`를 바꿉니다.

### 3.1 Node (지진 화면, 정적 파일, 프록시)

| 변수 | 기본 | 의미 |
|------|------|------|
| `PORT` | `3000` | 웹 포트 |
| `HOST` | `0.0.0.0` | 바인드 주소 |
| `FDSNWS_TARGET` | `http://172.31.100.205:8080` | FDSNWS 원점. 끝의 `/`는 빼도 됩니다 |
| `FDSNWS_AVAILABILITY_PATH` | `fdsnws/availability/1` | Availability 경로 |
| `FDSNWS_STATION_PATH` | `fdsnws/station/1` | Station 경로 |
| `AVAILABILITY_MERGE` | `quality,samplerate,overlap` | 비우면 `merge`를 보내지 않음 |
| `STATION_NODATA` | `204` | 결과 없음 코드. `204` 또는 `404` |
| `DEFAULT_RANGE_DAYS` | `7` | 지진 화면 기본 기간(일) |
| `PAGE_SIZE` | `20` | 채널 목록 페이지 크기 |
| `PROXY_TIMEOUT_MS` | `120000` | FDSN·GNSS 프록시 제한 시간(ms) |
| `STATION_GROUPS_PATH` | `data/station-groups.json` | 지진 그룹 파일 |
| `LOG_LEVEL` | `info` | `error` `warn` `info` `http` `debug` |
| `LOG_DIR` | `logs` | 로그 디렉터리 |
| `CORS_ORIGIN` | `*` | 운영에서는 실제 출처 하나 |
| `SECURITY_HEADERS_ENABLED` | `true` | 보안 헤더 |
| `GNSS_API_URL` | `http://127.0.0.1:8000` | GNSS FastAPI. 브라우저 `/api/gnss` 가 이 주소의 `/api`로 전달됩니다. 내부 구간이며 HTTP가 기본입니다 |
| `SSL_CERT_FILE` | 없음 | 공개 입구 인증서. `SSL_KEY_FILE`과 함께 있으면 HTTPS |
| `SSL_KEY_FILE` | 없음 | 공개 입구 개인키. git에 올리지 않습니다 |

`index.html`을 줄 때 `window.__APP_CONFIG__`에 FDSN 주소와 경로를 넣습니다.

Docker Compose의 `app` 서비스는 `GNSS_API_URL`을 `http://gnss-api:8000`으로 덮어씁니다. 컨테이너 안의 Node가 `127.0.0.1:8000`을 보면 GNSS API가 아닙니다. Node에서 uvicorn으로 가는 이 구간은 HTTP입니다. 브라우저가 보는 암호화는 Node 입구의 HTTPS입니다.

### 3.3 HTTPS

`SSL_CERT_FILE`과 `SSL_KEY_FILE`을 **둘 다** 두면 Node가 같은 `PORT`에서 HTTPS로 페이지와 `/api/*`를 받습니다. `/api/gaps`, `/api/groups`, `/api/rates`, `/api/gnss`, FDSN 프록시가 그 입구에 있습니다. 둘 중 하나만 있으면 서버는 시작하지 않습니다. 둘 다 비우면 지금처럼 HTTP입니다.

로컬 시험 인증서:

```powershell
cd D:\dev\Data_Availability
npm run certs:dev
```

이 명령은 `certs/dev.crt`와 `certs/dev.key`를 만듭니다. `.env`에 다음을 넣은 뒤 `npm start` 합니다.

```text
SSL_CERT_FILE=certs/dev.crt
SSL_KEY_FILE=certs/dev.key
```

주소는 `https://localhost:3000/?useProxy=1` 과 `https://localhost:3000/gnss/` 입니다. 자체 서명이므로 브라우저가 경고를 냅니다. 사내 CA가 있으면 그 인증서와 키 경로로 같은 변수를 바꿉니다. `mkcert`로 만든 로컬 인증서도 같은 경로에 두면 됩니다. 개인키는 저장소에 커밋하지 않습니다.

운영에서는 호스트의 인증서 디렉터리를 마운트하고, 프로세스 작업 디렉터리 기준 상대 경로를 `.env`에 적습니다. Compose는 `./certs`를 컨테이너 `/home/sc/DA/certs`에 읽기 전용으로 붙입니다. 키 파일은 컨테이너 사용자 `sc`가 읽을 수 있어야 합니다. 인증서를 이미지 안에 넣지 않습니다.

HTTPS 페이지에서 지진 조회는 `?useProxy=1`이 있어야 합니다. 없으면 브라우저가 HTTP FDSNWS로 직접 가서 섞인 내용으로 막힐 수 있습니다. GNSS 화면은 `/api/gnss`로 같은 출처를 씁니다.

### 3.2 GNSS FastAPI (Influx 읽기)

저장소 루트 `.env`에 적습니다. GNSS FastAPI가 시작할 때 같은 파일을 읽고, Docker Compose의 `gnss-api`도 `env_file: .env`로 받습니다. `gnss/server/.env`가 있으면 그다음으로 읽습니다. 이미 셸에 있는 값은 `.env`보다 우선합니다. `INFLUX_USER`와 `INFLUX_PASSWORD`는 둘 다 비어 있지 않을 때만 기본 인증을 붙입니다.

| 변수 | 기본 | 의미 |
|------|------|------|
| `INFLUX_URL` | `http://210.98.8.98:8086` | InfluxDB 1.x |
| `INFLUX_DATABASE` | `telegraf` | DB. `INFLUX_DB`도 같은 값 |
| `INFLUX_MEASUREMENT` | `Data_availability` | measurement |
| `AVAILABILITY_THRESHOLD` | `99` | 차트에서 완전으로 볼 저장값 하한 |
| `AVAILABILITY_SLOT_SECONDS` | `3600` | 점 간격(초) |
| `INFLUX_USER` | 없음 | 기본 인증 사용자 |
| `INFLUX_PASSWORD` | 없음 | 기본 인증 비밀번호 |

예시는 `.env.example`을 참고하세요.

---

## 4. 로컬에서 띄우기

저장소 루트는 `D:\dev\Data_Availability` 입니다.

### 4.1 한 번만

```powershell
cd D:\dev\Data_Availability
copy .env.example .env
npm install
npm run build:gnss
```

- `npm install`은 `public/vendor/apexcharts.min.js`를 복사합니다. 지진 차트에 필요합니다.
- `npm run build:gnss`는 `gnss/web`을 설치한 뒤 `public/gnss/`를 만듭니다. 이 폴더는 git에 없습니다. 클론한 뒤 빌드하지 않으면 `/gnss/`가 비어 있습니다.

화면 소스만 고친 뒤에는 `gnss/web`에서 `npm run build`를 다시 실행합니다.

### 4.2 GNSS API 의존성

```powershell
cd D:\dev\Data_Availability
python -m pip install -r gnss/server/requirements.txt
```

스키마는 `http://127.0.0.1:8000/docs` 입니다. GNSS API만 따로 띄울 때는 `npm run start:gnss` 입니다.

### 4.3 웹과 GNSS API

저장소 루트에서 한 번에 띄웁니다.

```powershell
cd D:\dev\Data_Availability
npm start
```

`npm start`는 Node 웹(`3000`)과 GNSS FastAPI(`8000`)를 함께 실행합니다. 웹만 필요하면 `npm run start:web` 입니다. 기본 주소는 `http://localhost:3000` 입니다. 로그는 `logs/` 입니다.

중지할 때는 그 터미널에서 Ctrl+C 합니다.

---

## 5. Docker Compose

저장소 루트에서:

```powershell
copy .env.example .env
docker compose up --build -d
```

이미지 빌드가 GNSS 화면을 `public/gnss`에 넣으므로, 로컬에서 `npm run build:gnss`를 하지 않아도 됩니다.

| 서비스 | 역할 | 밖에서 여는 포트 |
|--------|------|------------------|
| `app` | Node. 지진 화면, `/gnss/` 정적 파일, `/api/gnss` 프록시 | `3000` (`PORT`로 변경) |
| `gnss-api` | FastAPI. 컨테이너 안에서만 8000 | 없음 |

`FDSNWS_TARGET`과 `INFLUX_URL`은 **컨테이너가 도달하는 주소**여야 합니다. 호스트의 `127.0.0.1`은 컨테이너 자신을 가리킵니다.

볼륨:

- `app-data` → 지진 그룹 `data/station-groups.json`. 파일이 없으면 이미지에 넣은 초기 그룹을 복사합니다.
- `gnss-data` → GNSS 그룹 `/app/data/station-groups.json`. 파일이 없으면 이미지에 넣은 초기 그룹을 복사합니다.
- `app-logs` → Node 로그

열기:

- 지진: `http://localhost:3000/?useProxy=1` (`SSL_CERT_FILE`이 있으면 `https://`)
- GNSS: `http://localhost:3000/gnss/`

HTTPS를 쓰려면 `.env`에 `SSL_CERT_FILE`과 `SSL_KEY_FILE`을 넣고, 그 파일이 호스트 `./certs`에 있게 합니다. 컨테이너 안 경로는 `/home/sc/DA/certs/...` 가 아니라 작업 디렉터리 기준 `certs/파일명` 입니다. GNSS API는 컨테이너 네트워크의 `http://gnss-api:8000`으로 남습니다.

```powershell
docker compose down
```

`down -v`는 그룹 볼륨까지 지웁니다.

---

## 6. 지진(FDSNWS) 사용

주소: `http://localhost:3000/?useProxy=1`  
탭: **가용성 조회**, **분기 수신율**, **그룹 설정**.

### 6.1 가용성 조회

1. 시작일·종료일을 고릅니다.
2. 네트워크(필수), 관측소명·채널명(선택)을 넣고 **채널 목록 불러오기**를 누릅니다.
3. 채널을 체크합니다. **전체 선택** / **전체 해제**가 있습니다.
4. **가용성 조회**를 누릅니다. 채널이 없으면 버튼이 비활성입니다.

결과:

- 차트는 가용(녹색), Gap(빨강), 비운영(회색)입니다.
- **최종 데이터 수신율** 표가 채널별 가용률을 보여 줍니다.
- 채널이 많으면 이전/다음으로 나뉩니다.

네트워크만 넣으면 그 네트워크 채널을 넓게 불러옵니다. 채널명에는 `BH?` 같은 Station API 와일드카드를 쓸 수 있습니다. 조회 전에는 빈 상태 안내만 있습니다.

timespan이 요청 기간 밖으로 나가면 앱이 그 기간으로 자릅니다. 결과 없음(HTTP 204, 설정에 따라 404)은 전 구간 Gap으로 봅니다.

### 6.2 그룹 설정

분기 수신율에 쓸 **채널** 그룹입니다. GNSS 관측소 그룹과 공유하지 않습니다.

| 작업 | 방법 |
|------|------|
| 추가 | **그룹 추가** 후 이름 입력 |
| 이름 수정 | 그룹 카드의 이름란을 고치고 Enter 또는 포커스 아웃 |
| 삭제 | **그룹 삭제** |
| 저장 | **그룹 설정 저장**. 바뀐 뒤에는 버튼에 `*` |
| 되돌리기 | 서버에 저장된 내용으로 다시 불러오기 |

저장하지 않고 다른 탭으로 가면 확인 창이 뜹니다.

채널을 넣는 순서:

1. 네트워크·관측소·채널로 **채널 검색**
2. 결과에서 선택 (전체 선택/해제)
3. **추가할 그룹**을 고르고 **선택 채널 추가**
4. 그룹 탭에서 목록을 확인하고, 필요하면 개별 **삭제**
5. **그룹 설정 저장**

그룹 탭을 바꾸면 「추가할 그룹」도 그 탭을 따라갑니다. 저장 파일은 `data/station-groups.json` 입니다.

### 6.3 분기 수신율

1. **연도**와 **기간**을 고릅니다. Q1(1–3월), Q2(4–6월), Q3(7–9월), Q4(10–12월), **전체 (1–12월)**.
2. **조회할 그룹**을 체크합니다. 처음에는 전부 선택입니다. **전체 선택** / **전체 해제**가 있습니다.
3. **수신율 조회**를 누릅니다. 그룹이 없거나 아무것도 고르지 않으면 조회되지 않습니다.

결과:

- 그룹마다 탭이 생기고, 탭에 그룹 평균 수신율이 같이 나옵니다.
- 표는 관측소, 각 월, 마지막 열 **Q1~Q4** 또는 **전체**입니다.
- 칸의 숫자는 `%` 없이, 표 위 그룹 평균만 `%`와 함께 표시합니다.
- 월·기간 숫자를 누르면 그 관측소·기간의 **가용성 타임라인** 모달이 열립니다.
- **관측소별 차트**는 기간 수신율 **막대 차트**입니다. 범례 이름, Y축 최소/최대(적용), 데이터 레이블, 이미지 저장과 차트 툴바 다운로드를 쓸 수 있습니다. 관측소 이름은 90°로 표시됩니다.

**엑셀 다운로드**는 조회 뒤 `.xls` 입니다. 파일 이름은 `분기수신율_2026_Q4.xls` 또는 `분기수신율_2026_전체.xls` 형태입니다. 요약 시트와 그룹별 시트가 있고, 각 시트는 화면과 같이 헤더 다음 **평균** 행, 그 아래 관측소 행입니다. 수신율은 소수점 둘째 자리입니다.

**공백 다운로드**도 조회 결과가 있을 때 같은 도구막대에서 받습니다. 파일 이름은 `분기공백_2026_Q4.xls` 또는 `분기공백_2026_전체.xls`입니다. 시트 **공백**의 열은 **관측소명**, **채널명**, **공백시작시간**, **공백끝시간**, **공백기간(초)**입니다. 채널명은 관측소 코드 다음 열입니다. 시각은 조회 구간의 UTC를 `YYYY-MM-DDTHH:MM:SS`로 적고, 공백기간은 그 구간의 길이(초)입니다. 한 행은 그 채널의 운영 시간 중 수신이 없는 구간입니다. 다른 채널에 수신이 있어도 그 채널의 공백은 남습니다. 공백이 없는 채널은 행이 없습니다. 같은 행은 [8. 공백과 그룹 URL](#8-공백과-그룹-url)의 `product=fdsn`으로도 받습니다.

수신율은 Station 운영 epoch와 Availability timespan으로 계산합니다. 관측소 행은 그 관측소 채널 수신율의 평균이고, 그룹 평균은 관측소 기간 수신율의 평균입니다.

---

## 7. GNSS 사용

주소: `http://localhost:3000/gnss/`  
탭: **분기 수신율**, **그룹 설정**.

화면을 열면 그룹을 불러와 **전부 선택**하지만, **수신율 조회는 자동으로 하지 않습니다.** 조건을 확인한 뒤 버튼을 누릅니다. 기간의 기본값은 오늘이 들어 있는 UTC 분기입니다. 연도 목록은 현재 UTC 연도 기준 7년 전부터 2년 뒤까지입니다.

### 7.1 분기 수신율

1. **연도**, **기간**(Q1–Q4 또는 전체)을 고릅니다.
2. **조회할 그룹** 칩을 고릅니다. **전체 선택** / **전체 해제**가 있습니다.
3. **수신율 조회**를 누릅니다. 선택 그룹에 관측소가 없으면 「조회할 그룹을 선택하세요」가 납니다.

표:

- 제목은 분기이면 **그룹 평균 분기 수신율**, 1–12월이면 **그룹 평균 연간 수신율**, 그 밖에는 **그룹 평균 수신율**입니다.
- 열은 월과 마지막 열 `Q1`–`Q4`, `전체`, 또는 `구간`입니다.
- 첫 데이터 행은 **평균**입니다. 각 관측소 칸은 그 구간에 겹치는 **저장값의 시간 가중 평균**입니다. 점이 없는 시간은 빼며, 0으로 채우지 않습니다. 평균 행은 관측소 칸의 평균입니다. 값이 없으면 `—` 입니다.
- 숫자는 소수점 둘째 자리입니다.

차트는 지진 화면의 막대 차트와 다릅니다. 모두 시간 범위 막대입니다.

- 평균 칸: 제목이 `그룹명 · 2026 Q4 가용성` 또는 `그룹명 · 2026 전체 가용성` 형태입니다. 여러 그룹을 골랐으면 이름을 `, `로 잇습니다. 선택된 그룹이 없으면 `전체`입니다.
- 관측소 칸: `HDBG · 10월 가용성`처럼 관측소와 열 이름입니다.
- **관측소별 차트**: 조회한 구간 전체이고 제목은 **가용성 차트**입니다.
- 색은 **완전**(저장값이 임계값 이상, 기본 99), **부분**(0보다 크고 임계값 미만), **Gap**(그 구간에 0보다 큰 저장값이 없음. 기록이 없거나 저장값이 0)입니다.
- 막대를 누르면 그 관측소의 갭 목록이 모달 아래에 열립니다. Esc 또는 닫기로 모달을 닫습니다.
- X축은 UTC `YYYY-MM-DD HH:mm` 입니다. 툴바에서 확대, 이동, 초기화, 이미지 저장을 할 수 있습니다.

**엑셀 다운로드**는 분기 도구막대에만 있습니다. 조회 결과가 있을 때 받습니다.

| 기간 | 파일 이름 |
|------|-----------|
| 2026년 Q1 | `GNSS수신율_2026_Q1.xls` |
| 2026년 전체 | `GNSS수신율_2026_전체.xls` |
| 분기·연도와 정확히 같지 않은 구간 | `GNSS수신율_` 뒤에 시작일 `YYYY-MM-DD` |

시트는 **수신율** 하나입니다. 제목, 빈 행, 헤더, **평균** 행, 관측소 행 순서이고 숫자는 소수점 둘째 자리입니다. 확장자는 `.xls`(SpreadsheetML)입니다.

**공백 다운로드**도 조회 결과가 있을 때 같은 도구막대에서 받습니다. 파일 이름은 `GNSS공백_2026_Q1.xls`, `GNSS공백_2026_전체.xls`처럼 수신율 파일과 같은 기간 표기를 씁니다. 시트 **공백**의 열은 **관측소명**, **채널명**, **공백시작시간**, **공백끝시간**, **공백기간(초)**입니다. GNSS에는 채널이 없으므로 채널명 칸은 비어 있습니다. 시각은 조회 구간의 UTC를 `YYYY-MM-DDTHH:MM:SS`로 적고, 공백기간은 그 구간의 길이(초)입니다. 공백은 그 관측소의 첫 수신과 마지막 수신 사이에서 시간 기록이 없거나 저장 수신율이 0인 구간입니다. 수신율이 0보다 크고 100보다 작은 시간은 공백이 아닙니다. 공백이 없는 관측소는 행이 없습니다. 같은 행은 [8. 공백과 그룹 URL](#8-공백과-그룹-url)의 `product=gnss`로도 받습니다.

### 7.2 그룹 설정

멤버는 **관측소 코드만**입니다. 네트워크나 채널은 없습니다.

1. **관측소 목록 불러오기**로 InfluxDB `station` 태그를 가져옵니다. 관측소명으로 목록을 거를 수 있습니다.
2. 체크 후 **추가할 그룹**을 고르고 **선택 관측소 추가**를 누릅니다.
3. **그룹 추가**로 빈 그룹(`새 그룹`)을 만듭니다. 탭에 `이름 N국`이 나옵니다.
4. **그룹 이름**을 고치거나, 행의 **삭제**, **그룹 삭제**를 합니다.
5. **그룹 설정 저장**을 누릅니다. 저장 전에는 버튼에 `*`가 붙습니다. **다시 불러오기**는 서버 내용으로 되돌립니다.

저장은 `gnss/server/data/station-groups.json` 입니다. Docker에서는 `gnss-data` 볼륨의 `/app/data/station-groups.json` 입니다.

같은 공백을 주소로 받으려면 [8. 공백과 그룹 URL](#8-공백과-그룹-url)을 봅니다.

---

## 8. 공백과 그룹 URL

화면의 공백 파일과 같은 행을 `GET /api/gaps`로 받습니다. 지진/공중음파와 GNSS가 이 경로를 같이 씁니다. `product`를 빠뜨리면 400입니다.

| 쿼리 | 의미 |
|------|------|
| `product` | `fdsn` 또는 `gnss` |
| `year`, `period` | `period`는 `1`–`4` 또는 `all`. 구간은 UTC 분기이고 끝은 포함하지 않습니다. |
| `start`, `end` | GNSS만. `year`/`period`와 같이 보내지 않습니다. `end`는 포함하지 않습니다. |
| `group` | 그룹 id 하나. 지진/공중음파는 이 값이 필요합니다. 쉼표로 여러 id를 붙이면 그 문자열 전체를 하나의 id로 찾습니다. |
| `sta` | GNSS만. 관측소 코드를 쉼표로 잇습니다. `group`과 같이 보내지 않습니다. |
| `format` | 생략하거나 `json`. `csv`와 `text`의 열 이름은 `lang`을 따릅니다. `txt`도 `text`와 같습니다. |
| `lang` | 생략하거나 `en`이면 영문입니다. `ko`면 한글입니다. 공백 CSV/텍스트 헤더는 영문 `station,channel,gap_start,gap_end,gap_seconds`, 한글 `관측소명,채널명,공백시작시간,공백끝시간,공백기간(초)`입니다. |

JSON의 공백 한 건은 `station`, `channel`, `start`, `end`, `seconds`입니다. `channel`은 관측소 코드 다음이고, 지진/공중음파는 채널 코드입니다. GNSS는 빈 문자열입니다. 시각은 `YYYY-MM-DDTHH:MM:SS`이고 끝에 `Z`를 붙이지 않습니다. `seconds`는 초 단위 정수입니다. 응답에는 `year`, `period`, `group`, `groupName`도 있습니다. 행은 관측소명, 채널명, 시작 시각 순입니다.

```text
http://localhost:3000/api/gaps?product=fdsn&year=2026&period=4&group=kg1&format=json
http://localhost:3000/api/gaps?product=gnss&year=2026&period=1&group=g_mwn86zsg_atjqp
http://localhost:3000/api/gaps?product=gnss&start=2026-10-27T00:00:00Z&end=2026-10-28T00:00:00Z&sta=HDBG&format=csv
```

`GET /api/groups?product=fdsn` 또는 `product=gnss`는 `{ "product", "groups": [{ "id", "name", "count" }] }`입니다. 지진/공중음파의 `count`는 채널 수, GNSS의 `count`는 관측소 수입니다. `format=csv` 헤더는 `id,name,count`입니다. `format=text`는 그 세 열을 탭으로 구분합니다. 그룹을 저장하는 기존 주소는 그대로입니다.

인증은 없습니다. Node가 떠 있어야 하고, GNSS는 FastAPI(`GNSS_API_URL`)도 떠 있어야 합니다. 지진/공중음파는 서버가 FDSNWS를 조회합니다.

수신율 표는 `GET /api/rates`입니다. `product`, `year`, `period`는 공백과 같습니다. `group`은 쉼표로 여러 id를 붙일 수 있고, 한 요청은 8개까지입니다. 공백 URL의 `group`은 하나입니다. GNSS만 `start`+`end` 또는 `sta`를 대신 쓸 수 있고, 두 방식을 같이 보내면 400입니다.

`lang`은 수신율 API에도 같습니다. 생략하거나 `en`이면 열 이름, 파일 이름, 차트 글자, 오류 문구가 영문입니다. `ko`면 한글입니다. `lang=english`와 `lang=korean`도 받습니다. 그 밖은 400입니다.

`format`을 생략하거나 `json`이면 표입니다. 영문 `columns`는 `Jul`, `Aug`, `Sep`, `Q3` 또는 `All`이고, 한글은 `7월`, `8월`, `9월`, `Q3` 또는 `전체`입니다. `groups[]`는 `id`, `name`, `groupAverage`, `average`, `stations[]`의 `station`과 `cells`입니다. 지진 관측소 키는 화면과 같이 `NET.STA`입니다. 월 칸은 그 관측소 채널 수신율의 평균이고, 그룹 평균은 관측소 기간 수신율의 평균입니다. GNSS 칸은 저장값의 시간 가중 평균입니다. 수신율 0%는 평균에 포함되고, 기록이 없는 시간은 빠집니다. 화면 숫자는 소수점 둘째 자리입니다.

`format=csv` 영문 헤더는 `Group,Station`과 월 열, 기간 열입니다. 한글은 `그룹,관측소`입니다. 관측소 행 앞에 평균 행이 있습니다. 영문은 `Average`, 한글은 `평균`입니다. `format=text`는 그 표와 같은 열을 탭으로 구분한 `text/plain`입니다. `txt`도 같습니다. `format=xls`는 화면 다운로드와 같은 SpreadsheetML입니다. 영문 지진 파일은 `quarterly-availability_연도_Q.xls`, GNSS는 `gnss-availability_연도_Q.xls`입니다. 한글은 `분기수신율_연도_Q.xls`, `GNSS수신율_연도_Q.xls`입니다.

`GET /api/rates/chart`는 같은 기간·그룹에 `format=png` 또는 `format=svg`를 붙입니다. 그룹은 하나여야 합니다. 그림은 세로 막대, 색 `#1d4ed8`, Y축은 영문 `Availability (%)`, 한글 `수신율 (%)`, 범위 0–100, 관측소 이름입니다. PNG는 같은 그림을 2배로 그려 가로·세로 픽셀이 4096을 넘지 않습니다. `legend`, `ymin`, `ymax`, `labels=0|1`을 빼면 차트 창의 기본값입니다. 기본은 데이터 레이블을 표시합니다.

`GET /api/rates/timeline`은 표의 한 칸입니다. `station`을 주면 그 관측소이고, 빼면 그룹 칸입니다. `scope=month`이면 `month=10`처럼 월을 주고, `scope=period`이면 기간 전체입니다. JSON은 `complete`, `partial`, `gap`이고 각 구간은 `label`, `start`, `end`입니다. `label`은 PNG 막대 옆의 채널 또는 관측소 이름입니다. `station`을 빼도 구간마다 남습니다. 지진의 회색 비운영 구간은 gap에 들어가지 않습니다. GNSS의 저장값 0%는 화면과 같이 gap입니다. `format=text`는 `label`, `kind`, `start`, `end` 열입니다. `format=png`는 그 타임라인 막대를 2배 해상도로 그린 그림이고, 아래 X축에 기간의 시작·끝과 중간 시각을 UTC로 표시합니다. 하루를 넘으면 `YYYY-MM-DD`, 그보다 짧으면 `MM-DD HH:mm`입니다. 픽셀은 가로 4096, 세로 4096을 넘지 않습니다.

`GET /api/rates/channels`는 지진 개별 가용성 조회의 최종 표입니다. `product=fdsn`만 됩니다. `group` 하나 또는 `network`가 필요합니다. `network`만 주면 관측소와 채널을 비운 자리는 `*`이고, `location`을 비우면 `*`입니다. `group`을 주면 그 그룹의 채널만 계산하고, `network`를 `*`로 넓히지 않습니다. `start`, `end`, `station`, `channel`, `location`으로 더 좁힐 수 있습니다. 날짜만 주면 끝 날짜는 화면에 맞게 포함됩니다. JSON 항목은 `channel`, `rate`, `availableHours`이고 `format=csv`와 `format=text`도 같은 열입니다.

지진/공중음파 상단의 **API 작성** 탭(`/?tab=api`)에서 종류와 조건을 고르면 주소가 만들어집니다. **언어**의 기본은 English이고, 한글을 고르면 주소에 `lang=ko`가 붙습니다. **주소 복사**는 그 전체를 복사하고, **결과 보기**는 같은 주소로 요청합니다. JSON과 CSV는 텍스트로, PNG와 SVG는 이미지로 보입니다. XLS는 미리보기 대신 파일로 내려받습니다. 400과 502 본문은 미리보기 위에 표시됩니다. GNSS 화면에는 이 탭이 없고, 이 탭에서 제품을 고릅니다.

```text
http://localhost:3000/api/rates?product=fdsn&year=2026&period=4&group=kg1&format=json
http://localhost:3000/api/rates/chart?product=gnss&year=2026&period=3&group=g_mwn86zsg_atjqp&format=png
http://localhost:3000/api/rates/timeline?product=fdsn&year=2026&period=4&group=kg1&station=KG.AJD&scope=month&month=10
http://localhost:3000/?tab=api
```

---

## 9. 자주 막히는 경우

**`/gnss/` 가 없거나 「GNSS 화면이 아직 빌드되지 않았습니다」**  
`public/gnss/index.html`이 없습니다. 저장소 루트에서 `npm run build:gnss` 를 실행합니다. Docker는 이미지를 다시 빌드합니다(`docker compose up --build -d`).

**GNSS 조회가 「GNSS API에 연결할 수 없습니다」**  
`gnss/server`의 uvicorn이 `127.0.0.1:8000`에서 떠 있는지 확인합니다. Node `.env`의 `GNSS_API_URL`이 그 주소와 같아야 합니다. Docker에서는 Compose가 `http://gnss-api:8000`을 넣으므로, `.env`의 `127.0.0.1:8000`이 컨테이너 Node에 적용되지 않습니다. `gnss-api` 컨테이너가 떠 있는지도 봅니다.

**GNSS API는 떠 있는데 502, 본문에 `InfluxDB query failed` 또는 `InfluxDB returned HTTP`**  
`INFLUX_URL`의 8086에 **API를 띄운 쪽**에서 접속되는지 확인합니다. 로컬 uvicorn이면 PC에서, Docker이면 `gnss-api` 컨테이너에서입니다. 인증을 쓸 때는 사용자와 비밀번호를 **둘 다** 넣습니다. 한쪽만 있으면 인증 헤더를 보내지 않습니다. 이 앱은 Influx에 쓰지 않습니다.

**지진 채널 목록이 비거나 프록시 502**  
주소에 `?useProxy=1`이 있는지 확인합니다. 없으면 브라우저가 `FDSNWS_TARGET`으로 직접 가서 CORS에 막힐 수 있습니다. `FDSNWS_TARGET`은 Node(Docker면 `app` 컨테이너)가 여는 주소여야 합니다. 경로 기본값은 `fdsnws/availability/1`, `fdsnws/station/1` 입니다. `fdsnws/ext/availability`는 구표기입니다.

**지진 차트가 안 그려짐**  
`public/vendor/apexcharts.min.js`가 있는지 봅니다. 없으면 저장소 루트에서 `npm install` 또는 `npm run copy:vendor`.

**그룹을 바꿨는데 조회에 반영되지 않음**  
해당 화면에서 **저장**한 뒤 다시 조회합니다. 지진 그룹과 GNSS 그룹은 다른 파일입니다.

**3000 포트가 이미 사용 중**  
이전에 띄운 `npm start`가 남아 있으면 코드가 바뀌어도 옛 프로세스가 응답합니다. 그 프로세스를 끝낸 뒤 다시 `npm start` 합니다. 포트는 `.env`의 `PORT`로 바꿉니다.

**Docker 볼륨에 그룹이 비어 보임**  
`app-data`, `gnss-data`가 이미지 안의 초기 파일을 가립니다. 두 볼륨 모두 그룹 파일이 없을 때만 이미지에 넣은 `station-groups.json`을 복사합니다. 이미 빈 파일이 저장돼 있으면 그 파일을 유지합니다.

---

## 10. 관련 문서

- [README.md](../README.md) — 폴더, 짧은 실행 명령, 보안 메모
- [ARCHITECTURE.md](./ARCHITECTURE.md) — 구성도
- [gnss/server/README.md](../gnss/server/README.md) — Influx 조회 API
