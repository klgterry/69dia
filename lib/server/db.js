// Supabase(PostgreSQL) 접속. 서버(API 라우트)에서만 import한다.
import postgres from "postgres";

let sql = null;

/**
 * DATABASE_URL이 있으면 postgres 클라이언트를, 없으면 null을 돌려준다.
 * 운영에서는 Supabase "Session pooler"(포트 5432) 주소를 쓴다.
 * Transaction pooler(6543)에서는 데이터 로드가 끝나지 않고 시간 초과가 났다 (2026-12-21).
 * prepare:false는 어느 pooler에서도 안전하므로 그대로 둔다.
 */
export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!sql) {
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    sql = postgres(url, {
      prepare: false,
      max: 1,
      idle_timeout: 20,
      connect_timeout: 5,
      // Supabase는 SSL 접속을 쓴다 (로컬 테스트 DB만 예외)
      ssl: local ? false : "require",
    });
  }
  return sql;
}

export function isDbEnabled() {
  return process.env.DATA_SOURCE === "db" && Boolean(process.env.DATABASE_URL);
}

/** DB 작업이 ms 안에 끝나지 않으면 오류로 끝낸다 (Vercel 함수 시간 초과로 멈춰 있지 않게) */
export function withTimeout(promise, ms = 8000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(`DB 응답 시간 초과 (${ms / 1000}초)`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
