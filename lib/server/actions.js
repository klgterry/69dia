// GAS(Code.gs)의 읽기 액션을 DB 데이터셋 위에서 그대로 다시 구현한다.
// 응답 모양(키 이름, 정렬, 빈 값 "" 처리, 날짜 직렬화)을 GAS와 맞추는 것이 목표라
// 일부 어색한 동작(예: getAwardData의 고정 시즌)도 일부러 그대로 옮겼다.
//
// 날짜: GAS는 Date를 JSON으로 보낼 때 UTC ISO 문자열이 된다. 시트에 "yyyy-MM-dd HH:mm"
// 문자열로 쓴 값은 분 단위로 잘린 Date가 되므로 minute()으로 똑같이 자른다.

import { CLASS_ORDER } from "./dataset.js";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const CLASS_KEYS = { 드: "D", 어: "A", 넥: "N", 슴: "S" };

const minute = (d) => new Date(Math.floor(d.getTime() / 60000) * 60000);
const round1 = (n) => Math.round(n * 10) / 10;
const round2 = (n) => Math.round(n * 100) / 100;
const koCompare = (a, b) => String(a).localeCompare(String(b), "ko");
const codeCompare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** 공동순위(1,1,3) 부여. arr는 이미 정렬된 상태여야 한다. */
function assignRank(arr, valueOf, key = "rank") {
  let rank = 1;
  for (let i = 0; i < arr.length; i++) {
    arr[i][key] = i > 0 && valueOf(arr[i]) === valueOf(arr[i - 1]) ? arr[i - 1][key] : rank;
    rank++;
  }
  return arr;
}

/** 시즌 시작~끝(포함) 범위로 시즌 제목 찾기 (GAS findSeasonTitle_ 와 동일) */
function seasonByRange(ds, date) {
  for (const s of ds.seasons) {
    if (date >= s.starts_at && date <= s.ends_at) return s.title;
  }
  return null;
}

/** 지난주 월요일 02:00(KST) ~ 이번주 월요일 02:00 (GAS getMonday2AM(1)) */
export function lastWeekWindow(now = new Date()) {
  const kst = new Date(now.getTime() + KST_OFFSET_MS); // UTC 필드를 KST 벽시계로 사용
  const diff = (kst.getUTCDay() + 6) % 7;
  const mondayKst = Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate() - diff - 7, 2);
  const start = new Date(mondayKst - KST_OFFSET_MS);
  return { start, end: new Date(start.getTime() + 7 * DAY_MS) };
}

/** 오늘 0시(KST). 이전 순위(PrevRank) 기준 시각으로 쓴다. */
export function startOfTodayKst(now = new Date()) {
  const kst = new Date(now.getTime() + KST_OFFSET_MS);
  return new Date(Date.UTC(kst.getUTCFullYear(), kst.getUTCMonth(), kst.getUTCDate()) - KST_OFFSET_MS);
}

// ---------------------------------------------------------------------------
// 파생 테이블 (데이터셋마다 한 번만 계산)
// ---------------------------------------------------------------------------

const memo = new WeakMap();
function derived(ds, key, build) {
  let m = memo.get(ds);
  if (!m) memo.set(ds, (m = new Map()));
  if (!m.has(key)) m.set(key, build());
  return m.get(key);
}

const activePlayers = (ds) => ds.players.filter((p) => p.is_active);
const nicknameOf = (ds) =>
  derived(ds, "nick", () => Object.fromEntries(ds.players.map((p) => [p.name, p.nickname ?? (p.aliases || []).join(",")])));

/** History 시트와 같은 참가자 단위 행: 승리팀(드어넥슴) → 패배팀 순 */
function historyRows(ds) {
  return derived(ds, "history", () => {
    const rows = [];
    for (const g of ds.games) {
      for (const [list, win] of [[g.winners, true], [g.losers, false]]) {
        for (const p of list) {
          rows.push({
            game: g,
            player: p.name,
            cls: p.cls,
            win,
            roundWin: win ? g.winScore : g.loseScore,
            roundLose: win ? g.loseScore : g.winScore,
          });
        }
      }
    }
    return rows;
  });
}

