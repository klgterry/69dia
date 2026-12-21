"use client";

import { useEffect, useMemo, useState } from "react";
import { gasGet } from "@/lib/gasClient";
import Image from "next/image";
import UserPickerGrid from "@/components/UserPickerGrid";
import { RotateCcw } from "lucide-react";

/********************
 * DEBUG UTILITIES  *
 ********************/
const DBG = true; // 🔧 turn off to silence logs
const dlog = (...args) => DBG && console.log("[H2H]", ...args);
const dwarn = (...args) => DBG && console.warn("[H2H:WARN]", ...args);
const dgroup = (label, fn) => {
  if (!DBG) return fn?.();
  console.groupCollapsed("[H2H]", label);
  try { fn?.(); } finally { console.groupEnd(); }
};

/* -------------------- 시즌: 하드코딩 -------------------- */
// getSeasonList 실패 시에만 쓰는 예비 목록
const staticSeasonList = [
  { TITLE: "25. 3월 시즌" },
  { TITLE: "25. 4월 시즌1" },
  { TITLE: "25. 4월 시즌2" },
  { TITLE: "25. 5월 시즌" },
  { TITLE: "25. 6월 시즌" },
  { TITLE: "25. 7월 시즌" },
  { TITLE: "25. 8월 시즌" },
  { TITLE: "25. 9월 시즌" },
  { TITLE: "25. 10월 시즌" },
  { TITLE: "25. 11월 시즌" },
  { TITLE: "25. 12월 시즌" },
  { TITLE: "26. 1월 시즌" },
  { TITLE: "26. 2월 시즌" },
  { TITLE: "26. 3월 시즌" },
  { TITLE: "26. 4월 시즌" },
  { TITLE: "26. 5월 시즌" },
  { TITLE: "26. 6월 시즌" },
  { TITLE: "26. 7월 시즌" },
  { TITLE: "26. 8월 시즌" },
  { TITLE: "26. 9월 시즌" },
  { TITLE: "26. 10월 시즌" },
  { TITLE: "26. 11월 시즌" },
  { TITLE: "26. 12월 시즌" },
];
const HARDCODED_SEASONS = staticSeasonList.map((s) => s.TITLE);

/* -------------------- 작은 아이콘 컴포넌트 -------------------- */
function ClassIcon({ src, alt, size = 24 }) {
  return (
    <Image
      src={src}
      alt={alt}
      width={size}
      height={size}
      className="object-contain shrink-0"
      draggable={false}
    />
  );
}

/* -------------------- API -------------------- */
async function fetchH2H({ playerA = "", playerB = "", season = "ALL", limit = 0 }) {
  const qs = new URLSearchParams({
    action: "getHeadToHead",
    playerA,
    playerB,
    season,
    limit: String(limit),
  });
  const url = `/api/gasApi?${qs.toString()}`;
  dlog("[fetchH2H] GET", url);
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Failed to fetch HeadToHead");
  const json = await r.json();
  dgroup("fetchH2H result", () => {
    const len = Array.isArray(json) ? json.length : 0;
    dlog("rows:", len);
    if (len) {
      // 대용량(ALL)일 수 있으니 일부만 프린트
      console.table(json.slice(0, 5));
      const keys = Object.keys(json[0] || {});
      dlog("columns:", keys);
    }
  });
  return json;
}

// 클래스별 H2H
async function fetchH2HClass({ playerA = "", playerB = "", season = "ALL", limit = 0 }) {
  const qs = new URLSearchParams({
    action: "getHeadToHeadClass",
    playerA,
    playerB,
    season,
    limit: String(limit),
  });
  const url = `/api/gasApi?${qs.toString()}`;
  dlog("[fetchH2HClass] GET", url);
  const r = await fetch(url, { cache: "no-store" });
  if (!r.ok) throw new Error("Failed to fetch HeadToHeadClass");
  const json = await r.json();
  dgroup("fetchH2HClass result", () => {
    const len = Array.isArray(json) ? json.length : 0;
    dlog("rows:", len);
    if (len) {
      console.table(json.slice(0, 5));
      const keys = Object.keys(json[0] || {});
      dlog("columns:", keys);
    }
  });
  return json;
}

async function fetchUserListALL() {
  const res = await fetch("/api/gasApi?action=getUserList");
  const json = await res.json();
  return json.users || [];
}

