import { timingSafeEqual } from "node:crypto";

// 길이가 다르면 바로 false, 같으면 상수 시간 비교
export function safeEqual(got, expected) {
  if (typeof got !== "string" || typeof expected !== "string" || !expected) return false;
  const a = Buffer.from(got);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
