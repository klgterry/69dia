// 디스코드 봇이 GAS doPost로 보내던 액션을 DB 위에서 다시 구현한다.
// 응답 모양은 봇 코드(bot.py)가 기대하는 GAS 응답과 맞춘다.
// 통계·MMR은 경기 기록에서 매번 계산하므로, 예전처럼 Players 누적값을 고치는 작업은 없다.

import { CLASS_ORDER } from "./dataset.js";
import { computeMmr, getPlayersInfo, readActions } from "./actions.js";

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const UNDO_WINDOW_MS = 30 * 60 * 1000; // !최근결과삭제: 등록 후 30분 이내

const pad = (n) => String(n).padStart(2, "0");
function kstParts(date) {
  const k = new Date(date.getTime() + KST_OFFSET_MS);
  return {
    yy: String(k.getUTCFullYear()).slice(2), yyyy: k.getUTCFullYear(),
    MM: pad(k.getUTCMonth() + 1), dd: pad(k.getUTCDate()),
    HH: pad(k.getUTCHours()), mm: pad(k.getUTCMinutes()), ss: pad(k.getUTCSeconds()),
  };
}
const fmtShort = (d) => { const p = kstParts(d); return `${p.yy}/${p.MM}/${p.dd} ${p.HH}:${p.mm}`; };
const fmtLong = (d) => { const p = kstParts(d); return `${p.yyyy}-${p.MM}-${p.dd} ${p.HH}:${p.mm}:${p.ss}`; };
const fmtDay = (d) => { const p = kstParts(d); return `${p.yyyy}-${p.MM}-${p.dd}`; };

const formatTeam = (list) => list.map((p) => `${p.name}(${p.cls})`).join(", ");

