import { describe, it, expect } from "vitest";
import { buildDataset } from "./dataset.js";
import { runBotAction } from "./writeActions.js";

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

// 검증에서 걸리는 요청은 DB를 건드리면 안 된다.
const noSql = new Proxy(() => {}, { apply() { throw new Error("DB 호출 금지"); }, get() { throw new Error("DB 호출 금지"); } });
const run = (params) => runBotAction(noSql, fixture(), params, async () => fixture());
const W = ["가", "나", "다", "라"];
const L = ["마", "바", "사", "아"];

describe("runBotAction", () => {
  it("getRecentMatches는 최근 5경기를 시트 형식으로 돌려준다", async () => {
    const r = await run({ action: "getRecentMatches" });
    expect(r.matches).toHaveLength(3);
    expect(r.matches[2]).toEqual({
      game_number: "3", timestamp: "26/12/03 21:00",
      winners: "마(드), 바(어), 사(넥), 아(슴)", losers: "가(드), 나(어), 다(넥), 라(슴)",
    });
  });

  it("getMatch: 없는 경기는 에러", async () => {
    expect(await run({ action: "getMatch", game_number: "999" })).toEqual({ error: "경기 기록이 존재하지 않습니다." });
  });

  it("registerResult 검증", async () => {
    const base = { action: "registerResult", game_number: "100", winners: W, losers: L, win_score: 4, lose_score: 2 };
    expect((await run({ ...base, winners: W.slice(0, 3) })).error).toMatch("4명");
    expect((await run({ ...base, losers: ["가", "바", "사", "아"] })).error).toMatch("두 번");
    expect((await run({ ...base, win_score: 2, lose_score: 4 })).error).toMatch("점수");
    expect((await run({ ...base, game_number: "2" })).error).toMatch("이미 등록된");
    expect((await run({ ...base, losers: ["마", "바", "사", "없음"] })).error).toBe("등록되지 않은 유저: 없음");
  });

  it("모르는 액션은 Invalid request", async () => {
    expect(await run({ action: "dropEverything" })).toEqual({ error: "Invalid request" });
  });
});
