// Supabase(PostgreSQL) 접속. 서버(API 라우트)에서만 import한다.
import postgres from "postgres";

let sql = null;

/**
 * DATABASE_URL이 있으면 postgres 클라이언트를, 없으면 null을 돌려준다.
 * Vercel 서버리스에서는 Supabase "Transaction pooler"(포트 6543) 주소를 쓰고,
 * 이 모드는 prepared statement를 지원하지 않으므로 prepare:false로 둔다.
 */
export function getSql() {
  const url = process.env.DATABASE_URL;
  if (!url) return null;
  if (!sql) {
    sql = postgres(url, {
      prepare: false,
      max: 1,
      idle_timeout: 20,
      connect_timeout: 10,
    });
  }
  return sql;
}

export function isDbEnabled() {
  return process.env.DATA_SOURCE === "db" && Boolean(process.env.DATABASE_URL);
}