/* -------------------- Utils -------------------- */
// 전체 승/패 집계 (폴백용)
function computeAgg(rows) {
  const isArr = Array.isArray(rows);
  dgroup("computeAgg()", () => {
    dlog("input rows:", isArr ? rows.length : 0);
    if (isArr) console.table(rows.slice(0, 10));
  });

  if (!isArr || rows.length === 0) {
    return { aWins: 0, bWins: 0, total: 0, aRate: 0, bRate: 0 };
  }
  const toNum = (v) => {
    const n = Number(String(v ?? "").toString().trim());
    if (!Number.isFinite(n)) {
      dwarn("Non-numeric value in computeAgg:", v);
      return 0;
    }
    return n;
  };
  const aWins = rows.reduce((s, r) => s + toNum(r.A_WINS), 0);
  const bWins = rows.reduce((s, r) => s + toNum(r.B_WINS), 0);
  const total = aWins + bWins;
  const aRate = total ? (aWins / total) * 100 : 0;
  const bRate = total ? 100 - aRate : 0;

  dgroup("computeAgg() → result", () => {
    dlog({
      aWins,
      bWins,
      total,
      aRate: Number(aRate.toFixed?.(3) ?? aRate),
      bRate: Number(bRate.toFixed?.(3) ?? bRate),
    });
  });

  return { aWins, bWins, total, aRate, bRate };
}

/* 서버가 내려준 A_WINRATE를 우선 사용 (0~1 가정)
 * 만약 시트가 0~100(%)로 저장이면 aPct 계산에서 *100 제거!
 */
function pickRatesFromServer(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return { aRate: 0, bRate: 0 };
  const r = rows[0];
  const wr = Number(r?.A_WINRATE);
  if (!Number.isFinite(wr)) return { aRate: 0, bRate: 0 };
  const aPct = wr * 100; // 시트가 이미 %면: const aPct = wr;
  const bPct = 100 - aPct;
  return { aRate: aPct, bRate: bPct };
}

/* -------------------- 클래스 매트릭스용 -------------------- */
const CLASS_ORDER = ["드", "어", "넥", "슴"];
const CLASS_ICON = {
  드: "/icons/classes/druid.jpg",
  어: "/icons/classes/oracle.jpg",
  넥: "/icons/classes/necro.jpg",
  슴: "/icons/classes/summoner.jpg",
};

// 좌우 스왑 보정(A/B 역방향 대응, season 컬럼 없으면 통과)
function normalizeClassRows(rows, season, A, B) {
  const arr = Array.isArray(rows) ? rows : [];
  const out = [];
  const A1 = (A ?? "").trim();
  const B1 = (B ?? "").trim();

  let swapCount = 0;
  let passCount = 0;

  for (const r of arr) {
      const seasonOk = r.SEASON
      ? (season === "ALL" ? r.SEASON === "ALL" : r.SEASON === season)
      : (season !== "ALL"); // SEASON 컬럼이 없으면 ALL에서는 제외
    if (!seasonOk) continue;

    const aName = (r.A ?? "").trim();
    const bName = (r.B ?? "").trim();

    if (!("A_CLASS" in r) || !("B_CLASS" in r)) {
      dwarn("[normalizeClassRows] Missing A_CLASS/B_CLASS keys:", Object.keys(r));
    }

    if (aName === A1 && bName === B1) {
      out.push(r);
      passCount++;
    } else if (aName === B1 && bName === A1) {
      // 스왑
      out.push({
        ...r,
        A: A1,
        B: B1,
        A_CLASS: r.B_CLASS,
        B_CLASS: r.A_CLASS,
        A_WINS: r.B_WINS,
        B_WINS: r.A_WINS,
      });
      swapCount++;
    }
  }
  dgroup("normalizeClassRows()", () => {
    dlog("input:", arr.length, "→ output:", out.length, "(pass:", passCount, ", swap:", swapCount, ")");
    if (out.length) console.table(out.slice(0, 8));
  });
  return out;
}