function normalizeClasses(input) {
  if (!input || !String(input).trim()) return [];
  const list = String(input).replace(/\//g, ",").split(",").map((c) => c.trim()).filter((c) => CLASS_ORDER.includes(c));
  return [...new Set(list)].sort((a, b) => CLASS_ORDER.indexOf(a) - CLASS_ORDER.indexOf(b));
}

async function setAliases(tx, playerId, aliases) {
  await tx`delete from player_aliases where player_id = ${playerId}`;
  const unique = [...new Set(aliases.map((a) => a.trim()).filter(Boolean))];
  for (let i = 0; i < unique.length; i++) {
    await tx`insert into player_aliases (player_id, alias, sort_order) values (${playerId}, ${unique[i]}, ${i})`;
  }
}

async function findPlayer(sql, name) {
  const [row] = await sql`select id, name, nickname, classes from players where name = ${name} and is_active`;
  return row || null;
}

/**
 * @param {import("postgres").Sql} sql
 * @param {object} ds 현재 데이터셋 (읽기용)
 * @param {object} params 요청 본문
 * @param {() => Promise<object>} reload 쓰기 후 새 데이터셋을 얻는 함수
 */
export async function runBotAction(sql, ds, params, reload, now = new Date()) {
  switch (params.action) {
    case "getPlayersInfo":
      return getPlayersInfo(ds, Array.isArray(params.players) ? params.players : []);

    case "getSeasonList":
      return {
        seasons: ds.seasons.map((s) => ({ name: s.title, start: fmtDay(s.starts_at), end: fmtDay(s.ends_at) })),
      };

    case "register": {
      const username = String(params.username || "").trim();
      if (!username) return { error: "유저명이 없습니다." };
      const classes = normalizeClasses(params.classname);
      const classname = classes.join(", ");
      const nickname = params.nickname && String(params.nickname).trim() ? String(params.nickname) : "";
      const existing = await findPlayer(sql, username);
      if (existing) {
        await sql.begin(async (tx) => {
          if (classes.length) await tx`update players set classes = ${classes} where id = ${existing.id}`;
          if (nickname) {
            await tx`update players set nickname = ${nickname} where id = ${existing.id}`;
            await setAliases(tx, existing.id, nickname.split(","));
          }
        });
        return { username, nickname, classname, updated: true };
      }
      const base = Number(ds.coef["MMR#1"]) || 5;
      await sql.begin(async (tx) => {
        // 예전에 지워진(비활성) 같은 이름이 있으면 되살린다
        const [row] = await tx`
          insert into players (name, nickname, classes, base_mmr) values (${username}, ${nickname || null}, ${classes}, ${base})
          on conflict (name) do update set is_active = true, nickname = excluded.nickname, classes = excluded.classes
          returning id`;
        if (nickname) await setAliases(tx, row.id, nickname.split(","));
      });
      return { username, nickname, classname, registered: true };
    }

    case "registerAlias": {
      const aliases = Array.isArray(params.aliases) ? params.aliases.map(String) : [];
      const p = await findPlayer(sql, params.username);
      if (!p) return `🚨 ${params.username} 님이 등록되지 않았습니다! 먼저 \`!등록\`을 사용하세요.`;
      await sql.begin(async (tx) => {
        await tx`update players set nickname = ${aliases.join(",")} where id = ${p.id}`;
        await setAliases(tx, p.id, aliases);
      });
      return `${params.username} 님의 별명이 업데이트되었습니다: ${aliases.join(", ")}`;
    }

    case "deleteAlias": {
      const p = await findPlayer(sql, params.username);
      if (!p) return { error: "해당 유저를 찾을 수 없습니다." };
      await sql.begin(async (tx) => {
        await tx`update players set nickname = null where id = ${p.id}`;
        await tx`delete from player_aliases where player_id = ${p.id}`;
      });
      return { success: `✅ '${params.username}' 님의 별명이 삭제되었습니다.` };
    }

    case "deleteUser": {
      // 경기 기록이 남아 있어야 하므로 실제 삭제 대신 비활성화한다
      const p = await findPlayer(sql, params.username);
      if (!p) return `🚨 ${params.username} 님이 등록되지 않았습니다.`;
      await sql`update players set is_active = false where id = ${p.id}`;
      return `${params.username} 님의 정보가 삭제되었습니다!`;
    }

    case "registerClass": {
      const p = await findPlayer(sql, params.username);
      if (!p) return `🚨 ${params.username} 님이 등록되지 않았습니다!`;
      const list = Array.isArray(params.classes) ? params.classes : String(params.classes || "").split(",");
      const classes = list.map((c) => String(c).trim()).filter(Boolean);
      await sql`update players set classes = ${classes} where id = ${p.id}`;
      return `${params.username} 님의 클래스가 등록되었습니다: ${classes.join(", ")}`;
    }

    case "getUserInfo": {
      const p = ds.players.find((x) => x.name === params.username && x.is_active);
      if (!p) return { error: `유저 ${params.username} 정보를 찾을 수 없습니다.` };
      const season = ds.seasons[ds.seasons.length - 1];
      let seasonWins = 0;
      let last = null;
      for (const g of ds.games) {
        const win = g.winners.some((x) => x.name === p.name);
        const played = win || g.losers.some((x) => x.name === p.name);
        if (!played) continue;
        if (!last || g.playedAt > last) last = g.playedAt;
        if (win && season && g.playedAt >= season.starts_at && g.playedAt <= season.ends_at) seasonWins++;
      }
      const nick = p.nickname ?? (p.aliases || []).join(",");
      return {
        username: p.name,
        nickname: nick ? nick.split(",").map((n) => n.trim()).join(", ") : "[Data 없음]",
        class: p.classes?.length ? p.classes.join(", ") : "[Data 없음]",
        season_wins: seasonWins,
        season_title: season ? season.title : "",
        last_game: last ? fmtLong(last) : "[Data 없음]",
      };
    }

    case "getRecentMatches":
      return {
        matches: ds.games.slice(-5).map((g) => ({
          game_number: String(g.gameNumber),
          timestamp: fmtShort(g.playedAt),
          winners: formatTeam(g.winners),
          losers: formatTeam(g.losers),
        })),
      };

    case "getMatch": {
      const g = ds.games.find((x) => String(x.gameNumber) === String(params.game_number));
      if (!g) return { error: "경기 기록이 존재하지 않습니다." };
      return {
        game_number: String(g.gameNumber),
        timestamp: fmtShort(g.playedAt),
        winners: formatTeam(g.winners),
        losers: formatTeam(g.losers),
      };
    }

    case "deleteMatch": {
      const rows = await sql`delete from matches where game_number = ${Number(params.game_number) || -1} returning id`;
      if (!rows.length) return { error: "해당 경기번호를 찾을 수 없습니다!" };
      return { message: "✅ 경기 기록이 삭제되었습니다!", game_number: params.game_number };
    }

    case "registerResult":
      return registerResult(sql, ds, params, reload, now);

    // 아래는 시트 시절 관리용 명령. DB에서는 할 일이 없거나 다른 방식으로 대체됨
    case "updateAllMMR":
      return { success: "✅ MMR은 경기 기록에서 자동으로 계산됩니다. (따로 갱신할 필요 없음)" };
    case "triggerBackupFromDiscord":
    case "cleanupBackups":
      return { success: "DB(Supabase)로 옮겨서 시트 백업은 더 이상 필요 없습니다." };
    case "generateSeasonSnapshot":
      return { success: `${params.seasonName} 순위는 경기 기록에서 바로 계산되므로 스냅샷이 필요 없습니다.` };
    case "getBackupFileList":
      return { backups: [] };
    case "restoreFromFile":
      return { error: "DB로 옮긴 뒤에는 백업 파일 복원을 지원하지 않습니다. 잘못 등록한 경기는 !결과삭제로 지워주세요." };

    case "restoreLastBackup": {
      const [last] = await sql`select id, game_number, created_at from matches order by created_at desc, id desc limit 1`;
      if (!last) return { error: "되돌릴 경기가 없습니다." };
      if (now - new Date(last.created_at) > UNDO_WINDOW_MS) {
        return { error: "마지막 경기가 등록된 지 30분이 지나 되돌릴 수 없습니다. !결과삭제 를 사용해주세요." };
      }
      await sql`delete from matches where id = ${last.id}`;
      return { success: `마지막 경기(게임번호 ${last.game_number})를 삭제했습니다.` };
    }

    default:
      return { error: "Invalid request" };
  }
}

async function registerResult(sql, ds, params, reload, now) {
  const winners = (params.winners || []).map((n) => String(n).trim());
  const losers = (params.losers || []).map((n) => String(n).trim());
  const winScore = Number(params.win_score);
  const loseScore = Number(params.lose_score);
  const gameNumber = Number(params.game_number);

  if (winners.length !== 4 || losers.length !== 4) return { error: "승리팀과 패배팀은 각각 4명이어야 합니다." };
  if (new Set([...winners, ...losers]).size !== 8) return { error: "같은 유저가 두 번 들어 있습니다." };
  if (!Number.isInteger(winScore) || !Number.isInteger(loseScore) || winScore <= loseScore || loseScore < 0) {
    return { error: "점수가 올바르지 않습니다." };
  }
  if (!gameNumber) return { error: "게임번호가 없습니다." };
  if (ds.games.some((g) => g.gameNumber === gameNumber)) return { error: `이미 등록된 게임번호입니다: ${params.game_number}` };

  const ids = new Map(ds.players.filter((p) => p.is_active).map((p) => [p.name, p]));
  const missing = [...winners, ...losers].filter((n) => !ids.has(n));
  if (missing.length) return { error: `등록되지 않은 유저: ${missing.join(", ")}` };

  const before = new Map([...winners, ...losers].map((n) => [n, computeMmr(ds, n).mmr]));
  const season = ds.seasons.find((s) => now >= s.starts_at && now <= s.ends_at);

  await sql.begin(async (tx) => {
    const [match] = await tx`
      insert into matches (game_number, played_at, season_id, win_score, lose_score, submitted_by)
      values (${gameNumber}, ${now}, (select id from seasons where title = ${season ? season.title : null}),
              ${winScore}, ${loseScore}, ${params.submitted_by || null})
      returning id`;
    const rows = [
      ...winners.map((n, i) => [n, true, CLASS_ORDER[i]]),
      ...losers.map((n, i) => [n, false, CLASS_ORDER[i]]),
    ];
    for (const [name, isWinner, cls] of rows) {
      await tx`
        insert into match_players (match_id, player_id, is_winner, class, mmr_before)
        values (${match.id}, (select id from players where name = ${name}), ${isWinner}, ${cls}, ${before.get(name)})`;
    }
  });

  // 등록 후 MMR을 기록해 둔다 (History 시트의 NEW_MMR과 같은 용도, 실패해도 등록은 유지)
  try {
    const after = await reload();
    for (const name of [...winners, ...losers]) {
      await sql`
        update match_players set mmr_after = ${computeMmr(after, name).mmr}
        where match_id = (select id from matches where game_number = ${gameNumber})
          and player_id = (select id from players where name = ${name})`;
    }
  } catch (err) {
    console.error("🚨 등록 후 MMR 기록 실패:", err.message);
  }

  return { success: "경기 결과가 등록되었습니다.", game_number: String(params.game_number) };
}

export { readActions };
