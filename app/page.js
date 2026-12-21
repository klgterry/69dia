"use client";

import { useState, useEffect } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { gasGet } from "@/lib/gasClient";
import LoadError from "@/components/LoadError";

// getSeasonList 실패 시에만 쓰는 예비 목록
const FALLBACK_SEASON_LIST = [
  "25. 3월 시즌", "25. 4월 시즌1", "25. 4월 시즌2", "25. 5월 시즌", "25. 6월 시즌", "25. 7월 시즌",
  "25. 8월 시즌", "25. 9월 시즌", "25. 10월 시즌", "25. 11월 시즌", "25. 12월 시즌",
  "26. 1월 시즌", "26. 2월 시즌", "26. 3월 시즌", "26. 4월 시즌", "26. 5월 시즌", "26. 6월 시즌",
  "26. 7월 시즌", "26. 8월 시즌", "26. 9월 시즌", "26. 10월 시즌", "26. 11월 시즌", "26. 12월 시즌",
].map((TITLE) => ({ TITLE }));

async function fetchSeasonList() {
  const response = await fetch("/api/gasApi?action=getSeasonList");
  if (!response.ok) {
    throw new Error("시즌 정보를 가져오는 데 실패했습니다.");
  }
  const data = await response.json();
  //console.log("📅 가져온 시즌 리스트:", data);
  return data;
}

async function fetchUserSummary() {
  return gasGet("getUserSummary"); // [{ SEASON, PLAYER, TOTAL_WINS, TOTAL_RANK, D_WINS, D_RANK, ... }]
}

// "", "-", null 등 값이 없으면 null (Number("")가 0이 되어 평점 0.0으로 보이는 것을 막음)
function toRating(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  if (text === "" || text === "-") return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}

async function fetchSeasonPrevRank() {
  return gasGet("getSeasonPrevRank"); // [{ PLAYER: "야로", PrevRank: 20 }, ...]
}