// A의 각 클래스 × B의 각 클래스 승률/총판수 계산 + 디버깅 요약
function buildClassMatrix(rows) {
  const matrix = {};
  const counts = {}; // 요약 카운트: {"드-어": {total, aWins, bWins}}

  CLASS_ORDER.forEach((aC) => {
    matrix[aC] = {};
    CLASS_ORDER.forEach((bC) => {
      const subset = (rows || []).filter((r) => r.A_CLASS === aC && r.B_CLASS === bC);
      const aWins = subset.reduce((s, r) => s + (Number(r.A_WINS) || 0), 0);
      const bWins = subset.reduce((s, r) => s + (Number(r.B_WINS) || 0), 0);
      const total = aWins + bWins;
      const aRate = total ? (aWins / total) * 100 : null; // null이면 데이터 없음
      const bRate = total ? 100 - aRate : null;
      matrix[aC][bC] = { total, aRate, bRate };

      const key = `${aC}-${bC}`;
      counts[key] = { rows: subset.length, aWins, bWins, total, aRate: aRate?.toFixed?.(1) ?? null };
    });
  });

  dgroup("buildClassMatrix() summary", () => {
    const flat = Object.entries(counts).map(([k, v]) => ({ pair: k, ...v }));
    const interesting = flat.filter((x) => (x.total ?? 0) > 0 || (x.rows ?? 0) > 0);
    if (interesting.length) console.table(interesting);
    else dlog("no class data");
  });

  return matrix;
}

const isActiveUser = (u) => {
  const s = String(u ?? "").trim();
  return s && !s.includes("미사용");
};

