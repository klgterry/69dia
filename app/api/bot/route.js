// 디스코드 봇 전용 API. GAS 웹앱(doGet/doPost)과 같은 요청·응답 형식이라
// 봇은 GAS_URL만 이 주소로 바꾸고 Authorization 헤더를 붙이면 된다.
//   GET  /api/bot?action=getUsersAndAliases
//   POST /api/bot  { "action": "registerResult", ... }
// 헤더: Authorization: Bearer <BOT_API_TOKEN>

import { safeEqual } from "@/lib/server/auth";
import { getSql } from "@/lib/server/db";
import { getDataset, invalidateDataset, loadDataset } from "@/lib/server/dataset";
import { readActions } from "@/lib/server/actions";
import { runBotAction } from "@/lib/server/writeActions";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const READ_ONLY_POST = new Set(["getPlayersInfo", "getSeasonList", "getUserInfo", "getRecentMatches", "getMatch", "getBackupFileList"]);

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

function authorized(req) {
  const got = (req.headers.get("authorization") || "").replace(/^Bearer\s+/i, "");
  return safeEqual(got, process.env.BOT_API_TOKEN);
}

function guard(req) {
  if (!authorized(req)) return json({ error: "인증 실패" }, 401);
  if (!getSql()) return json({ error: "DATABASE_URL not configured" }, 500);
  return null;
}

export async function GET(req) {
  const denied = guard(req);
  if (denied) return denied;
  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action") || "";
  if (!Object.hasOwn(readActions, action)) return json({ error: "Invalid action" });
  try {
    const ds = await getDataset(getSql());
    return json(readActions[action](ds, Object.fromEntries(searchParams), new Date()));
  } catch (error) {
    console.error("🚨 bot GET 실패:", action, error.message);
    return json({ error: "DB 요청 실패", details: error.message }, 500);
  }
}

export async function POST(req) {
  const denied = guard(req);
  if (denied) return denied;
  let params;
  try {
    params = await req.json();
  } catch {
    return json({ error: "Invalid JSON request" });
  }
  const sql = getSql();
  try {
    // 쓰기 전에는 캐시가 아닌 최신 데이터로 검사한다 (중복 게임번호 등)
    const ds = READ_ONLY_POST.has(params.action) ? await getDataset(sql) : await loadDataset(sql);
    const result = await runBotAction(sql, ds, params, () => loadDataset(sql));
    if (!READ_ONLY_POST.has(params.action)) invalidateDataset();
    return json(result);
  } catch (error) {
    console.error("🚨 bot POST 실패:", params.action, error.message);
    return json({ error: "DB 요청 실패", details: error.message }, 500);
  }
}
