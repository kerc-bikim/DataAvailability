# GNSS 수신율 API

`telegraf.Data_availability`에 이미 들어 있는 `value`를 InfluxQL로 읽어, 관측소별 1시간 막대와 갭으로 돌려줍니다. 수신율은 다시 계산하지 않습니다. 적재 스크립트와 measurement는 바꾸지 않습니다.

한 점 `Data_availability,station=HDBG value=100.00 <나노초>`는 UTC 정시부터 다음 정시까지의 저장 퍼센트입니다. `100.00`은 100%이고, 0~1 비율이 아닙니다.

## 실행

`server` 디렉터리에서 의존성을 설치한 뒤 uvicorn으로 띄웁니다.

```powershell
cd D:\dev\Data_Availability\gnss\server
python -m pip install -r requirements.txt
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

기본 주소는 `http://127.0.0.1:8000` 입니다. 대화형 스키마는 `/docs` 에서 볼 수 있습니다.

## 환경 변수

기본값이 있어서 인증 없는 InfluxDB에는 환경 변수가 없어도 됩니다. 필요할 때만 덮어씁니다.

| 변수 | 기본값 | 의미 |
| --- | --- | --- |
| `INFLUX_URL` | `http://210.98.8.98:8086` | InfluxDB 1.11 주소 |
| `INFLUX_DATABASE` | `telegraf` | 데이터베이스. `INFLUX_DB`도 같은 값으로 읽습니다 |
| `INFLUX_MEASUREMENT` | `Data_availability` | measurement 이름 |
| `AVAILABILITY_THRESHOLD` | `99` | 완전(C)으로 볼 저장값 하한. 요청의 `threshold`가 우선합니다 |
| `AVAILABILITY_SLOT_SECONDS` | `3600` | 점 간격(초) |
| `INFLUX_USER` | 없음 | 기본 인증 사용자 |
| `INFLUX_PASSWORD` | 없음 | 기본 인증 비밀번호 |

`INFLUX_USER`와 `INFLUX_PASSWORD`가 둘 다 있을 때만 기본 인증을 붙입니다. 하나라도 없으면 인증 헤더를 보내지 않습니다.

PowerShell 예:

```powershell
$env:INFLUX_URL = "http://210.98.8.98:8086"
$env:INFLUX_DATABASE = "telegraf"
```

## 엔드포인트

세 경로 모두 `sta`, `start`, `end`, `threshold`, `orderby`를 받습니다. `start`와 `end`는 UTC이며, 구간은 `start` 이상 `end` 미만입니다.

- `GET /api/availability/query?sta=&start=&end=&threshold=99&orderby=`
- `GET /api/availability/extent` — 같은 필터. 국마다 첫 점부터 마지막 점 다음 정시까지 막대 하나
- `GET /api/availability/summary` — 국 수, 저장값이 있는 국 수, 저장값이 임계값 미만인 국 수, 갭 수

`sta`는 쉼표와 `*` 와일드카드입니다. `HDBG,SUWN`은 `station =~ /^(HDBG|SUWN)$/` 이고, `H*`는 `station =~ /^(H.*)$/` 입니다. 비우거나 `*`이면 전체 국입니다.

`orderby`는 `station`(기본, 국 코드 오름차순), `value`(저장 최솟값 오름차순, 값이 없는 국은 뒤), `gaps`(갭 수 오름차순)입니다.

조회는 저장 필드만 읽습니다.

```sql
SELECT value FROM Data_availability
WHERE time >= '2026-10-27T00:00:00Z' AND time < '2026-10-28T00:00:00Z'
  AND station =~ /^(HDBG|SUWN)$/
GROUP BY station
```

## 응답

`query`와 `extent`는 같은 모양입니다. `stations[]` 한 원소가 한 국입니다.

- `value_min`, `value_max`: 창 안에 실제로 있는 저장값. 점이 없으면 `null`
- `timespans[]`: `start`, `end`, `quality`(`C` 또는 `P`), `hours`, `value`
- `gaps[]`: 점이 없는 구간 `start`, `end`, `hours`
- `gap_count`, `longest_gap_s`

`quality` `C`는 저장값 `>= threshold`(기본 99)이고, 그 미만은 `P`입니다. 저장된 `0`도 `P`이며 막대를 끊습니다. 화면에서는 `C`를 녹, `P`를 황으로 칠하면 됩니다.

갭은 그 국의 첫 점과 마지막 점 사이에 비어 있는 정시만 묶습니다. 02시 점이 없으면 갭은 02:00–03:00 한 시간입니다. 빠진 시간에 0을 넣지 않습니다. 점이 하나도 없는 국은 숫자 없는 빈 레인이고 갭 수는 0입니다. 같은 저장값이 연속된 정시만 한 막대가 됩니다. `99.5`와 `100.0`은 나뉩니다.

`extent`는 그 막대를 첫 점~마지막 점+1시간 하나로 바꿉니다. 내부의 빈 시간은 막대에서 숨기고, 저장값이 모두 같으면 `value`에 그 값을, 다르면 `value`를 `null`로 두고 `value_min`~`value_max`를 쓰면 됩니다. 갭 목록과 `gap_count`는 숨긴 공백을 그대로 둡니다.

HDBG 2026-10-27(DOY 300, unix `1793059200`) 24시간이 모두 `100.00`이면 00:00–24:00 막대 하나이고 `quality`는 `C`, `value`는 100입니다.

`summary` 예:

```json
{
  "start": "2026-10-27T00:00:00Z",
  "end": "2026-10-28T00:00:00Z",
  "threshold": 99,
  "station_count": 1,
  "stations_with_data": 1,
  "stations_below_threshold": 0,
  "gap_count": 0
}
```

## 테스트

단위 테스트는 조회 계층을 가짜로 바꾸므로 InfluxDB가 떠 있지 않아도 됩니다.

```powershell
cd D:\dev\GNSS_Availability\server
python -m pytest
```