/* -------------------- Component -------------------- */
export default function HeadToHeadSlide2({
  width = 900,
  height = 1000,
  bgSrc = "/icons/bg/h2h_bg.png",
  slotTopPct = 27,
  slotLeftPct = 28, // A
  slotRightPct = 72, // B
}) {
  // 폰 화면(폭 768 미만)에서는 배경 프레임 없는 세로 카드 레이아웃을 쓴다
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  // 전역 시즌
  const [seasonList, setSeasonList] = useState([]);
  const [selectedSeason, setSelectedSeason] = useState("");

  // 시즌 기반 유저 리스트
  const [userList, setUserList] = useState([]);
  const [loadingUsers, setLoadingUsers] = useState(false);

  // 선택 상태
  const [selectedUserA, setSelectedUserA] = useState("");
  const [selectedUserB, setSelectedUserB] = useState("");

  // 페어 데이터/로딩
  const [pairRows, setPairRows] = useState(null);
  const [loadingPair, setLoadingPair] = useState(false);

  // 클래스별 원본
  const [classRows, setClassRows] = useState(null);
  const [loadingClass, setLoadingClass] = useState(false);

  // 위치 좌표
  const slotTop = `${slotTopPct}%`;
  const aLeft = `${slotLeftPct}%`;
  const bLeft = `${slotRightPct}%`;

  /* 1) 시즌 목록 선로드 (DB의 getSeasonList, 실패 시 고정 목록) + 디폴트 ALL */
  useEffect(() => {
    let cancelled = false;
    setSelectedSeason("ALL");
    setSeasonList(["ALL", ...Array.from(new Set(HARDCODED_SEASONS.filter(Boolean)))]);

    gasGet("getSeasonList")
      .then((data) => {
        if (cancelled) return;
        const titles = (Array.isArray(data) ? data : [])
          .map((s) => s?.TITLE)
          .filter((t) => typeof t === "string" && t.trim() !== "");
        if (titles.length > 0) setSeasonList(["ALL", ...Array.from(new Set(titles))]);
        dlog("seasons(db):", titles);
      })
      .catch((e) => console.error("시즌 목록 불러오기 실패, 고정 목록 사용:", e));

    return () => {
      cancelled = true;
    };
  }, []);

  /* 2) 시즌 바뀌면 그 시즌의 유저 리스트 구성 (A/B 및 페어 결과 초기화) */
  useEffect(() => {
    if (!selectedSeason) {
      setUserList([]);
      setLoadingUsers(false);
      return;
    }
    dlog("[season change]", selectedSeason);
    setLoadingUsers(true);

    // ✅ ALL: 사전 정렬된 유저리스트만 빠르게 가져오기
    if (selectedSeason === "ALL") {
      fetchUserListALL()
        .then((list) => {
          const users = Array.isArray(list)
            ? list.filter(isActiveUser).map((u) => String(u).trim())
            : [];

          setUserList(users);
          setSelectedUserA("");
          setSelectedUserB("");
          setPairRows(null);
          setClassRows(null);
          dgroup("season→users (ALL from UserLastPlayed)", () => {
            dlog("season:", selectedSeason, "users:", users.length);
            console.table(users.slice(0, 30).map((u) => ({ user: u })));
          });
        })
        .catch((e) => {
          console.error("[fetchUserListALL error]", e);
          setUserList([]);
          setSelectedUserA("");
          setSelectedUserB("");
          setPairRows(null);
          setClassRows(null);
        })
        .finally(() => setLoadingUsers(false));
      return; // 🔚 ALL 분기 종료
    }

    // ✅ 특정 시즌: 기존 방식 유지
    fetchH2H({ season: selectedSeason })
      .then((data) => {
        const arr = Array.isArray(data) ? data : [];
        const users = Array.from(
          new Set(arr.flatMap((r) => [r.A, r.B]).filter(isActiveUser))
        )
          .map((u) => String(u).trim())
          .sort((a, b) => a.localeCompare(b, "ko"));


        setUserList(users);
        setSelectedUserA("");
        setSelectedUserB("");
        setPairRows(null);
        setClassRows(null);

        dgroup("season→users", () => {
          dlog("season:", selectedSeason, "users:", users.length);
          console.table(users.slice(0, 30).map((u) => ({ user: u })));
        });
      })
      .catch((e) => {
        console.error(e);
        setUserList([]);
        setSelectedUserA("");
        setSelectedUserB("");
        setPairRows(null);
        setClassRows(null);
      })
      .finally(() => setLoadingUsers(false));
  }, [selectedSeason]);


  /* 3) A 선택 시 B 후보 리스트 */
  const availableUsers = useMemo(() => {
    if (!selectedUserA) return [];
    const list = userList.filter((u) => u !== selectedUserA);
    dlog("availableUsers for", selectedUserA, "=", list.length);
    return list;
  }, [userList, selectedUserA]);

  /* 4) B 선택 시: 페어만 즉시 조회 */
  useEffect(() => {
  if (!selectedSeason || !selectedUserA || !selectedUserB) {
    setPairRows(null);
    setClassRows(null);
    return;
  }

  let alive = true;
  setLoadingPair(true);

  const pairLimit = selectedSeason === "ALL" ? 0 : 1; // ✅ ALL이면 전체 조회
  dlog("[fetch pair only]", {
    season: selectedSeason,
    A: selectedUserA,
    B: selectedUserB,
    limit: pairLimit,
  });

  fetchH2H({
    playerA: selectedUserA,
    playerB: selectedUserB,
    season: selectedSeason,
    limit: pairLimit,
  })
    .then((pairData) => {
      if (!alive) return;

      const arr = Array.isArray(pairData) ? pairData : [];
      const byAB = arr.filter((r) => r.A === selectedUserA && r.B === selectedUserB);

      let filtered = [];
      if (selectedSeason === "ALL") {
        // 1) 서버가 ALL 행을 주면 그대로 사용
        const allRow = byAB.find((r) => r.SEASON === "ALL");
        if (allRow) {
          filtered = [allRow];
        } else {
          // 2) 없으면 클라에서 합산하여 ALL 한 줄 생성
          const toNum = (v) => {
            const n = Number(v);
            return Number.isFinite(n) ? n : 0;
          };
          const aWins = byAB.reduce((s, r) => s + toNum(r.A_WINS), 0);
          const bWins = byAB.reduce((s, r) => s + toNum(r.B_WINS), 0);
          const total = aWins + bWins;
          filtered = [
            {
              SEASON: "ALL",
              A: selectedUserA,
              B: selectedUserB,
              A_WINS: aWins,
              B_WINS: bWins,
              TOTAL: total,
              // 서버가 0~1 스케일을 쓰므로 여기도 동일 스케일 유지
              A_WINRATE: total ? aWins / total : 0,
            },
          ];
        }
      } else {
        // 특정 시즌만 필터
        filtered = byAB.filter((r) => r.SEASON === selectedSeason);
      }

      dgroup("pairRows filtered", () => {
        dlog("count:", filtered.length);
        console.table(filtered);
      });

      setPairRows(filtered);
    })
    .catch((err) => {
      console.error("[pair/class fetch error]", err);
      setPairRows([]);
    })
    .finally(() => {
      if (alive) setLoadingPair(false);
    });

  return () => {
    alive = false;
  };
}, [selectedSeason, selectedUserA, selectedUserB]);

/* 4-2) 클래스별 전적: 두 유저가 정해지면 페어와 동시에 바로 불러와서 보여준다
   (GAS 시절에는 느려서 버튼을 눌러야 열렸지만, DB 전환 후에는 1초 안팎이라 바로 표시) */
useEffect(() => {
  if (!selectedSeason || !selectedUserA || !selectedUserB) {
    setClassRows(null);
    return;
  }

  let alive = true;
  setClassRows(null);
  setLoadingClass(true);

  fetchH2HClass({ playerA: selectedUserA, playerB: selectedUserB, season: selectedSeason })
    .then((classData) => {
      if (!alive) return;
      setClassRows(normalizeClassRows(classData, selectedSeason, selectedUserA, selectedUserB));
    })
    .catch((e) => {
      if (!alive) return;
      console.error("[class fetch error]", e);
      setClassRows([]);
    })
    .finally(() => {
      if (alive) setLoadingClass(false);
    });

  return () => {
    alive = false;
  };
}, [selectedSeason, selectedUserA, selectedUserB]);


  /* 5) 핸들러 */
  const handleReset = () => {
    dlog("[reset]");
    setSelectedUserA("");
    setSelectedUserB("");
    setPairRows(null);
    setClassRows(null);
    setLoadingClass(false);
  };

  /* 6) 메모 집계: 서버값(A_WINRATE) 우선, 없으면 computeAgg 폴백 */
  const hasPairData = Array.isArray(pairRows) && pairRows.length > 0;
  const { aRate, bRate } = useMemo(() => {
    const srv = pickRatesFromServer(pairRows || []);
    if (srv.aRate || srv.bRate) {
      dlog("rates(from server)", srv);
      return srv;
    }
    const agg = computeAgg(pairRows || []);
    dlog("rates(from computeAgg)", agg);
    return agg;
  }, [pairRows]);

  const hasClassData = Array.isArray(classRows) && classRows.length > 0;
  const classMatrix = useMemo(() => {
    const m = buildClassMatrix(classRows || []);
    // 셀 몇 개 샘플 출력
    dgroup("classMatrix sample", () => {
      const sample = [];
      for (const aC of CLASS_ORDER) {
        for (const bC of CLASS_ORDER) {
          const cell = m?.[aC]?.[bC];
          if (cell && (cell.total ?? 0) > 0) sample.push({ aC, bC, ...cell });
          if (sample.length >= 8) break;
        }
        if (sample.length >= 8) break;
      }
      if (sample.length) console.table(sample);
      else dlog("no non-zero cells");
    });
    return m;
  }, [classRows]);

  /* -------------------- Render -------------------- */
  const seasonSelect = (
          <select
            value={selectedSeason}
            onChange={(e) => setSelectedSeason(e.target.value)}
            className="bg-gray-700 p-2 rounded disabled:opacity-50"
            disabled={!seasonList.length}
          >
            {seasonList.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
  );

  const picker = (loadingUsers ? (
            <div className="text-center text-neutral-300 py-6">Loading users…</div>
          ) : (
            <div className="relative -left-3 max-md:left-0 w-full max-w-[800px] mx-auto">
              <p className="mb-2 text-center text-sm text-gray-300">
                {!selectedUserA
                  ? "👆 첫 번째 유저를 선택하세요"
                  : !selectedUserB
                  ? `👆 ${selectedUserA}의 상대를 선택하세요`
                  : "다른 상대를 누르면 바로 바뀝니다"}
              </p>
              <UserPickerGrid
                users={!selectedUserA ? userList : availableUsers}
                selected={[selectedUserB]}
                columns={isMobile ? 4 : 8}
                maxHeight={selectedUserA && selectedUserB ? (isMobile ? 160 : 150) : (isMobile ? 300 : 380)}
                onSelect={(u) => {
                  if (!selectedUserA) {
                    dlog("select A:", u);
                    setSelectedUserA(u);
                    setSelectedUserB("");
                    setPairRows(null);
                    setClassRows(null);
                    return;
                  }
                  dlog("select B:", u);
                  // 즉시 로딩 전환 & 기존 결과 비우기
                  setLoadingPair(true);
                  setPairRows(null);
                  setClassRows(null);
                  setSelectedUserB(u);
                }}
              />
            </div>
          ));

  const results = (selectedUserA && selectedUserB && (
          <div className="relative mt-6 w-full max-w-[1100px] mx-auto">
            {/* 로딩 오버레이: 결과 섹션 전체를 덮어씀 */}
            {loadingPair && (
              <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/60 backdrop-blur-[1px]">
                <div className="px-4 py-2 rounded bg-gray-800 text-white font-semibold">
                  Loading…
                </div>
              </div>
            )}

            <div className="mb-2 text-2xl max-md:text-lg text-center -mt-3 max-md:mt-0">
              <span className="text-yellow-300 font-semibold">{selectedUserA}</span>
              <span className="text-neutral-200"> vs </span>
              <span className="text-yellow-300 font-semibold">{selectedUserB}</span>
              <span className="text-neutral-200"> 의 상대 전적(%)</span>
            </div>

            <div className="md:hidden flex justify-between text-sm font-bold mb-1">
              <span className="flex items-center gap-1"><span className="inline-block w-3 h-3 bg-red-600 rounded-sm" />{selectedUserA}</span>
              <span className="flex items-center gap-1">{selectedUserB}<span className="inline-block w-3 h-3 bg-blue-600 rounded-sm" /></span>
            </div>
            <div className="relative w-full max-w-[700px] h-12 max-md:h-9 mx-auto pr-5 max-md:pr-0">
              {/* 바깥 이름 */}
              <div className="max-md:hidden absolute -left-20 top-1/2 -translate-y-1/2 text-white font-bold whitespace-nowrap">
                <span className="inline-block w-4 h-4 bg-red-600 rounded-sm" />
                {selectedUserA}
              </div>
              <div className="max-md:hidden absolute -right-10 top-1/2 -translate-y-1/2 text-white font-bold whitespace-nowrap text-right">
                {selectedUserB}
                <span className="inline-block w-4 h-4 bg-blue-600 rounded-sm" />
              </div>

              {/* 승률바 */}
              {aRate === 0 && bRate === 0 ? (
                <div className="text-center text-neutral-300 py-3">- No Data -</div>
              ) : (
                <div className="relative w-full h-full bg-gray-800 rounded overflow-hidden">
                  {/* A(빨강) */}
                  <div
                    className="h-full bg-red-600"
                    style={{ width: `${Math.min(100, Math.max(0, aRate))}%` }}
                  />
                  {/* B(파랑) */}
                  <div
                    className="absolute top-0 right-0 h-full bg-blue-600"
                    style={{ width: `${Math.min(100, Math.max(0, bRate))}%` }}
                  />
                  {/* 퍼센트 (폭과 무관하게 항상 표시) */}
<div className="absolute inset-0 flex items-center justify-between px-2 text-sm font-bold text-white pointer-events-none">
  <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
    {aRate.toFixed(1)}%
  </span>
  <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
    {bRate.toFixed(1)}%
  </span>
</div>

                </div>
              )}
            </div>

            {/* ----- 클래스 매트릭스 섹션 ----- */}
<div className="mt-8 w-full max-w-[1100px] mx-auto">
  {/* 클래스 섹션 본문: 페어 전적이 있을 때 바로 표시 */}
  {hasPairData && (
    <>
      <div className="mb-3 text-2xl max-md:text-lg text-center -mt-6 max-md:mt-0">
        <span className="text-neutral-200">클래스별 상대 전적(%)</span>
      </div>

      {/* 로딩 오버레이 */}
      {loadingClass && (
        <div className="relative">
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/50 backdrop-blur-[1px] rounded">
            <div className="px-4 py-2 rounded bg-gray-800 text-white font-semibold mt-10">
              Loading…
            </div>
          </div>
        </div>
      )}

      {/* 데이터 없음 */}
      {!hasClassData && !loadingClass && (
        <div className="text-sm text-neutral-300 text-center">
          - No Data (By Class) -
        </div>
      )}

      {/* 매트릭스 그리드 */}
      {hasClassData && !loadingClass && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 max-md:gap-x-3 max-md:gap-y-5">
          {CLASS_ORDER.map((aC) => (
            <div key={aC} className="flex flex-col items-stretch gap-2">
              {/* 좌측 A 클래스 아이콘 + VS */}
              <div className="flex items-center gap-2 mb-1">
                <ClassIcon src={CLASS_ICON[aC]} alt={aC} size={28} />
                <span className="text-neutral-200 text-sm">VS</span>
              </div>

              {/* B 클래스 4줄 */}
              {CLASS_ORDER.map((bC) => {
                const cell =
                  classMatrix?.[aC]?.[bC] || { total: 0, aRate: null, bRate: null };
                const aPct = cell.aRate ?? 0;
                const bPct = cell.bRate ?? 0;
                const noData = cell.aRate === null;

                return (
                  <div key={`${aC}-${bC}`} className="flex items-center gap-2">
  {/* 승률바 */}
  <div className="relative flex-1 h-6 bg-gray-800 rounded overflow-hidden">
    {/* A(빨강) */}
    <div
      className={`h-full ${noData ? "bg-gray-700" : "bg-red-600"}`}
      style={{ width: `${Math.min(100, Math.max(0, aPct))}%` }}
    />
    {/* B(파랑) */}
    <div
      className={`absolute top-0 right-0 h-full ${
        noData ? "bg-gray-700" : "bg-blue-600"
      }`}
      style={{ width: `${Math.min(100, Math.max(0, bPct))}%` }}
    />
    {/* 퍼센트 텍스트 */}
    <div className="absolute inset-0 flex justify-between items-center px-2 text-[11px] font-bold text-white">
      <span>{noData ? "-" : `${aPct.toFixed(1)}%`}</span>
      <span>{noData ? "-" : `${bPct.toFixed(1)}%`}</span>
    </div>
  </div>

  {/* B 아이콘 (오른쪽으로 이동) */}
  <ClassIcon src={CLASS_ICON[bC]} alt={bC} size={24} />
</div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </>
  )}
</div>
{/* ----- /클래스 매트릭스 섹션 ----- */}

          </div>
        ));

  // 폰: 배경 프레임 없이 카드 한 장으로 세로 배치
  if (isMobile) {
    return (
      <section className="mt-4 rounded-2xl border border-gray-700 bg-black/80 p-3">
        <h3 className="text-xl font-bold text-center">⚔️ 상대 전적</h3>
        <div className="mt-3 flex items-center gap-2">
          <div className="flex-1 rounded-lg bg-gray-800 py-2 text-center text-lg font-bold truncate">{selectedUserA || "?"}</div>
          <span className="font-black text-gray-300">VS</span>
          <div className="flex-1 rounded-lg bg-gray-800 py-2 text-center text-lg font-bold truncate">{selectedUserB || "?"}</div>
          <button onClick={handleReset} className="p-1 text-white" title="전체 초기화" aria-label="전체 초기화">
            <RotateCcw size={22} />
          </button>
        </div>
        <div className="my-3 flex justify-end">{seasonSelect}</div>
        <div className="flex flex-col gap-4">{picker}</div>
        {results}
      </section>
    );
  }

  return (
    <div className="relative mx-auto -mt-10" style={{ width, height }}>
      {/* 배경 */}
      <div className="absolute inset-0 overflow-hidden z-0 pointer-events-none">
        <div className="relative h-full w-[100%] min-w-[900px] left-1/2 -translate-x-1/2">
          <Image
            src={bgSrc}
            alt="H2H Background"
            fill
            className="object-contain"
            priority
          />
        </div>
      </div>

      {/* 이름 슬롯 - A */}
      <div
        className="absolute font-bold text-white tracking-wide z-10 pl-50 -mt-16"
        style={{ top: `${slotTopPct}%`, left: `${slotLeftPct}%`, transform: "translate(-50%, -50%)" }}
      >
        <span className="px-3 py-1 text-3xl drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">{selectedUserA || "?"}</span>
      </div>

      {/* 이름 슬롯 - B */}
      <div
        className="absolute font-bold text-white tracking-wide z-10 pr-30 -mt-16"
        style={{ top: `${slotTopPct}%`, left: `${slotRightPct}%`, transform: "translate(-50%, -50%)" }}
      >
        <span className="px-3 py-1 text-3xl drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">{selectedUserB || "?"}</span>
      </div>

      {/* 전체 초기화 버튼 (z 올려서 덮임 방지) */}
      <div
        className="absolute z-30 -mt-16 pr-35"
        style={{ top: `${slotTopPct}%`, right: "30px", transform: "translateY(-50%)" }}
      >
        <button
          onClick={handleReset}
          className="text-white hover:text-red-400 transition pr-4"
          title="전체 초기화"
          aria-label="전체 초기화"
        >
          <RotateCcw size={28} />
        </button>
      </div>

      {/* 본문 */}
      <div className="absolute inset-0 z-10 p-6 flex flex-col mt-45 pl-12">
        {/* 시즌 드롭다운 */}
        <div className="mb-2 flex items-center justify-end relative z-40 pointer-events-auto">
          {seasonSelect}
        </div>

        {/* 선택 영역 */}
        <div className="flex flex-col gap-4">
          {picker}
        </div>

        {/* 결과 섹션: A/B만 선택되면 항상 렌더 */}
        {results}
      </div>
    </div>
  );
}