/** UserSummary 탭 (GAS updateUserSummary). games를 넘기면 그 경기들만으로 계산 */
function buildUserSummary(ds, rows) {
  const nick = nicknameOf(ds);
  const bySeason = new Map();
  for (const r of rows) {
    const season = r.game.season ?? "시즌없음";
    if (!bySeason.has(season)) bySeason.set(season, []);
    bySeason.get(season).push(r);
  }

  const out = [];
  for (const [season, list] of bySeason) {
    const users = new Map();
    for (const r of list) {
      if (!users.has(r.player)) {
        users.set(r.player, {
          NICKNAME: nick[r.player] || "",
          TOTAL_WINS: 0, D_WINS: 0, A_WINS: 0, N_WINS: 0, S_WINS: 0,
          recent: [], sets: 0, rw: 0, rl: 0,
        });
      }
      const u = users.get(r.player);
      u.recent.push({ date: r.game.playedAt, cls: r.cls });
      u.sets++;
      u.rw += r.roundWin;
      u.rl += r.roundLose;
      if (r.win) {
        u.TOTAL_WINS++;
        u[`${CLASS_KEYS[r.cls]}_WINS`]++;
      }
    }

    const ranks = {};
    for (const key of ["TOTAL_WINS", "D_WINS", "A_WINS", "N_WINS", "S_WINS"]) {
      const arr = [...users.entries()]
        .filter(([, u]) => u[key] > 0)
        .sort((a, b) => b[1][key] - a[1][key])
        .map(([name, u]) => ({ name, v: u[key] }));
      assignRank(arr, (x) => x.v);
      ranks[key] = Object.fromEntries(arr.map((x) => [x.name, x.rank]));
    }

    for (const [player, u] of users) {
      const recent = [...u.recent].sort((a, b) => b.date - a.date).slice(0, 5);
      const row = {
        SEASON: season,
        PLAYER: player,
        NICKNAME: u.NICKNAME,
        TOTAL_WINS: u.TOTAL_WINS,
        TOTAL_RANK: ranks.TOTAL_WINS[player] || "",
        D_WINS: u.D_WINS, D_RANK: ranks.D_WINS[player] || "",
        A_WINS: u.A_WINS, A_RANK: ranks.A_WINS[player] || "",
        N_WINS: u.N_WINS, N_RANK: ranks.N_WINS[player] || "",
        S_WINS: u.S_WINS, S_RANK: ranks.S_WINS[player] || "",
      };
      for (let i = 0; i < 5; i++) {
        row[`RECENT_GAME_${i + 1}_DATE`] = recent[i] ? minute(recent[i].date) : "";
        row[`RECENT_GAME_${i + 1}_CLASS`] = recent[i] ? recent[i].cls : "";
      }
      const denom = u.rw + u.rl;
      if (u.sets <= 5 || denom <= 0) {
        row.RATING_5PT = "-";
        row.ROUND_RATE = "-";
      } else {
        const pct = (u.rw / denom) * 100;
        row.RATING_5PT = Math.min(5.0, round1(pct * 0.092));
        row.ROUND_RATE = round1(pct);
      }
      row.ROUND_WIN = u.rw;
      row.ROUND_LOSE = u.rl;
      out.push(row);
    }
  }
  return out;
}

const userSummary = (ds) => derived(ds, "summary", () => buildUserSummary(ds, historyRows(ds)));

/** RecentGames 탭 (GAS updateUserRecent): 시즌 범위 순서대로 History 행을 나열 */
function recentGames(ds) {
  return derived(ds, "recent", () => {
    const out = [];
    const rows = historyRows(ds);
    for (const s of ds.seasons) {
      for (const r of rows) {
        const t = r.game.playedAt;
        if (t >= s.starts_at && t <= s.ends_at) {
          out.push({
            SEASON: s.title,
            PLAYER: r.player,
            DATETIME: minute(t),
            CLASS_USED: r.cls,
            RESULT: r.win ? "WIN" : "LOSS",
          });
        }
      }
    }
    return out;
  });
}

