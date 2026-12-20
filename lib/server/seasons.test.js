import { describe, it, expect } from "vitest";
import { monthlySeasonFor, missingMonthlySeason } from "./seasons.js";

const kst = (s) => new Date(`${s}+09:00`);
const dec = { title: "26. 12월 시즌", starts_at: kst("2026-12-01T05:00:00"), ends_at: kst("2027-01-01T04:00:00") };

describe("monthlySeasonFor", () => {
  it("1일 05:00(KST)부터 그 달 시즌", () => {
    const s = monthlySeasonFor(kst("2027-01-01T05:00:00"));
    expect(s.title).toBe("27. 1월 시즌");
    expect(s.starts_at.toISOString()).toBe(kst("2027-01-01T05:00:00").toISOString());
    expect(s.ends_at.toISOString()).toBe(kst("2027-02-01T04:00:00").toISOString());
  });

  it("1일 05:00 전은 지난달 시즌", () => {
    expect(monthlySeasonFor(kst("2027-01-01T03:59:00")).title).toBe("26. 12월 시즌");
  });

  it("시트의 기존 시즌과 같은 기간", () => {
    const s = monthlySeasonFor(kst("2026-12-15T12:00:00"));
    expect(s.title).toBe(dec.title);
    expect(s.starts_at.toISOString()).toBe(dec.starts_at.toISOString());
    expect(s.ends_at.toISOString()).toBe(dec.ends_at.toISOString());
  });

  it("12월 → 다음 해로 넘어감", () => {
    expect(monthlySeasonFor(kst("2027-12-20T12:00:00")).ends_at.toISOString())
      .toBe(kst("2028-01-01T04:00:00").toISOString());
  });
});

describe("missingMonthlySeason", () => {
  it("이번 달 시즌이 있으면 만들지 않음", () => {
    expect(missingMonthlySeason([dec], kst("2026-12-20T21:00:00"))).toBeNull();
  });

  it("새 달이 되면 새 시즌을 만듦", () => {
    expect(missingMonthlySeason([dec], kst("2027-01-01T05:00:01"))?.title).toBe("27. 1월 시즌");
  });

  it("1일 04:00~05:00 빈 시간에는 만들지 않음", () => {
    expect(missingMonthlySeason([dec], kst("2027-01-01T04:30:00"))).toBeNull();
  });

  it("수동으로 만든 시즌이 지금을 덮고 있으면 만들지 않음", () => {
    const special = { title: "27. 1월 특별시즌", starts_at: kst("2026-12-31T00:00:00"), ends_at: kst("2027-01-20T00:00:00") };
    expect(missingMonthlySeason([dec, special], kst("2027-01-05T12:00:00"))).toBeNull();
  });
});
