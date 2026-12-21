"use client";

import { useEffect } from "react";

// 상단 탭은 마우스를 올릴 때 배경을 *_hover.png로 바꾼다.
// 그 이미지를 처음 쓰는 순간에 내려받으면, 받는 동안 버튼이 잠깐 비어 보인다.
// 페이지가 뜨면 미리 받아 두어 브라우저 캐시에서 바로 바뀌게 한다.
const NAV_NAMES = ["home", "week", "setting", "user", "history", "ready", "prize", "rule"];

export default function NavImagePreloader() {
  useEffect(() => {
    for (const name of NAV_NAMES) {
      for (const suffix of ["", "_hover"]) {
        const img = new Image();
        img.src = `/icons/nav/${name}${suffix}.png`;
      }
    }
  }, []);
  return null;
}