/** 유저별 전체 기간 누적 통계 (Players 탭의 세트/라운드/최근10경기 열) */
function playerStats(ds) {
  return derived(ds, "pstats", () => {
    const blank = () => ({ setWin: 0, setLose: 0, roundWin: 0, roundLose: 0, last10: [], last10Round: [] });
    const stats = new Map();
    const get = (name) => {
      if (!stats.has(name)) {
        stats.set(name, { all: blank(), D: blank(), A: blank(), N: blank(), S: blank() });
      }
      return stats.get(name);
    };
    for (const g of ds.games) {
      const total = g.winScore + g.loseScore;
      for (const [list, win] of [[g.winners, true], [g.losers, false]]) {
        for (const p of list) {
          const s = get(p.name);
          for (const b of [s.all, s[CLASS_KEYS[p.cls]]]) {
            if (win) b.setWin++;
            else b.setLose++;
            b.roundWin += win ? g.winScore : g.loseScore;
            b.roundLose += win ? g.loseScore : g.winScore;
            b.last10.push(win ? 1 : 0);
            b.last10Round.push(((win ? g.winScore : g.loseScore) / total) * 100);
            if (b.last10.length > 10) b.last10.shift();
            if (b.last10Round.length > 10) b.last10Round.shift();
          }
        }
      }
    }
    return stats;
  });
}

const avg = (arr) => (arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0);
const toFixedNum = (n) => Number(n.toFixed(2));

/** GAS updateMMR / updateClassMMR 공식 */
export function computeMmr(ds, name) {
  const p = ds.players.find((x) => x.name === name);
  const base = Number(p?.base_mmr) || Number(ds.coef["MMR#1"]) || 0;
  const c = (k) => Number(ds.coef[k]) || 0;
  const s = playerStats(ds).get(name);
  if (!s) return { mmr: base, D: base, A: base, N: base, S: base };

  const all = s.all;
  const totalGames = all.setWin + all.setLose;
  const totalRounds = all.roundWin + all.roundLose;
  const setRate = (b) => toFixedNum(b.last10.length ? (b.last10.filter((x) => x === 1).length / b.last10.length) * 100 : 0);
  const roundRate = (b) => toFixedNum(avg(b.last10Round));

  const on = totalGames > 5;
  const mmr =
    base +
    (on ? setRate(all) * 0.01 * c("MMR#2") : 0) +
    (on ? (all.setWin / totalGames) * 100 * 0.01 * c("MMR#3") : 0) +
    (on ? roundRate(all) * 0.01 * c("MMR#4") : 0) +
    (on ? (all.roundWin / totalRounds) * 100 * 0.01 * c("MMR#5") : 0);

  const out = { mmr: toFixedNum(mmr) };
  for (const k of ["D", "A", "N", "S"]) {
    const b = s[k];
    const games = b.setWin + b.setLose;
    const rounds = b.roundWin + b.roundLose;
    out[k] =
      base +
      (on ? setRate(b) * 0.01 * c("MMR#2") : 0) +
      (on && games > 0 ? (b.setWin / games) * 100 * 0.01 * c("MMR#3") : 0) +
      (on ? roundRate(b) * 0.01 * c("MMR#4") : 0) +
      (on && rounds > 0 ? (b.roundWin / rounds) * 100 * 0.01 * c("MMR#5") : 0);
  }
  return out;
}

