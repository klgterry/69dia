"use client";

// 폰 전용 상단 헤더: 로고 + 사이트 이름 + 현재 탭 이름.
// 폰에서는 상단 이미지 탭(.site-top-nav)을 숨기므로 그 자리를 채운다. PC에서는 렌더링하지 않는다.
// 크기는 MobileTabBar 와 같은 배율(usePhoneScale)로 키운다.

import Image from "next/image";
import { usePathname } from "next/navigation";
import { MAIN_TABS, MORE_TABS, usePhoneScale } from "./MobileTabBar";

export default function MobileHeader() {
  const pathname = usePathname();
  const scale = usePhoneScale();
  if (!scale || pathname?.startsWith("/user-popup")) return null;

  const px = (n) => `${n * scale}px`;
  const current = [...MAIN_TABS, ...MORE_TABS].find((t) =>
    t.path === "/" ? pathname === "/" : pathname?.startsWith(t.path)
  );

  return (
    <header
      style={{
        position: "sticky",
        top: 0,
        zIndex: 50,
        display: "flex",
        alignItems: "center",
        gap: px(10),
        height: px(56),
        padding: `0 ${px(16)}`,
        background: "#11151e",
        borderBottom: "1px solid #2a3142",
      }}
    >
      <div style={{ position: "relative", width: px(32), height: px(32), flexShrink: 0 }}>
        <Image src="/icons/logo.png" alt="69 내전기록실" fill className="object-contain" />
      </div>
      <span style={{ fontSize: px(17), fontWeight: 700, color: "#f5c66b", letterSpacing: "-0.01em" }}>
        69 내전기록실
      </span>
      {current && (
        <span style={{ marginLeft: "auto", fontSize: px(15), fontWeight: 600, color: "#9aa3b2" }}>
          {current.label}
        </span>
      )}
    </header>
  );
}
