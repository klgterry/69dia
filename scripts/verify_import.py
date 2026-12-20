"""이관 결과 검증: DB 뷰로 계산한 값과 기존 시트의 계산값을 비교한다.

사용법:
    python scripts/verify_import.py D2_69_Main.xlsx D2_69_UserData.xlsx

비교 항목
- UserSummary(시즌별 승수·클래스별 승수·순위·평점)  ↔  v_season_player_stats
- Players(MMR6, DMMR6~SMMR6, 전체 세트 승/패)       ↔  v_player_mmr
"""

import collections
import os
import sys

import openpyxl
import psycopg

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from import_sheets import read_tab  # noqa: E402


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def main():
    main_xlsx, userdata_xlsx = sys.argv[1], sys.argv[2]
    url = os.environ["DATABASE_URL"]
    main_wb = openpyxl.load_workbook(main_xlsx, read_only=True, data_only=True)
    ud_wb = openpyxl.load_workbook(userdata_xlsx, read_only=True, data_only=True)
    summary = read_tab(ud_wb, "UserSummary")
    players = read_tab(main_wb, "Players")

    with psycopg.connect(url) as conn, conn.cursor() as cur:
        cur.execute(
            "select season, player, wins, total_rank, d_wins, a_wins, n_wins, s_wins,"
            " d_rank, a_rank, n_rank, s_rank, rating_5pt from v_season_player_stats"
        )
        db_sum = {(r[0], r[1]): r for r in cur.fetchall()}
        cur.execute("select player, mmr, mmr_d, mmr_a, mmr_n, mmr_s, games, set_win from v_player_mmr")
        db_mmr = {r[0]: r for r in cur.fetchall()}

    # 1) 시즌 요약
    fields = [("TOTAL_WINS", 2), ("TOTAL_RANK", 3), ("D_WINS", 4), ("A_WINS", 5), ("N_WINS", 6),
              ("S_WINS", 7), ("D_RANK", 8), ("A_RANK", 9), ("N_RANK", 10), ("S_RANK", 11),
              ("RATING_5PT", 12)]
    diffs = collections.defaultdict(list)
    sheet_keys = set()
    for s in summary:
        key = (str(s["SEASON"]).strip(), str(s["PLAYER"]).strip())
        sheet_keys.add(key)
        row = db_sum.get(key)
        if row is None:
            diffs["DB에 없음"].append(key)
            continue
        for f, i in fields:
            a, b = num(s.get(f)), num(row[i])
            if a is None and b is None:
                continue
            if a is None or b is None or abs(a - b) > 0.051:
                diffs[f].append((key, s.get(f), row[i]))
    for key in set(db_sum) - sheet_keys:
        diffs["시트에 없음"].append(key)

    total = len(summary)
    print(f"[시즌 요약] 시트 {total}행, DB {len(db_sum)}행")
    if not diffs:
        print("  모두 일치")
    for f, items in diffs.items():
        print(f"  {f}: {len(items)}건 불일치  예) {items[:4]}")

    # 2) MMR
    cols = [("MMR6", 1), ("DMMR6", 2), ("AMMR6", 3), ("NMMR6", 4), ("SMMR6", 5)]
    mmr_diffs = collections.defaultdict(list)
    for p in players:
        name = str(p["PLAYER"]).strip()
        row = db_mmr.get(name)
        if row is None:
            mmr_diffs["DB에 없음"].append(name)
            continue
        sw, sl = num(p.get("WIN(SET)")) or 0, num(p.get("LOSE(SET)")) or 0
        if (sw, sw + sl) != (row[7], row[6]):
            mmr_diffs["세트 승/전체"].append((name, (sw, sw + sl), (row[7], row[6])))
        for f, i in cols:
            a, b = num(p.get(f)), num(row[i])
            if a is None:
                continue
            if b is None or abs(a - b) > 0.05:
                mmr_diffs[f].append((name, round(a, 2), b))
    print(f"\n[MMR] 유저 {len(players)}명")
    if not mmr_diffs:
        print("  모두 일치 (오차 0.05 이내)")
    for f, items in mmr_diffs.items():
        print(f"  {f}: {len(items)}명 불일치  예) {items[:4]}")


if __name__ == "__main__":
    main()