/** HeadToHead / HeadToHeadClass 탭 (GAS buildHeadToHeadFromResults) */
function headToHead(ds) {
  return derived(ds, "h2h", () => {
    const pair = new Map();
    const cls = new Map();
    const bump = (map, key, init, field) => {
      const rec = map.get(key) || init();
      rec[field] += 1;
      map.set(key, rec);
    };
    for (const g of ds.games) {
      const season = seasonByRange(ds, g.playedAt) || "ALL";
      const seasons = season !== "ALL" ? [season, "ALL"] : ["ALL"];
      for (const W of g.winners) {
        for (const L of g.losers) {
          for (const s of seasons) {
            bump(pair, `${s}|${W.name}|${L.name}`, () => ({ s, A: W.name, B: L.name, Aw: 0, Bw: 0 }), "Aw");
            bump(pair, `${s}|${L.name}|${W.name}`, () => ({ s, A: L.name, B: W.name, Aw: 0, Bw: 0 }), "Bw");
            bump(cls, `${s}|${W.name}|${L.name}|${W.cls}|${L.cls}`,
              () => ({ s, A: W.name, B: L.name, Ac: W.cls, Bc: L.cls, Aw: 0, Bw: 0 }), "Aw");
            bump(cls, `${s}|${L.name}|${W.name}|${L.cls}|${W.cls}`,
              () => ({ s, A: L.name, B: W.name, Ac: L.cls, Bc: W.cls, Aw: 0, Bw: 0 }), "Bw");
          }
        }
      }
    }
    const sortBy = (...keys) => (a, b) => {
      for (const k of keys) {
        const c = codeCompare(a[k], b[k]);
        if (c) return c;
      }
      return 0;
    };
    const h2h = [...pair.values()]
      .map((v) => {
        const total = v.Aw + v.Bw;
        return { SEASON: v.s, A: v.A, B: v.B, A_WINS: v.Aw, B_WINS: v.Bw, TOTAL: total, A_WINRATE: total ? round2(v.Aw / total) : 0 };
      })
      .sort(sortBy("SEASON", "A", "B"));
    const h2hClass = [...cls.values()]
      .map((v) => {
        const total = v.Aw + v.Bw;
        return {
          SEASON: v.s, A: v.A, B: v.B, A_CLASS: v.Ac, B_CLASS: v.Bc,
          A_WINS: v.Aw, B_WINS: v.Bw, TOTAL: total, A_WINRATE: total ? round2(v.Aw / total) : 0,
        };
      })
      .sort(sortBy("SEASON", "A", "B", "A_CLASS", "B_CLASS"));
    return { h2h, h2hClass };
  });
}

function filterH2H(rows, { playerA, playerB, season, limit }) {
  const result = rows.filter(
    (r) =>
      (!playerA || r.A === playerA) &&
      (!playerB || r.B === playerB) &&
      (!season || season === "ALL" || r.SEASON === season)
  );
  return Number(limit) > 0 ? result.slice(0, Number(limit)) : result;
}

/** DuoStats 탭 (GAS updateUserDuo). 10승 이상 재계산이 같은 객체를 덮어쓰는 부분까지 그대로 옮김 */
function duoStats(ds) {
  return derived(ds, "duo", () => {
    const addGame = (map, g) => {
      const winners = g.winners;
      for (let i = 0; i < winners.length; i++) {
        for (let j = i + 1; j < winners.length; j++) {
          const [A, B] = [winners[i], winners[j]].sort((x, y) => koCompare(x.name, y.name));
          const key = `${A.name}||${B.name}`;
          if (!map[key]) map[key] = { PLAYER1: A.name, PLAYER2: B.name, WINS: 0, LOSE: 0, CLASS_LIST: [] };
          map[key].WINS++;
          map[key].CLASS_LIST.push(`${A.cls}/${B.cls}`);
        }
      }
      const losers = g.losers;
      for (let i = 0; i < losers.length; i++) {
        for (let j = i + 1; j < losers.length; j++) {
          const [a, b] = [losers[i].name, losers[j].name].sort(koCompare);
          const key = `${a}||${b}`;
          if (!map[key]) map[key] = { PLAYER1: a, PLAYER2: b, WINS: 0, LOSE: 0, CLASS_LIST: [] };
          map[key].LOSE++;
        }
      }
    };

    const bySeason = {};
    for (const s of ds.seasons) {
      bySeason[s.title] = bySeason[s.title] || {};
      for (const g of ds.games) {
        if (g.playedAt >= s.starts_at && g.playedAt <= s.ends_at) addGame(bySeason[s.title], g);
      }
    }
    bySeason.ALL = {};
    for (const g of ds.games) addGame(bySeason.ALL, g);

    const calcRanks = (pairs) => {
      pairs.sort((a, b) =>
        b.WINS === a.WINS ? koCompare(`${a.PLAYER1}${a.PLAYER2}`, `${b.PLAYER1}${b.PLAYER2}`) : b.WINS - a.WINS
      );
      assignRank(pairs, (p) => p.WINS, "DUO_RANK");
      for (const p of pairs) {
        p.TOTAL = p.WINS + p.LOSE;
        p.WINRATE = p.TOTAL > 0 ? p.WINS / p.TOTAL : 0;
      }
      const valid = pairs.filter((p) => p.TOTAL >= 5).sort((a, b) => b.WINRATE - a.WINRATE);
      assignRank(valid, (p) => p.WINRATE, "WINRATE_RANK");
      for (const p of pairs) if (!p.WINRATE_RANK) p.WINRATE_RANK = "";
      return pairs;
    };

    const all = [];
    const tenWins = [];
    const toRow = (season, p) => ({
      SEASON: season, PLAYER1: p.PLAYER1, PLAYER2: p.PLAYER2, WINS: p.WINS, DUO_RANK: p.DUO_RANK,
      LOSE: p.LOSE, TOTAL: p.TOTAL, WINRATE: p.WINRATE, WINRATE_RANK: p.WINRATE_RANK,
      WIN_CLASS_LIST: p.CLASS_LIST.join(", "),
    });
    for (const [season, map] of Object.entries(bySeason)) {
      const values = Object.values(map).filter((p) => p.WINS + p.LOSE > 0);
      const pairsAll = calcRanks(values);
      const pairs10 = calcRanks(values.filter((p) => p.WINS >= 10));
      all.push(...pairsAll.map((p) => toRow(season, p)));
      tenWins.push(...pairs10.map((p) => toRow(season, p)));
    }
    return { all, tenWins };
  });
}

