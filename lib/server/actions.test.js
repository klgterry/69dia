import { describe, it, expect } from "vitest";
import { buildDataset } from "./dataset.js";
import { readActions, getPlayersInfo, lastWeekWindow, startOfTodayKst } from "./actions.js";

const kst = (s) => new Date(`${s}+09:00`);
const team = (names) => names.map((name, i) => ({ name, cls: ["드", "어", "넥", "슴"][i] }));
const roster = (w, l) => [
  ...team(w).map((p) => ({ ...p, win: true })),
  ...team(l).map((p) => ({ ...p, win: false })),
];

function fixture() {
  const A = ["가", "나", "다", "라"];
  const B = ["마", "바", "사", "아"];
  const players = [...A, ...B].map((name) => ({
    name, nickname: `${name}별명`, classes: ["드", "어", "넥", "슴"], base_mmr: 5, is_active: true, aliases: [],
  }));
  const games = [
    { game_number: "1", played_at: kst("2026-12-02T20:00:00"), season: "12월", win_score: 4, lose_score: 2, roster: roster(A, B) },
    { game_number: "2", played_at: kst("2026-12-02T21:00:00"), season: "12월", win_score: 4, lose_score: 3, roster: roster(A, B) },
    { game_number: "3", played_at: kst("2026-12-03T21:00:00"), season: "12월", win_score: 4, lose_score: 0, roster: roster(B, A) },
  ];
  return buildDataset({
    seasons: [{ title: "12월", starts_at: kst("2026-12-01T05:00:00"), ends_at: kst("2027-01-01T04:00:00") }],
    players,
    games,
    coefficients: [
      { key: "MMR#1", value: 5 }, { key: "MMR#2", value: 8 }, { key: "MMR#3", value: 60 },
      { key: "MMR#4", value: 16 }, { key: "MMR#5", value: 65 },
    ],
    rules: [{ line: "[공통]" }, { line: "- 규칙" }],
    daily: [],
  });
}

describe("readActions", () => {
  it("시즌 요약: 승수·클래스별 승수·공동순위", () => {
    const rows = readActions.getUserSummary(fixture(), {});
    const ga = rows.find((r) => r.PLAYER === "가");
    const ma = rows.find((r) => r.PLAYER === "마");
    expect(ga).toMatchObject({ SEASON: "12월", NICKNAME: "가별명", TOTAL_WINS: 2, TOTAL_RANK: 1, D_WINS: 2, D_RANK: 1 });
    expect(ma).toMatchObject({ TOTAL_WINS: 1, TOTAL_RANK: 5, D_WINS: 1 });
    expect(ga.RATING_5PT).toBe("-"); // 5판 이하
    expect(ga.ROUND_WIN).toBe(8);
    expect(ga.ROUND_LOSE).toBe(9);
    expect(ga.RECENT_GAME_1_DATE.toISOString()).toBe("2026-12-03T12:00:00.000Z");
  });

  it("상대 전적: 시즌별 + ALL, 필터", () => {
    const rows = readActions.getHeadToHead(fixture(), { playerA: "가", playerB: "마", season: "ALL" });
    expect(rows).toEqual([
      { SEASON: "12월", A: "가", B: "마", A_WINS: 2, B_WINS: 1, TOTAL: 3, A_WINRATE: 0.67 },
      { SEASON: "ALL", A: "가", B: "마", A_WINS: 2, B_WINS: 1, TOTAL: 3, A_WINRATE: 0.67 },
    ]);
  });

  it("듀오 통계: 승리 클래스 조합과 승률", () => {
    const rows = readActions.getUserDuoStats(fixture(), {});
    const duo = rows.find((r) => r.SEASON === "ALL" && r.PLAYER1 === "가" && r.PLAYER2 === "나");
    expect(duo).toMatchObject({ WINS: 2, LOSE: 1, TOTAL: 3, WIN_CLASS_LIST: "드/어, 드/어", WINRATE_RANK: "" });
  });

  it("규칙: 줄마다 category", () => {
    expect(readActions.getRules(fixture(), {})).toEqual([{ category: "[공통]" }, { category: "- 규칙" }]);
  });

  it("주간 랭킹은 지난주 월요일 02시(KST)부터 7일", () => {
    const { start, end } = lastWeekWindow(kst("2026-12-09T12:00:00")); // 수요일
    expect(start.toISOString()).toBe("2026-11-29T17:00:00.000Z"); // 11/30(월) 02:00 KST
    expect(end.toISOString()).toBe("2026-12-06T17:00:00.000Z");
    const rank = readActions.getWeeklyRanking(fixture(), {}, kst("2026-12-09T12:00:00"));
    expect(rank[0]).toEqual({ PLAYER: "가", WINS: 2 });
  });

  it("오늘 0시(KST)", () => {
    expect(startOfTodayKst(kst("2026-12-20T23:30:00")).toISOString()).toBe("2026-12-19T15:00:00.000Z");
  });
});

describe("getPlayersInfo (MMR)", () => {
  it("5판 이하면 기본 MMR만", () => {
    const res = getPlayersInfo(fixture(), ["가", "없는사람"]);
    expect(res.players).toEqual([
      { username: "가", mmr: 5, class: "드, 어, 넥, 슴", mmrD: 5, mmrA: 5, mmrN: 5, mmrS: 5 },
    ]);
  });

  it("등록된 유저가 없으면 에러", () => {
    expect(getPlayersInfo(fixture(), ["없는사람"])).toEqual({ error: "유저 데이터를 찾을 수 없습니다." });
  });

  it("6판 이상이면 GAS updateMMR 공식", () => {
    const ds = fixture();
    // 같은 경기 3개를 더 붙여 6판으로 만든다
    const extra = ds.games.map((g, i) => ({ ...g, gameNumber: 10 + i, playedAt: new Date(g.playedAt.getTime() + 864e5) }));
    ds.games.push(...extra);
    const ga = getPlayersInfo(ds, ["가"]).players[0];
    // 4승 2패, 라운드 16:18, 최근10 세트승률 66.67, 라운드승률 평균 (66.67+57.14+0)*2/6
    const setRate = 66.67;
    const roundRate = Number((((4 / 6) * 100 + (4 / 7) * 100 + 0) / 3).toFixed(2));
    const expected = 5 + setRate * 0.08 + (4 / 6) * 60 + roundRate * 0.16 + (16 / 34) * 65;
    expect(ga.mmr).toBeCloseTo(Number(expected.toFixed(2)), 2);
  });
});
