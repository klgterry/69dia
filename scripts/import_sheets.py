"""구글 시트(xlsx 내보내기) → PostgreSQL 일회성 이관 스크립트.

사용법:
    pip install openpyxl "psycopg[binary]"
    set DATABASE_URL=postgresql://...        (Windows)   /   export DATABASE_URL=...  (mac/linux)
    python scripts/import_sheets.py D2_69_Main.xlsx D2_69_Snapshot.xlsx

- db/schema.sql, db/views.sql을 먼저 적용해 둔 빈 DB를 대상으로 한다.
- 원본(Main)의 Season, Players, Results, History, coefficient, Rules와
  Snapshot의 DailySnapshot만 옮긴다. 나머지 탭은 뷰로 다시 계산된다.
- RegisterPassword 탭은 옮기지 않는다.
- 이미 데이터가 있으면 --replace 옵션으로 모두 지우고 다시 넣는다.
"""

import argparse
import collections
import datetime as dt
import os
import sys
import zoneinfo

import openpyxl
import psycopg

KST = zoneinfo.ZoneInfo("Asia/Seoul")
CLASSES = ["드", "어", "넥", "슴"]  # Results의 팀 내 순서 = 클래스


def read_tab(wb, name):
    rows = list(wb[name].iter_rows(values_only=True))
    header = [str(h).strip() if h is not None else None for h in rows[0]]
    out = []
    for r in rows[1:]:
        if not any(c is not None and str(c).strip() != "" for c in r):
            continue
        out.append({h: r[i] for i, h in enumerate(header) if h and i < len(r)})
    return out


def kst(value):
    if value is None or value == "":
        return None
    if isinstance(value, dt.datetime):
        return value.replace(tzinfo=KST) if value.tzinfo is None else value
    if isinstance(value, dt.date):
        return dt.datetime(value.year, value.month, value.day, tzinfo=KST)
    return dt.datetime.fromisoformat(str(value).strip()).replace(tzinfo=KST)


def split_list(text, sep=","):
    return [s.strip() for s in str(text or "").split(sep) if s.strip()]