/** 최대 연승 계산 (games는 날짜순 정렬 전) */
function maxStreak(games) {
  const sorted = [...games].sort((a, b) => a.date - b.date);
  let cur = 0;
  let max = 0;
  for (const g of sorted) {
    if (g.result === "WIN") {
      cur++;
      max = Math.max(max, cur);
    } else {
      cur = 0;
    }
  }
  return max;
}

function groupByPlayer(rows) {
  const map = new Map();
  for (const r of rows) {
    if (!map.has(r.PLAYER)) map.set(r.PLAYER, []);
    map.get(r.PLAYER).push({ date: r.DATETIME, result: r.RESULT });
  }
  return map;
}

function lastWeekRows(ds, now) {
  const { start, end } = lastWeekWindow(now);
  return recentGames(ds).filter((r) => r.DATETIME >= start && r.DATETIME < end);
}

/**
 * DailySnapshot 탭 (GAS updateDailySnapshot): 시즌별로 경기가 있던 날(KST)마다
 * 그날까지의 누적 승수 순위를 그날 경기한 유저에 대해서만 기록한다.
 */
export function dailySnapshot(ds) {
  return derived(ds, "daily", () => {
    const out = [];
    const winners = new Map(ds.games.map((g) => [g, new Set(g.winners.map((p) => p.name))]));
    const kstDay = (d) => {
      const k = new Date(d.getTime() + KST_OFFSET_MS);
      return Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - KST_OFFSET_MS;
    };
    for (const s of ds.seasons) {
      const rows = historyRows(ds).filter((r) => r.game.playedAt >= s.starts_at && r.game.playedAt <= s.ends_at);
      if (!rows.length) continue;
      const days = [...new Set(rows.map((r) => kstDay(r.game.playedAt)))].sort((a, b) => a - b);
      const wins = new Map();
      for (const day of days) {
        const today = rows.filter((r) => kstDay(r.game.playedAt) === day);
        for (const r of today) {
          if (!wins.has(r.player)) wins.set(r.player, 0);
          if (winners.get(r.game).has(r.player)) wins.set(r.player, wins.get(r.player) + 1);
        }
        const ranked = [...wins].map(([player, w]) => ({ player, w })).sort((a, b) => b.w - a.w);
        assignRank(ranked, (x) => x.w);
        const rankOf = new Map(ranked.map((x) => [x.player, x.rank]));
        for (const player of new Set(today.map((r) => r.player))) {
          out.push({ DATE: new Date(day), PLAYER: player, RANK: rankOf.get(player), WINS: wins.get(player), SEASON: s.title });
        }
      }
    }
    return out;
  });
}