export default function HomePage() {
  const [leaderboard, setLeaderboard] = useState([]);
  const [seasonList, setSeasonList] = useState([]);
  const [selectedSeason, setSelectedSeason] = useState(null);
  const [isLoading, setIsLoading] = useState(true); // ✅ 로딩 상태 별도 관리
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const router = useRouter();

  // app/page.js 또는 HomePage 컴포넌트 내부
  // useEffect(() => {
  //   openPopup();
  // }, []);
  
  // function openPopup() {
  //   const isMobile = window.innerWidth <= 768; // 또는 userAgent 체크도 가능
  
  //   if (isMobile) {
  //       return;
  //   } else {
  //     // 데스크탑용 기본 팝업
  //     window.open(
  //       "/popup1",
  //       "popup3",
  //       "width=509,height=800,left=0,top=0,toolbar=no,location=no,status=no,menubar=no,scrollbars=no,resizable=no"
  //     );

  //     window.open(
  //       "/popup2",
  //       "popup4",
  //       "width=406,height=406,left=509,top=0,toolbar=no,location=no,status=no,menubar=no,scrollbars=no,resizable=no"
  //     );

  //   }
  // }
    
  /*useEffect(() => {
    fetchSeasonList().then((data) => {
      setSeasonList(data);
      if (data.length > 0) {
        const latest = data[data.length - 1]; // ✅ 마지막 항목 선택
        setSelectedSeason(latest);
      }
    });
  }, []);*/

  useEffect(() => {
    // 시즌 목록은 DB(getSeasonList)에서 읽는다. 매달 시즌이 자동으로 생성되므로 배포 없이 새 시즌이 나타남.
    // 실패하면 예전 고정 목록으로 대신 보여준다.
    let cancelled = false;
    gasGet("getSeasonList")
      .then((data) => {
        const list = (Array.isArray(data) ? data : [])
          .filter((s) => s && typeof s.TITLE === "string" && s.TITLE.trim() !== "")
          .map((s) => ({ TITLE: s.TITLE }));
        return list.length > 0 ? list : FALLBACK_SEASON_LIST;
      })
      .catch((err) => {
        console.error("🚨 시즌 목록 불러오기 실패, 고정 목록 사용:", err);
        return FALLBACK_SEASON_LIST;
      })
      .then((list) => {
        if (cancelled) return;
        setSeasonList(list);
        setSelectedSeason(list[list.length - 1]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const isCurrentSeason = selectedSeason?.TITLE === seasonList.at(-1)?.TITLE;
  
  useEffect(() => {
  if (!selectedSeason || seasonList.length === 0) return;

  // 시즌을 빠르게 바꿀 때 늦게 도착한 이전 시즌 응답이 화면을 덮어쓰지 않도록 함
  let cancelled = false;
  setIsLoading(true);
  setLoadError(false);

  const isLatestSeason = selectedSeason.TITLE === seasonList.at(-1)?.TITLE;

  const summaryPromise = isLatestSeason
    ? gasGet("getCurrentSeasonSummary")
    : fetchUserSummary();

  Promise.all([summaryPromise, fetchSeasonPrevRank()])
    .then(([summary, prevRankList]) => {
      if (cancelled) return;
      const summaryList = Array.isArray(summary) ? summary : [];
      const prevList = Array.isArray(prevRankList) ? prevRankList : [];
      // 최신 시즌: getCurrentSeasonSummary 결과를 그대로 쓴다 (예전 동작).
      // 단, 그 결과가 목록에 있는 "다른(지난) 시즌" 것이면 새 시즌에 아직 경기가 없는 것이므로 비워 둔다.
      const knownTitles = new Set(seasonList.map((s) => s.TITLE));
      const summarySeason = summaryList[0]?.SEASON;
      const seasonUsers = isLatestSeason
        ? (summarySeason && summarySeason !== selectedSeason.TITLE && knownTitles.has(summarySeason) ? [] : summaryList)
        : summaryList.filter(user => user.SEASON === selectedSeason.TITLE);

      // 병합: prevRank
      const merged = seasonUsers.map(user => {
        const rating = toRating(user.RATING_5PT);
        const prev = prevList.find(p => p.SEASON === user.SEASON && p.PLAYER === user.PLAYER);
        return {
          username: user.PLAYER,
          wins: Number(user.TOTAL_WINS),
          druidWins: Number(user.D_WINS || 0),
          oracleWins: Number(user.A_WINS || 0),
          necroWins: Number(user.N_WINS || 0),
          summonerWins: Number(user.S_WINS || 0),
          rank: Number(user.TOTAL_RANK),
          prevRank: prev ? Number(prev.PrevRank) : Number(user.TOTAL_RANK),
          rating,
        };
      });

      // 정렬: 승수 기준
      merged.sort((a, b) => {
        if (b.wins === a.wins) {
          return String(a.username).localeCompare(String(b.username), "ko");
        }
        return b.wins - a.wins;
      });

      setLeaderboard(merged);
      setIsLoading(false);
    })
    .catch((err) => {
      if (cancelled) return;
      console.error("🚨 데이터 로딩 실패:", err);
      setLeaderboard([]);
      setLoadError(true);
      setIsLoading(false);
    });

  return () => {
    cancelled = true;
  };
}, [selectedSeason, seasonList, reloadKey]);

  
  // 👇 이건 .map() 위쪽에 추가해줘 (JSX 밖에서)
  const filteredPlayers = leaderboard.filter((player) => player.rank <= 30);
  //const fiveWinsOrMore = filteredPlayers.filter((player) => player.wins >= 5);
  const oneWinOrMore = filteredPlayers.filter((player) => player.wins >= 1);

  //const playersToDisplay = fiveWinsOrMore.length >= 20 ? fiveWinsOrMore : oneWinOrMore;
  const playersToDisplay = oneWinOrMore;
  
  return (
    <div className="min-h-screen bg-gray-900 text-white p-6 max-md:p-3">
      {/* 네비게이션 바 */}
      <nav className="site-top-nav flex justify-start items-center space-x-6 bg-gray-800 p-2 rounded-lg shadow-md text-lg font-bold tracking-widest pl-4">
          {/* 로고 */}
          <div className="relative w-12 h-12">
          <Image src="/icons/logo.png" alt="Logo" fill className="object-contain" />
          </div>
          
          {/* 네비게이션 버튼 */}
          {[
            { name: "home", path: "/" },
            //{ name: "rule", path: "/rule" },
            { name: "week", path: "/week" },
            { name: "setting", path: "/setting" },
            { name: "user", path: "/user" },
            { name: "history", path: "/history" },
            { name: "ready", path: "/ready" },
            { name: "prize", path: "/prize" }
          ].map(({ name, path }) => (
            <button
              key={name}
              onClick={() => {
                router.push(path); // ✅ 실제로 이동
              }}
              className="w-28 h-8 flex items-center justify-center md:w-36 md:h-10"
              style={{
                backgroundImage: `url('/icons/nav/${name}.png')`,
                backgroundSize: "contain",
                backgroundRepeat: "no-repeat",
                backgroundPosition: "center",
              }}
              onMouseEnter={(e) => e.currentTarget.style.backgroundImage = `url('/icons/nav/${name}_hover.png')`}
              onMouseLeave={(e) => e.currentTarget.style.backgroundImage = `url('/icons/nav/${name}.png')`}
            />
          ))}
      </nav>
      {/* 타이틀 영역 */}     
      {/*<div className="relative w-full h-60">*/}
      <div className="w-full flex justify-center mt-10 max-md:mt-1">
        <Image 
          src="/icons/banner.png" 
          alt="길드 로고"
          width={0}
          height={0}
          sizes="100vw"
          className="w-full max-w-[770px] h-auto object-contain rounded-lg"
        />
      </div>
      
      {/* 순위표 영역 */}
      {/*<div className="mt-8 bg-gray-800 p-8 rounded-lg max-w-5xl mx-auto">*/}
      <div className="mt-8 bg-gray-800 p-8 rounded-lg max-w-3xl mx-auto overflow-x-auto max-md:mt-4 max-md:p-2">

        <div className="flex justify-center -mt-5 max-md:mt-1">
          <img
            src="/images/ranking.jpg" // ⛳ public 디렉토리에 저장된 위치 기준!
            alt="Ranking 타이틀 배너"
            className="w-[250px] max-md:w-[180px] h-auto" // 원하는 너비로 조정
          />
        </div>

        {/* 시즌 선택 드롭다운 (테이블 기준 정렬) */}
        <div className="max-w-3xl mx-auto flex justify-end">
        {seasonList.length > 0 && selectedSeason && (
          <select
            className="bg-gray-800 text-white p-2 rounded"
            value={selectedSeason.TITLE}
            onChange={(e) => {
              const selected = seasonList.find((s) => s.TITLE === e.target.value);
              setSelectedSeason(selected);
            }}
          >
            {seasonList.map((season) => (
              <option key={season.TITLE} value={season.TITLE}>
                {season.TITLE}
              </option>
            ))}
          </select>
        )}
        </div>
        {/*<table className="w-full border-collapse border border-gray-700 text-center">*/}
        <table className="table-auto w-full border-collapse border border-gray-700 text-sm md:text-base text-center">
          <thead>
            <tr className="border-b border-gray-700 bg-gray-800">
              <th className="px-5 max-md:px-1 py-3 border-r border-gray-600 text-center whitespace-nowrap">순위</th>
              <th className="max-md:hidden px-5 max-md:px-1 py-3 border-r border-gray-600 text-center whitespace-nowrap">변동</th>
              <th className="px-5 max-md:px-1 py-3 border-r border-gray-600 text-center whitespace-nowrap">아이디</th>
              <th className="px-3 max-md:px-1 py-3 border-r border-gray-600 text-center whitespace-nowrap">승수</th>
              <th className="px-6 max-md:px-1 py-3 border-r border-gray-600 text-center whitespace-nowrap">평점</th>
              <th className="px-5 max-md:px-1 py-3 text-center whitespace-nowrap">클래스별 승수</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              // ✅ 데이터 로딩 중
              <tr>
                <td colSpan="6" className="text-center py-6 text-gray-400">
                  🚀 랭킹 데이터를 불러오는 중입니다...
                </td>
              </tr>
            ) : loadError ? (
              // ✅ 불러오기 실패 (빈 결과와 구분)
              <tr>
                <td colSpan="6" className="py-4">
                  <LoadError message="랭킹 데이터를 불러오지 못했습니다." onRetry={() => setReloadKey((k) => k + 1)} />
                </td>
              </tr>
            ) : playersToDisplay.length === 0 ? (
              // ✅ 필터링 결과 없음
              <tr>
                <td colSpan="6" className="text-center py-6 text-gray-400">
                  😢 해당 시즌에는 조건을 만족하는 랭킹 유저가 없습니다.
                </td>
              </tr>
            ) : (
              // ✅ 정상 랭킹 출력
              playersToDisplay.map((player) => (
                <tr
                  key={player.username}
                  className={`border-b border-gray-700 text-sm text-center ${
                    player.rank <= 3 ? "text-yellow-400 font-bold" : "text-white"
                  } hover:bg-gray-700 transition duration-200`}
                >
                  <td className="max-md:px-1 px-3 py-3 border-r border-gray-600 whitespace-nowrap text-lg font-semibold">
                    {player.rank <= 3 ? (
                      <div className="relative w-10 h-10 mx-auto">
                        <Image
                          src={`/icons/rank/${player.rank}.png`}
                          alt={`Rank ${player.rank}`}
                          fill
                          className="object-contain"
                        />
                      </div>
                    ) : (
                      player.rank
                    )}
                    {/* 폰에서는 변동 칸을 숨기고 순위 아래에 작게 표시 */}
                    <div className="md:hidden relative w-3 h-3 mx-auto mt-1">
                      <Image
                        src={getRankChangeIcon(player.rank, player.prevRank ?? player.rank, isCurrentSeason)}
                        alt="변동"
                        fill
                        className="object-contain"
                      />
                    </div>
                  </td>
                  <td className="max-md:hidden max-md:px-1 px-6 py-3 border-r border-gray-600 whitespace-nowrap">
                    <div className="relative w-4 h-4 mx-auto">
                      <Image
                        src={getRankChangeIcon(
                          player.rank,
                          player.prevRank ?? player.rank,
                          isCurrentSeason
                        )}
                        alt="변동"
                        fill
                        className="object-contain"
                      />
                    </div>
                  </td>
                  <td className="max-md:px-1 px-4 py-2 border-r border-gray-600 whitespace-nowrap">
                    <div className="flex md:flex-row items-center space-x-3 max-md:space-x-1.5">
                      <UserProfileImage username={player.username} />
                      <span
                        className="text-sm font-medium cursor-pointer hover:underline"
                        onClick={() => {
                          const popupUrl = `/user-popup?name=${encodeURIComponent(player.username)}&season=${encodeURIComponent(selectedSeason?.TITLE || "")}`;
                          window.open(popupUrl, "userPopup", "width=900,height=800,left=100,top=100,toolbar=no,location=no,status=no,menubar=no,scrollbars=no,resizable=no");
                        }}
                      >
                        {player.username}
                      </span>
                    </div>
                  </td>
                  <td className="max-md:px-1 px-6 py-3 text-sm font-semibold border-r border-gray-600 whitespace-nowrap">
                    {player.wins}
                  </td>
                  <td className="max-md:px-1 px-4 py-2 border-r border-gray-600 whitespace-nowrap text-sm font-semibold">
                     {player.rating !== null ? (
                      <>
                        <img
                          src={
                            player.rating === 5.0
                              ? "/images/무지개별.png"
                              : player.rating >= 4.0
                              ? "/images/금별.png"
                              : "/images/은별.png"
                          }
                          alt="rating-star"
                          className="inline w-5 h-5 mr-2 -mt-0.5 max-md:w-4 max-md:h-4 max-md:mr-0.5" // 크기/간격 조정
                        />
                        {player.rating.toFixed(1)}
                      </>
                    ) : (
                      "-"
                    )}
                  </td>
                  <td className="max-md:px-1 px-4 py-2 border-gray-600 whitespace-nowrap border-l">
                    <div className="flex flex-wrap justify-start space-x-1 md:space-x-3 max-md:grid max-md:grid-cols-2 max-md:space-x-0 max-md:gap-x-2 max-md:gap-y-1">
                      {player.druidWins > 0 && (
                        <div className="flex items-center space-x-1">
                          <ClassIcon src="/icons/classes/druid.jpg" alt="Druid" />
                          <span className="text-1xl">{player.druidWins}</span>
                        </div>
                      )}
                      {player.oracleWins > 0 && (
                        <div className="flex items-center space-x-1">
                          <ClassIcon src="/icons/classes/oracle.jpg" alt="Oracle" />
                          <span className="text-1xl">{player.oracleWins}</span>
                        </div>
                      )}
                      {player.necroWins > 0 && (
                        <div className="flex items-center space-x-1">
                          <ClassIcon src="/icons/classes/necro.jpg" alt="Necro" />
                          <span className="text-1xl">{player.necroWins}</span>
                        </div>
                      )}
                      {player.summonerWins > 0 && (
                        <div className="flex items-center space-x-1">
                          <ClassIcon src="/icons/classes/summoner.jpg" alt="Summoner" />
                          <span className="text-1xl">{player.summonerWins}</span>
                        </div>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ✅ 유저 프로필 이미지 컴포넌트 (onError 처리)
function UserProfileImage({ username }) {
  const [imgSrc, setImgSrc] = useState(`/icons/users/웹_${username}.jpg`);

  return (
    <div className="relative w-8 h-8 max-md:w-6 max-md:h-6 shrink-0 overflow-hidden">
      <Image 
        src={imgSrc} 
        alt={username} 
        fill 
        className="object-contain" 
        onError={() => setImgSrc("/icons/users/default.png")} // 기본 이미지 처리
      />
    </div>
  );
}

// ✅ 클래스 아이콘 컴포넌트 (onError 필요 없음)
function ClassIcon({ src, alt }) {
  return (
    <div className="relative w-8 h-8 max-md:w-5 max-md:h-5">
      <Image src={src} alt={alt} fill className="object-contain" />
    </div>
  );
}

function getRankChangeIcon(current, prev, isCurrentSeason = true) {
  if (!isCurrentSeason) return "/icons/rank/same.png";

  const currentRank = Number(current);
  const previousRank = Number(prev);

  //console.log(`👉 비교(Number): 현재 ${currentRank}, 이전 ${previousRank}`);

  if (currentRank < previousRank) return "/icons/rank/up.png";
  if (currentRank > previousRank) return "/icons/rank/down.png";
  return "/icons/rank/same.png";
}


