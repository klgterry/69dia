// DB에서 원본 데이터를 한 번에 읽어 메모리 데이터셋으로 만든다.
// 경기 2천여 건(참가자 1.6만 행) 규모라 통째로 읽고 JS에서 계산하는 편이
// GAS 로직을 그대로 옮기기 쉽고 응답도 빠르다.

import { ensureMonthlySeason } from "./seasons.js";

const CACHE_TTL_MS = 30_000;
let cache = null; // { at, promise }

export const CLASS_ORDER = ["드", "어", "넥", "슴"];

const selectSeasons = (sql) => sql`
  select title, starts_at, ends_at, sponsor, sponsor_detail, winner, winner_detail
  from seasons order by starts_at, id`;

export async function loadDataset(sql) {
  // 이번 달 시즌이 없으면 먼저 만든다 (매달 수동으로 시즌을 추가하지 않아도 되게)
  try {
    await ensureMonthlySeason(sql, await selectSeasons(sql));
  } catch (err) {
    console.error("[seasons] 시즌 자동 생성 실패:", err);
  }

  const [seasons, players, games, coefficients, rules, daily] = await Promise.all([
    selectSeasons(sql),
    sql`
      select p.name, p.nickname, p.classes, p.base_mmr::float8 as base_mmr, p.is_active, p.created_at,
             coalesce(array_agg(a.alias order by a.sort_order, a.alias) filter (where a.alias is not null), '{}') as aliases
      from players p left join player_aliases a on a.player_id = p.id
      group by p.id order by p.id`,
    sql`
      select m.game_number::text as game_number, m.played_at, s.title as season,
             m.win_score, m.lose_score, m.submitted_by,
             json_agg(json_build_object('name', p.name, 'cls', mp.class, 'win', mp.is_winner)
                      order by mp.is_winner desc, array_position(array['드','어','넥','슴'], mp.class)) as roster
      from matches m
      join match_players mp on mp.match_id = m.id
      join players p on p.id = mp.player_id
      left join seasons s on s.id = m.season_id
      group by m.id, s.title
      order by m.played_at, m.id`,
    sql`select key, value::float8 as value from coefficients`,
    sql`select line from rules order by sort_order, id`,
    sql`
      select d.snapshot_date::text as date, p.name as player, d.rank, d.wins, s.title as season
      from daily_rank_snapshots d
      join players p on p.id = d.player_id
      join seasons s on s.id = d.season_id
      order by d.snapshot_date, s.id, d.rank`,
  ]);

  return buildDataset({ seasons, players, games, coefficients, rules, daily });
}

/** DB 행(또는 테스트용 가짜 데이터)을 계산하기 좋은 모양으로 정리한다. */
export function buildDataset({ seasons, players, games, coefficients, rules, daily }) {
  return {
    seasons: seasons.map((s) => ({
      ...s,
      starts_at: new Date(s.starts_at),
      ends_at: new Date(s.ends_at),
    })),
    players,
    games: games.map((g) => ({
      gameNumber: Number(g.game_number),
      playedAt: new Date(g.played_at),
      season: g.season ?? null,
      winScore: Number(g.win_score),
      loseScore: Number(g.lose_score),
      submittedBy: g.submitted_by ?? "",
      winners: g.roster.filter((r) => r.win).map(({ name, cls }) => ({ name, cls })),
      losers: g.roster.filter((r) => !r.win).map(({ name, cls }) => ({ name, cls })),
    })),
    coef: Object.fromEntries(coefficients.map((c) => [c.key, Number(c.value)])),
    rules: rules.map((r) => r.line),
    daily,
  };
}

/** 같은 서버 인스턴스에서 30초 동안 데이터셋을 재사용한다. 쓰기 후에는 invalidate. */
export function getDataset(sql) {
  const now = Date.now();
  if (!cache || now - cache.at > CACHE_TTL_MS) {
    const promise = loadDataset(sql).catch((err) => {
      cache = null;
      throw err;
    });
    cache = { at: now, promise };
  }
  return cache.promise;
}

export function invalidateDataset() {
  cache = null;
}