// ---------------------------------------------------------------------------
// 액션 (GET 파라미터: username, season, playerA, playerB, limit, sheet)
// ---------------------------------------------------------------------------

const seasonRow = (s) => ({
  TITLE: s.title,
  START_TIME: s.starts_at,
  END_TIME: s.ends_at,
  SPONSOR: s.sponsor ?? "",
  SPONSOR_DETAIL: s.sponsor_detail ?? "",
  WINNER: s.winner ?? "",
  WINNER_DETAIL: s.winner_detail ?? "",
});

function allTimeClassWins(ds) {
  const stats = playerStats(ds);
  return activePlayers(ds).map((p) => {
    const s = stats.get(p.name);
    return {
      username: p.name,
      druidWins: s ? s.D.setWin : 0,
      oracleWins: s ? s.A.setWin : 0,
      necroWins: s ? s.N.setWin : 0,
      summonerWins: s ? s.S.setWin : 0,
    };
  });
}

export const readActions = {
  getSeasonList: (ds) => ds.seasons.map(seasonRow),

  getUserSummary: (ds) => userSummary(ds),

  getCurrentSeasonSummary: (ds) => {
    const rows = userSummary(ds);
    const latest = rows.length ? rows[rows.length - 1].SEASON : null;
    return rows.filter((r) => r.SEASON === latest);
  },

  getSeasonPrevRank: (ds, _params, now) => {
    const cutoff = startOfTodayKst(now);
    const rows = buildUserSummary(ds, historyRows(ds).filter((r) => r.game.playedAt < cutoff));
    return rows
      .filter((r) => r.TOTAL_RANK !== "")
      .map((r) => ({
        SEASON: r.SEASON, PLAYER: r.PLAYER, PrevRank: r.TOTAL_RANK,
        D_PREV_RANK: r.D_RANK || "", A_PREV_RANK: r.A_RANK || "",
        N_PREV_RANK: r.N_RANK || "", S_PREV_RANK: r.S_RANK || "",
      }));
  },

  getLeaderboard: (ds) => {
    const players = allTimeClassWins(ds).map((p) => ({
      ...p,
      wins: p.druidWins + p.oracleWins + p.necroWins + p.summonerWins,
    }));
    players.sort((a, b) => (b.wins === a.wins ? koCompare(a.username, b.username) : b.wins - a.wins));
    assignRank(players, (p) => p.wins);
    for (const [key, rankKey] of [
      ["druidWins", "druidRank"], ["oracleWins", "oracleRank"],
      ["necroWins", "necroRank"], ["summonerWins", "summonerRank"],
    ]) {
      players.sort((a, b) => b[key] - a[key]);
      assignRank(players, (p) => p[key], rankKey);
    }
    return { players };
  },

  getAllSeasonsRanking: (ds) => {
    const players = allTimeClassWins(ds).map((p) => ({
      username: p.username,
      wins: p.druidWins + p.oracleWins + p.necroWins + p.summonerWins,
    }));
    players.sort((a, b) => b.wins - a.wins);
    return assignRank(players.slice(0, 15), (p) => p.wins);
  },

  getFavoriteCandidates: (ds) => {
    const rows = userSummary(ds);
    const seasons = [...new Set(rows.map((r) => r.SEASON))];
    const latest = seasons[seasons.length - 1];
    const prev = seasons[seasons.length - 2];
    const map = new Map();
    for (const r of rows) {
      if (r.SEASON !== latest && r.SEASON !== prev) continue;
      const key = `${r.PLAYER}|${r.NICKNAME}`;
      const e = map.get(key) || { player: r.PLAYER, wins: 0 };
      e.wins += Number(r.TOTAL_WINS) || 0;
      map.set(key, e);
    }
    return [...map.values()].sort((a, b) => b.wins - a.wins).slice(0, 35).map((p) => p.player);
  },

  getGameHistory: (ds) => {
    const games = ds.games.map((g) => ({
      gameId: g.gameNumber,
      winningPlayers: g.winners.map((p) => ({ username: p.name, class: p.cls })),
      losingPlayers: g.losers.map((p) => ({ username: p.name, class: p.cls })),
    }));
    games.sort((a, b) => b.gameId - a.gameId);
    return { games };
  },

  getHistoryGames: (ds) => {
    const games = historyRows(ds).map((r) => ({
      gameId: r.game.gameNumber,
      season: r.game.season || "시즌없음",
      username: r.player,
      result: r.win ? "WIN" : "LOSE",
      class: r.cls,
      date: r.game.playedAt,
    }));
    games.sort((a, b) => b.gameId - a.gameId);
    return { games };
  },

  getFilteredUsers: (ds) => {
    const stats = playerStats(ds);
    const users = activePlayers(ds)
      .map((p) => {
        const s = stats.get(p.name)?.all;
        return { username: p.name, wins: s ? s.setWin : 0, games: s ? s.setWin + s.setLose : 0 };
      })
      .filter((u) => u.games >= 5)
      .sort((a, b) => b.wins - a.wins);
    return { users: users.map((u) => u.username) };
  },

  getUsersAndAliases: (ds) => {
    const players = activePlayers(ds);
    const aliases = {};
    for (const p of players) if (p.aliases?.length) aliases[p.name] = p.aliases;
    return { users: players.map((p) => p.name), aliases };
  },

  getRules: (ds) => ds.rules.map((line) => ({ category: line })),

  getHeadToHead: (ds, params) => filterH2H(headToHead(ds).h2h, params),

  getHeadToHeadClass: (ds, params) => filterH2H(headToHead(ds).h2hClass, params),

  getUserDuoStats: (ds, params) =>
    params.sheet === "DuoStats_10Wins" ? duoStats(ds).tenWins : duoStats(ds).all,

  getRecentGames: (ds) => recentGames(ds),

  getWeeklyRanking: (ds, _params, now) => {
    const map = new Map();
    for (const r of lastWeekRows(ds, now)) {
      if (r.RESULT === "WIN") map.set(r.PLAYER, (map.get(r.PLAYER) || 0) + 1);
    }
    return [...map].map(([PLAYER, WINS]) => ({ PLAYER, WINS })).sort((a, b) => b.WINS - a.WINS);
  },

  getWeeklyWinStreakRanking: (ds, _params, now) => {
    const list = [];
    for (const [PLAYER, games] of groupByPlayer(lastWeekRows(ds, now))) {
      const STREAK = maxStreak(games);
      if (STREAK > 0) list.push({ PLAYER, STREAK });
    }
    return list.sort((a, b) => b.STREAK - a.STREAK);
  },

  getWeeklyDuoRanking: (ds, _params, now) => {
    const byTime = new Map();
    for (const r of lastWeekRows(ds, now)) {
      if (r.RESULT !== "WIN") continue;
      const key = r.DATETIME.toISOString();
      if (!byTime.has(key)) byTime.set(key, []);
      byTime.get(key).push(r.PLAYER);
    }
    const duo = new Map();
    for (const winners of byTime.values()) {
      for (let i = 0; i < winners.length; i++) {
        for (let j = i + 1; j < winners.length; j++) {
          const [a, b] = [winners[i], winners[j]].sort();
          const key = `${a} & ${b}`;
          duo.set(key, (duo.get(key) || 0) + 1);
        }
      }
    }
    return [...duo].map(([DUO, WINS]) => ({ DUO, WINS })).sort((a, b) => b.WINS - a.WINS);
  },

  getAllSeasonsStreakRanking: (ds) => {
    const list = [];
    for (const [PLAYER, games] of groupByPlayer(recentGames(ds))) {
      const STREAK = maxStreak(games);
      if (STREAK > 0) list.push({ PLAYER, STREAK });
    }
    list.sort((a, b) => b.STREAK - a.STREAK || koCompare(a.PLAYER, b.PLAYER));
    assignRank(list, (p) => p.STREAK);
    return list.slice(0, 15);
  },

  getUserRecentRankTrend: (ds, params) => {
    const name = params.username || "";
    return dailySnapshot(ds)
      .filter((d) => d.PLAYER === name)
      .sort((a, b) => b.DATE - a.DATE)
      .slice(0, 5)
      .map((d) => ({ DATE: d.DATE, RANK: d.RANK, WINS: d.WINS }));
  },

  getUserWinClassDistribution: (ds, params) => {
    const name = (params.username || "").trim().toLowerCase();
    const counts = new Map();
    recentGames(ds)
      .filter((r) => String(r.PLAYER).trim().toLowerCase() === name)
      .sort((a, b) => b.DATETIME - a.DATETIME)
      .slice(0, 50)
      .filter((r) => r.RESULT === "WIN")
      .forEach((r) => counts.set(r.CLASS_USED, (counts.get(r.CLASS_USED) || 0) + 1));
    return [...counts].map(([CLASS, WINS]) => ({ CLASS, WINS }));
  },

  // GAS는 시즌을 '26. 6월 시즌'으로 고정해 두었다. 화면이 같게 보이도록 기본값만 유지하고 season 파라미터를 받는다.
  getAwardData: (ds, params) => {
    const seasonName = params.season || "26. 6월 시즌";
    const rows = userSummary(ds).filter((r) => r.SEASON === seasonName);
    if (!rows.length) return { season: seasonName, top3: [], classKings: [] };
    const top3 = [...rows]
      .sort((a, b) => b.TOTAL_WINS - a.TOTAL_WINS)
      .slice(0, 3)
      .map((r) => ({ name: r.PLAYER, wins: r.TOTAL_WINS }));
    const classKings = [["드루", "D_WINS"], ["어쌔", "A_WINS"], ["네크", "N_WINS"], ["슴딘", "S_WINS"]].map(
      ([className, key]) => {
        let name = "";
        let max = -1;
        for (const r of rows) {
          const w = Number(r[key] || 0);
          if (w > max) {
            max = w;
            name = r.PLAYER;
          }
        }
        return { class: className, name, wins: max };
      }
    );
    return { season: seasonName, top3, classKings };
  },

  getPrizeData: (ds, _params, now) => {
    const year = (now || new Date()).getFullYear();
    return ds.seasons.map((s) => ({
      year,
      season: s.title,
      sponsor: s.sponsor || "",
      sponsor_detail: s.sponsor_detail || "",
      winner: s.winner || "",
      winner_detail: s.winner_detail || "",
    }));
  },

  getPlayerScores: (ds) => {
    const score = (mmr) => {
      if (!Number.isFinite(mmr) || Math.abs(mmr - 5) < 1e-9) return null;
      return Math.min(10.0, round1(mmr * 0.1));
    };
    return {
      players: activePlayers(ds).map((p) => {
        const m = computeMmr(ds, p.name);
        return {
          PLAYER: p.name,
          D_SCORE_10: score(m.D), A_SCORE_10: score(m.A),
          N_SCORE_10: score(m.N), S_SCORE_10: score(m.S),
        };
      }),
    };
  },

  getUserList: (ds) => {
    const stats = playerStats(ds);
    const latest = new Map();
    for (const r of recentGames(ds)) {
      const cur = latest.get(r.PLAYER);
      if (!cur || r.DATETIME > cur) latest.set(r.PLAYER, r.DATETIME);
    }
    const users = [...latest].map(([name, dt]) => ({ name, ts: dt.getTime(), wins: stats.get(name)?.all.setWin || 0 }));
    users.sort((a, b) => b.ts - a.ts || b.wins - a.wins || koCompare(b.name, a.name));
    return { users: users.map((u) => u.name) };
  },
};

/** POST getPlayersInfo (팀 생성 화면, 디스코드 봇) */
export function getPlayersInfo(ds, players = []) {
  const result = [];
  for (const name of players) {
    const p = ds.players.find((x) => x.name === name);
    if (!p) continue;
    const m = computeMmr(ds, name);
    result.push({
      username: p.name,
      mmr: m.mmr,
      class: p.classes?.length ? p.classes.join(", ") : "없음",
      mmrD: m.D, mmrA: m.A, mmrN: m.N, mmrS: m.S,
    });
  }
  if (!result.length) return { error: "유저 데이터를 찾을 수 없습니다." };
  return { players: result };
}

export { CLASS_ORDER };
