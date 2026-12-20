import { getSql, isDbEnabled, withTimeout } from "@/lib/server/db";
import { getDataset, invalidateDataset, loadDataset } from "@/lib/server/dataset";
import { readActions, getPlayersInfo } from "@/lib/server/actions";
import { runBotAction } from "@/lib/server/writeActions";
import { safeEqual } from "@/lib/server/auth";

export const maxDuration = 60;

const GAS_URL = process.env.NEXT_PUBLIC_GAS_URL;

// 웹 화면이 실제로 쓰는 POST 액션만 통과시킨다.
// (예전에는 아무 POST나 GAS로 넘겨서 deleteMatch, deleteUser, restoreFromFile까지 외부에서 호출할 수 있었다.
//  디스코드 봇은 GAS를 직접 부르므로 이 제한의 영향을 받지 않는다.)
const ALLOWED_POST_ACTIONS = new Set(["getPlayersInfo", "registerResult", "checkRegisterPassword"]);

// 웹 결과 등록 비밀번호는 서버 환경 변수 REGISTER_PASSWORD로만 확인한다.
// (예전에는 getRegisterPassword로 비밀번호 자체를 브라우저에 내려보내고 화면에서 비교했다.)
function registerPasswordOk(password) {
  return safeEqual(password, process.env.REGISTER_PASSWORD);
}

// 브라우저에 내려가면 안 되는 GET 액션
const BLOCKED_GET_ACTIONS = new Set(["getRegisterPassword"]);

// DB 모드 읽기 응답은 Vercel CDN에 잠깐 캐시한다 (경기 등록 직후 최대 30초 지연)
const DB_CACHE_HEADER = "public, s-maxage=30, stale-while-revalidate=300";

// GAS(Google Apps Script)는 부하가 걸리면 응답이 느려지거나
// 간헐적으로 HTML 오류 페이지 / 빈 본문을 돌려준다.
// GET(읽기 전용)은 짧은 백오프 후 한 번 재시도한다.
const GET_MAX_ATTEMPTS = 2;
const GET_RETRY_DELAY_MS = 1000;
const PER_ATTEMPT_TIMEOUT_MS = 45000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function json(body, status) {
  return new Response(typeof body === "string" ? body : JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

function notConfigured() {
  return json({ error: "GAS_URL not configured" }, 500);
}

function isValidJson(text) {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

async function handleDbGet(action, searchParams) {
  const params = Object.fromEntries(
    ["username", "season", "playerA", "playerB", "limit", "sheet"].map((k) => [k, searchParams.get(k) || ""])
  );
  try {
    const ds = await withTimeout(getDataset(getSql()));
    const result = readActions[action](ds, params, new Date());
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": DB_CACHE_HEADER },
    });
  } catch (error) {
    console.error("🚨 DB GET 실패:", action, error.message);
    return json({ error: "DB 요청 실패", details: error.message }, 500);
  }
}

export async function GET(req) {
  const { searchParams } = new URL(req.url);
  const action = searchParams.get("action") || "";

  if (BLOCKED_GET_ACTIONS.has(action)) {
    return json({ error: "허용되지 않은 요청입니다." }, 403);
  }
  // DATA_SOURCE=db 이고 DB로 옮긴 액션이면 DB에서 답하고, 나머지는 기존처럼 GAS로 보낸다
  if (isDbEnabled() && Object.hasOwn(readActions, action)) {
    return handleDbGet(action, searchParams);
  }

  if (!GAS_URL) return notConfigured();
  const username = searchParams.get("username") || "";
  const season = searchParams.get("season") || "";
  const playerA = searchParams.get("playerA") || "";
  const playerB = searchParams.get("playerB") || "";
  const limit = searchParams.get("limit") || "";

  // 화이트리스트 방식: 허용된 파라미터만 GAS로 전달
  const query = new URLSearchParams({
    ...(action && { action }),
    ...(username && { username }),
    ...(season && { season }),
    ...(playerA && { playerA }),
    ...(playerB && { playerB }),
    ...(limit && { limit }),
  });
  const url = `${GAS_URL}?${query.toString()}`;

  let lastDetail = "no response";
  let lastStatus = 502;

  for (let attempt = 1; attempt <= GET_MAX_ATTEMPTS; attempt++) {
    if (attempt > 1) await sleep(GET_RETRY_DELAY_MS);

    try {
      const response = await fetch(url, {
        cache: "no-store",
        signal: AbortSignal.timeout(PER_ATTEMPT_TIMEOUT_MS),
      });
      const text = await response.text();

      if (response.ok && isValidJson(text)) {
        return json(text, 200);
      }

      if (response.ok) {
        lastDetail = `GAS가 JSON이 아닌 응답을 반환 (HTTP ${response.status})`;
        lastStatus = 502;
      } else if (response.status >= 500 || response.status === 429) {
        lastDetail = `GAS HTTP ${response.status}`;
        lastStatus = 502;
      } else {
        // 4xx (429 제외): 재시도해도 소용 없음
        return json(
          { error: "GAS 요청 실패", details: `GAS HTTP ${response.status}` },
          response.status
        );
      }
    } catch (error) {
      lastDetail = error.name === "TimeoutError" ? "GAS 응답 시간 초과" : error.message;
      lastStatus = 504;
    }
  }

  console.error("🚨 GAS GET 실패(재시도 소진):", action, lastDetail);
  return json({ error: "GAS 요청 실패", details: lastDetail }, lastStatus);
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON request" }, 400);
  }
  if (!ALLOWED_POST_ACTIONS.has(body?.action)) {
    return json({ error: "허용되지 않은 요청입니다." }, 403);
  }

  if (isDbEnabled() && body.action === "getPlayersInfo") {
    try {
      const ds = await withTimeout(getDataset(getSql()));
      return json(getPlayersInfo(ds, Array.isArray(body.players) ? body.players : []), 200);
    } catch (error) {
      console.error("🚨 DB getPlayersInfo 실패:", error.message);
      return json({ error: "DB 요청 실패", details: error.message }, 500);
    }
  }

  if (body.action === "checkRegisterPassword" || body.action === "registerResult") {
    if (!process.env.REGISTER_PASSWORD) {
      return json({ error: "REGISTER_PASSWORD not configured" }, 500);
    }
    const ok = registerPasswordOk(body.password);
    if (body.action === "checkRegisterPassword") return json({ ok }, 200);
    if (!ok) return json({ error: "등록 비밀번호가 올바르지 않습니다." }, 401);
    delete body.password; // GAS로는 넘기지 않는다
  }

  if (isDbEnabled() && body.action === "registerResult") {
    try {
      const sql = getSql();
      const result = await runBotAction(sql, await loadDataset(sql), body, () => loadDataset(sql));
      invalidateDataset();
      return json(result, result?.error ? 400 : 200);
    } catch (error) {
      console.error("🚨 DB registerResult 실패:", error.message);
      return json({ error: "DB 요청 실패", details: error.message }, 500);
    }
  }

  if (!GAS_URL) return notConfigured();

  // POST(결과 등록 등)는 멱등하지 않으므로 재시도하지 않는다.
  try {
    const response = await fetch(GAS_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await response.text();

    if (!isValidJson(text)) {
      console.error("🚨 [POST] GAS가 JSON이 아닌 응답을 반환");
      return json(
        { error: "GAS invalid response", details: text.slice(0, 500) },
        502
      );
    }
    return json(text, response.status);
  } catch (error) {
    console.error("🚨 [POST] GAS API 호출 오류:", error.message);
    return json({ error: "GAS 요청 실패", details: error.message }, 500);
  }
}
