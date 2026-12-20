// 매달 시즌 자동 생성.
// 시즌 규칙(시트 Season 탭과 동일): 제목 "YY. M월 시즌",
// 그 달 1일 05:00(KST)에 시작해서 다음 달 1일 04:00(KST)에 끝난다.
// (1일 00:00~04:00 경기는 지난달 시즌으로 친다)

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const SEASON_START_HOUR_KST = 5;
const SEASON_END_HOUR_KST = 4;

/** KST 벽시계 기준 (year, month(0~11), day, hour) → 실제 시각 */
function kstDate(year, month, day, hour) {
  return new Date(Date.UTC(year, month, day, hour) - KST_OFFSET_MS);
}

/** now가 속한 월 시즌의 제목·기간. 1일 05:00 전이면 지난달 시즌. */
export function monthlySeasonFor(now = new Date()) {
  // 시작 시각(05:00)만큼 당겨서 보면 "어느 달 시즌인지"가 바로 나온다
  const shifted = new Date(now.getTime() + KST_OFFSET_MS - SEASON_START_HOUR_KST * 60 * 60 * 1000);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth();
  return {
    title: `${String(year % 100).padStart(2, "0")}. ${month + 1}월 시즌`,
    starts_at: kstDate(year, month, 1, SEASON_START_HOUR_KST),
    ends_at: kstDate(year, month + 1, 1, SEASON_END_HOUR_KST),
  };
}

/** seasons 목록에 now의 월 시즌이 없으면 만들어야 할 시즌을, 있으면 null을 돌려준다. */
export function missingMonthlySeason(seasons, now = new Date()) {
  const target = monthlySeasonFor(now);
  // 지금 시각이 들어가는 시즌이 이미 있으면(수동으로 만든 특별 시즌 포함) 만들지 않는다
  const covered = seasons.some((s) => new Date(s.starts_at) <= now && now <= new Date(s.ends_at));
  if (covered) return null;
  // 1일 04:00~05:00 사이(시즌 사이 빈 시간)에는 다음 시즌을 미리 만들지 않는다
  if (now < target.starts_at || now > target.ends_at) return null;
  if (seasons.some((s) => s.title === target.title)) return null;
  return target;
}

/** 필요하면 이번 달 시즌을 DB에 만든다. 만들었으면 true. */
export async function ensureMonthlySeason(sql, seasons, now = new Date()) {
  const season = missingMonthlySeason(seasons, now);
  if (!season) return false;
  const rows = await sql`
    insert into seasons (title, starts_at, ends_at)
    values (${season.title}, ${season.starts_at}, ${season.ends_at})
    on conflict (title) do nothing
    returning id`;
  if (rows.length) console.log(`[seasons] 새 시즌 자동 생성: ${season.title}`);
  return true;
}
