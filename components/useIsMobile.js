"use client";

import { useEffect, useState } from "react";

// 화면 폭이 768px 미만(폰 레이아웃)인지. Tailwind 의 max-md 와 같은 기준.
export default function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 767px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);
  return isMobile;
}
