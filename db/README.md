# PostgreSQL(Supabase) 이전

## 파일
- `schema.sql` — 원본 데이터 테이블 (시즌, 유저, 별명, 경기, 경기 참가자, MMR 계수, 규칙, 하루 순위 기록)
- `views.sql` — 시트 파생 탭을 대신하는 통계 뷰
  - `v_match_players` — 참가자 기준 경기 한 줄 (History 대체)
  - `v_season_player_stats` — 시즌별 승수·클래스별 승수·순위·평점 (UserSummary 대체)
  - `v_player_mmr` — 전체 기간 MMR, 클래스별 MMR (Players의 MMR6, DMMR6~SMMR6 대체)
- `../scripts/import_sheets.py` — 시트 xlsx → DB 일회성 이관
- `../scripts/verify_import.py` — DB 계산값과 시트 계산값 비교

## 사이트에서 DB 읽기 켜기
`app/api/gasApi/route.js`는 환경변수에 따라 DB 또는 GAS에서 답한다.

| 변수 | 값 |
|---|---|
| `DATABASE_URL` | Supabase **Session pooler** 주소 (포트 5432). Transaction pooler(6543)는 쿼리가 멈춰 시간 초과가 났다 (2026-12-21) |
| `DATA_SOURCE` | `db`일 때만 DB에서 읽고 씀. 없거나 다른 값이면 지금처럼 전부 GAS |
| `REGISTER_PASSWORD` | 웹 결과 등록 비밀번호. 서버에서만 비교한다 (모드와 상관없이 필요) |
| `BOT_API_TOKEN` | 디스코드 봇 전용 API(`/api/bot`) 토큰. 긴 무작위 문자열 |

- DB로 옮긴 읽기 액션: `lib/server/actions.js`의 `readActions` (24개) + POST `getPlayersInfo`
- 웹 결과 등록: `POST {action:"registerResult", password}` → 비밀번호 확인 후 DB 모드면 DB에, 아니면 GAS에 쓴다.
  화면의 비밀번호 확인은 `checkRegisterPassword`. `getRegisterPassword`는 막혀 있다.
- 아직 GAS로 가는 것: 웹에서 안 쓰는 `getHeadToHeadClassRates`, `getHistoryData`, `getUsers`
- DB 모드 응답은 `Cache-Control: s-maxage=30`으로 Vercel CDN에 30초 캐시된다.

## 디스코드 봇 API (`/api/bot`)
GAS 웹앱과 같은 방식(GET `?action=`, POST JSON `{action, ...}`)이라 봇은 주소와 헤더만 바꾸면 된다.
`Authorization: Bearer <BOT_API_TOKEN>`이 없거나 다르면 401. 구현은 `lib/server/writeActions.js`.

- 쓰기: `registerResult`, `register`, `registerAlias`, `deleteAlias`, `deleteUser`(비활성화), `registerClass`, `deleteMatch`
- `restoreLastBackup`(!최근결과삭제): 30분 안에 등록된 마지막 경기를 지운다
- 시트 시절 관리 명령(`updateAllMMR`, `triggerBackupFromDiscord`, `cleanupBackups`, `generateSeasonSnapshot`)은 할 일이 없어 성공만 답한다.
  통계·MMR·일별 순위는 경기 기록에서 매번 계산한다. 백업은 Supabase 백업을 쓴다.

## 순서
1. Supabase SQL Editor에서 `schema.sql`, `views.sql` 내용을 차례로 실행
   (2026-12-20에 이미 실행한 DB는 `migrations/002_alias_order.sql`만 추가로 실행)
2. 구글 시트 D2_69_Main, D2_69_Snapshot을 xlsx로 내려받기
3. 이관 실행
   ```
   pip install openpyxl "psycopg[binary]"
   set DATABASE_URL=postgresql://postgres.<프로젝트>:<비밀번호>@<호스트>:5432/postgres
   python scripts/import_sheets.py D2_69_Main.xlsx D2_69_Snapshot.xlsx
   ```
4. 검증: `python scripts/verify_import.py D2_69_Main.xlsx D2_69_UserData.xlsx`

## 2026-12-20 시험 이관 결과 (업로드된 시트 기준)
- 시즌 23, 유저 100, 경기 2,042, 하루 순위 기록 4,446행
- 시즌 요약 576행 중 대부분 일치. 불일치는 25.7월·25.11월 시즌에 몰려 있고, 원인은 시트 History의 오류
  (게임 250701221034·251123231919가 16행으로 중복, 250727202558은 2행만 있음). DB는 Results 기준이라 중복 없이 셈.
- MMR은 99명 중 약 17명이 0.1~1.5 차이. 시트 Players의 누적 카운터가 Results와 몇 경기씩 어긋나 있음
  (예: 규석문 시트 1,417경기 vs Results 1,414경기). 린스의 클래스 MMR은 정확히 10 차이로, 시트 값이 예전 기본 MMR로 계산된 채 남은 것으로 보임.