def parse_team(text):
    """'야로(드), 오딘(어), ...' → [('야로','드'), ...]"""
    team = []
    for i, part in enumerate(split_list(text)):
        name, _, rest = part.partition("(")
        cls = rest.rstrip(")").strip() or CLASSES[i]
        team.append((name.strip(), cls))
    return team


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("main_xlsx")
    ap.add_argument("snapshot_xlsx", nargs="?")
    ap.add_argument("--replace", action="store_true", help="기존 데이터를 지우고 다시 넣기")
    args = ap.parse_args()

    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("DATABASE_URL 환경변수가 없습니다.")

    print("시트 읽는 중...")
    main_wb = openpyxl.load_workbook(args.main_xlsx, read_only=True, data_only=True)
    seasons = read_tab(main_wb, "Season")
    players = read_tab(main_wb, "Players")
    results = read_tab(main_wb, "Results")
    history = read_tab(main_wb, "History")
    coef_rows = list(main_wb["coefficient"].iter_rows(values_only=True))
    rule_rows = list(main_wb["Rules"].iter_rows(values_only=True))
    daily = []
    if args.snapshot_xlsx:
        snap_wb = openpyxl.load_workbook(args.snapshot_xlsx, read_only=True, data_only=True)
        daily = read_tab(snap_wb, "DailySnapshot")

    warnings = []

    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.execute("select count(*) from matches")
        if cur.fetchone()[0] > 0:
            if not args.replace:
                sys.exit("matches 테이블에 이미 데이터가 있습니다. 다시 넣으려면 --replace를 붙이세요.")
            cur.execute(
                "truncate daily_rank_snapshots, match_players, matches, player_aliases,"
                " players, seasons, coefficients, rules restart identity cascade"
            )

        # 시즌
        season_id = {}
        for s in seasons:
            cur.execute(
                "insert into seasons (title, starts_at, ends_at, sponsor, sponsor_detail, winner, winner_detail)"
                " values (%s,%s,%s,%s,%s,%s,%s) returning id",
                (str(s["TITLE"]).strip(), kst(s["START_TIME"]), kst(s["END_TIME"]),
                 s.get("SPONSOR"), s.get("SPONSOR_DETAIL"), s.get("WINNER"), s.get("WINNER_DETAIL")),
            )
            season_id[str(s["TITLE"]).strip()] = cur.fetchone()[0]

        # 유저
        player_id = {}
        for p in players:
            name = str(p["PLAYER"]).strip()
            if name in player_id:
                warnings.append(f"Players 중복 이름 건너뜀: {name}")
                continue
            cur.execute(
                "insert into players (name, nickname, classes, base_mmr) values (%s,%s,%s,%s) returning id",
                (name, p.get("NICKNAME"), split_list(p.get("CLASS")), p.get("MMR1") or 5),
            )
            pid = cur.fetchone()[0]
            player_id[name] = pid
            for order, alias in enumerate(dict.fromkeys(split_list(p.get("NICKNAME")))):
                cur.execute(
                    "insert into player_aliases (player_id, alias, sort_order) values (%s,%s,%s)",
                    (pid, alias, order),
                )

        def ensure_player(name):
            if name not in player_id:
                warnings.append(f"Players에 없는 이름을 비활성 유저로 추가: {name}")
                cur.execute(
                    "insert into players (name, is_active) values (%s, false) returning id", (name,)
                )
                player_id[name] = cur.fetchone()[0]
            return player_id[name]

        # History: 경기별 시즌 이름, 유저별 MMR 기록 (중복 행은 첫 줄만)
        hist_season = {}
        hist_mmr = {}
        hist_count = collections.Counter()
        for h in history:
            gn = int(h["GAME_NUMBER"])
            name = str(h["PLAYER"]).strip()
            hist_count[gn] += 1
            hist_season.setdefault(gn, str(h.get("SEASON") or "").strip())
            hist_mmr.setdefault((gn, name), (h.get("PREV_MMR"), h.get("NEW_MMR")))
        for gn, n in hist_count.items():
            if n != 8:
                warnings.append(f"History에서 게임 {gn}의 행이 {n}개입니다 (정상 8개)")

        def season_for(gn, played_at):
            title = hist_season.get(gn)
            if title in season_id:
                return season_id[title]
            # '시즌없음'은 경기 당시 Season 탭에 새 시즌이 아직 없어서 붙은 값이라 날짜로 다시 찾는다
            if title and title != "시즌없음":
                warnings.append(f"게임 {gn}: History 시즌 '{title}'이 Season 탭에 없습니다")
            for s in seasons:
                if kst(s["START_TIME"]) <= played_at <= kst(s["END_TIME"]):
                    return season_id[str(s["TITLE"]).strip()]
            return None

        # 경기 (행을 모아 한꺼번에 보낸다: executemany는 파이프라인으로 왕복을 줄인다)
        match_rows, mp_rows = [], []
        for r in results:
            gn = int(r["GAME_NUMBER"])
            played_at = kst(r["TIMESTAMP"])
            winners, losers = parse_team(r["WINNERS"]), parse_team(r["LOSERS"])
            if len(winners) != 4 or len(losers) != 4:
                warnings.append(f"게임 {gn}: 팀 인원이 4명이 아닙니다. 건너뜀")
                continue
            names = [n for n, _ in winners + losers]
            if len(set(names)) != 8:
                warnings.append(f"게임 {gn}: 같은 유저가 두 번 들어 있습니다. 건너뜀 ({names})")
                continue
            match_rows.append((gn, played_at, season_for(gn, played_at), int(r["WIN_SCORE"]),
                               int(r["LOSE_SCORE"]), r.get("REGISTER_DISCORD_ID")))
            for is_winner, team in ((True, winners), (False, losers)):
                for name, cls in team:
                    before, after = hist_mmr.get((gn, name), (None, None))
                    mp_rows.append((gn, ensure_player(name), is_winner, cls, before or None, after or None))

        cur.executemany(
            "insert into matches (game_number, played_at, season_id, win_score, lose_score, submitted_by)"
            " values (%s,%s,%s,%s,%s,%s)",
            match_rows,
        )
        cur.execute("select game_number, id from matches")
        match_id = dict(cur.fetchall())
        cur.executemany(
            "insert into match_players (match_id, player_id, is_winner, class, mmr_before, mmr_after)"
            " values (%s,%s,%s,%s,%s,%s)",
            [(match_id[gn], *rest) for gn, *rest in mp_rows],
        )
        n_matches = len(match_rows)

        # MMR 계수
        keys = coef_rows[0]
        values = coef_rows[1]
        descs = [r[0] for r in coef_rows[2:] if r and r[0]]
        for i in range(1, len(keys)):
            if keys[i] and values[i] is not None:
                key = str(keys[i]).strip()
                desc = next((d for d in descs if str(d).startswith(key)), None)
                cur.execute("insert into coefficients values (%s,%s,%s)", (key, values[i], desc))

        # 규칙 (머리줄 포함 모든 줄)
        order = 0
        for row in rule_rows:
            line = row[0] if row else None
            if line is None or str(line).strip() == "":
                continue
            order += 1
            cur.execute("insert into rules (sort_order, line) values (%s,%s)", (order, str(line)))

        # 하루 순위 기록
        n_daily = 0
        skipped_daily = collections.Counter()
        seen = set()
        daily_rows = []
        for d in daily:
            title = str(d.get("SEASON") or "").strip()
            name = str(d.get("PLAYER") or "").strip()
            if title not in season_id or name not in player_id:
                skipped_daily[title if title not in season_id else name] += 1
                continue
            day = kst(d["DATE"]).date()
            key = (day, season_id[title], player_id[name])
            if key in seen:
                continue
            seen.add(key)
            daily_rows.append((day, season_id[title], player_id[name], int(d["RANK"]), int(d["WINS"])))
            n_daily += 1
        cur.executemany("insert into daily_rank_snapshots values (%s,%s,%s,%s,%s)", daily_rows)
        for k, n in skipped_daily.items():
            warnings.append(f"DailySnapshot: 시즌/유저 '{k}'를 찾지 못해 {n}행 건너뜀")

        conn.commit()

    print(f"완료: 시즌 {len(season_id)}, 유저 {len(player_id)}, 경기 {n_matches}, 순위기록 {n_daily}")
    if warnings:
        print(f"\n확인할 점 {len(warnings)}건:")
        for w in warnings:
            print(" -", w)


if __name__ == "__main__":
    main()
