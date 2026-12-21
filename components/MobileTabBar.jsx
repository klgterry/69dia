"use client";

// 모바일(폰) 전용 하단 탭바.
// 사이트는 ViewportFixer가 viewport를 width=1024로 고정하기 때문에 폰에서는 화면 전체가
// 약 1/2.6 크기로 축소되어 보인다. 그래서 탭바 크기를 (1024 / 실제 화면 폭) 배율로 키워
// 손가락으로 누르기 좋은 실제 크기(높이 약 64px)로 보이게 한다. PC에서는 렌더링하지 않는다.

import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Trophy, Flame, Swords, Users, Menu, Shuffle, BookOpen, Gift, X } from "lucide-react";

const LAYOUT_WIDTH = 1024; // app/ViewportFixer.js 의 기본 width (clientWidth 를 못 읽을 때만 사용)
const PHONE_MAX_WIDTH = 768;

export const MAIN_TABS = [
  { label: "랭킹", path: "/", Icon: Trophy },
  { label: "주간", path: "/week", Icon: Flame },
  { label: "전적", path: "/history", Icon: Swords },
  { label: "플레이어", path: "/user", Icon: Users },
];

export const MORE_TABS = [
  { label: "팀 생성", path: "/ready", Icon: Shuffle },
  { label: "가이드", path: "/setting", Icon: BookOpen },
  { label: "상품", path: "/prize", Icon: Gift },
];

// 폰이면 (1024 / 실제 화면 폭) 배율, 아니면 0. MobileHeader 와 같이 쓴다.
export function usePhoneScale() {
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const update = () => {
      const w = window.screen?.width || 0;
      const isPhone =
        w > 0 && w < PHONE_MAX_WIDTH && window.matchMedia("(pointer: coarse)").matches;
      // 실제로 그려지는 화면 폭(1024 고정 페이지면 1024, 폰 레이아웃 페이지면 화면 폭) 기준 배율
      const layout = document.documentElement.clientWidth || LAYOUT_WIDTH;
      setScale(isPhone ? layout / w : 0);
    };
    update();
    window.addEventListener("resize", update);
    window.addEventListener("orientationchange", update);
    return () => {
      window.removeEventListener("resize", update);
      window.removeEventListener("orientationchange", update);
    };
  }, []);
  return scale;
}

export default function MobileTabBar() {
  const pathname = usePathname();
  const router = useRouter();
  const scale = usePhoneScale(); // 0 = 폰 아님(렌더링 안 함)
  const [moreOpen, setMoreOpen] = useState(false);

  // 하단 탭바가 보이는 동안에는 상단 탭(.site-top-nav)을 숨긴다 (globals.css)
  const visible = scale > 0 && !pathname?.startsWith("/user-popup");
  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("has-mobile-tabbar", visible);
    return () => root.classList.remove("has-mobile-tabbar");
  }, [visible]);

  // 페이지 이동 시 더보기 닫기
  useEffect(() => setMoreOpen(false), [pathname]);

  if (!scale || pathname?.startsWith("/user-popup")) return null;

  const px = (n) => `${n * scale}px`;
  const isActive = (path) => (path === "/" ? pathname === "/" : pathname?.startsWith(path));
  const moreActive = MORE_TABS.some((t) => isActive(t.path));
  const go = (path) => {
    setMoreOpen(false);
    if (path !== pathname) router.push(path);
  };

  const tabStyle = (active) => ({
    flex: 1,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: px(3),
    fontSize: px(11),
    fontWeight: active ? 700 : 500,
    color: active ? "#f5c66b" : "#9aa3b2",
    background: "none",
    border: "none",
  });

  return (
    <>
      {/* 하단 탭바에 내용이 가려지지 않도록 페이지 맨 아래에 푸터와 같은 색의 여백을 둔다 */}
      <div aria-hidden style={{ height: px(80), background: "#0f172a" }} />
      {moreOpen && (
        <div
          onClick={() => setMoreOpen(false)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", zIndex: 60 }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: 0,
              right: 0,
              bottom: px(64),
              background: "#161b26",
              borderTop: "1px solid #2a3142",
              borderRadius: `${px(16)} ${px(16)} 0 0`,
              padding: `${px(12)} ${px(16)} ${px(16)}`,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: px(8),
                fontSize: px(14),
                color: "#9aa3b2",
              }}
            >
              <span>더보기</span>
              <button onClick={() => setMoreOpen(false)} aria-label="닫기" style={{ color: "#9aa3b2" }}>
                <X size={20 * scale} />
              </button>
            </div>
            {MORE_TABS.map(({ label, path, Icon }) => {
              const active = isActive(path);
              return (
                <button
                  key={path}
                  onClick={() => go(path)}
                  style={{
                    width: "100%",
                    display: "flex",
                    alignItems: "center",
                    gap: px(12),
                    padding: `${px(12)} ${px(8)}`,
                    fontSize: px(16),
                    fontWeight: active ? 700 : 500,
                    color: active ? "#f5c66b" : "#e5e7eb",
                    borderRadius: px(10),
                    background: active ? "rgba(245,198,107,0.08)" : "none",
                  }}
                >
                  <Icon size={22 * scale} />
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <nav
        aria-label="모바일 메뉴"
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          height: px(64),
          display: "flex",
          background: "#11151e",
          borderTop: "1px solid #2a3142",
          zIndex: 70,
        }}
      >
        {MAIN_TABS.map(({ label, path, Icon }) => {
          const active = isActive(path);
          return (
            <button key={path} onClick={() => go(path)} style={tabStyle(active)}>
              <Icon size={22 * scale} strokeWidth={active ? 2.4 : 1.8} />
              {label}
            </button>
          );
        })}
        <button onClick={() => setMoreOpen((v) => !v)} style={tabStyle(moreOpen || moreActive)}>
          <Menu size={22 * scale} strokeWidth={moreOpen || moreActive ? 2.4 : 1.8} />
          더보기
        </button>
      </nav>
    </>
  );
}
