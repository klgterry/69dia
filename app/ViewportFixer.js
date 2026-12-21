'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';

// 폰 레이아웃(반응형)이 준비된 페이지. 폰에서는 이 페이지들만 실제 화면 폭(device-width)으로 그리고,
// 나머지 페이지는 지금처럼 width=1024 로 그려서 폰에서 통째로 축소해 보여준다.
// 페이지를 폰 레이아웃으로 손볼 때마다 여기에 경로를 추가한다.
export const RESPONSIVE_PATHS = ['/', '/week', '/history', '/user', '/setting', '/prize', '/ready'];

const PHONE_MAX_WIDTH = 768;

export function isResponsivePath(pathname) {
  return RESPONSIVE_PATHS.includes(pathname || '/');
}

export default function ViewportFixer() {
  const pathname = usePathname();

  useEffect(() => {
    const w = window.screen?.width || 0;
    const isPhone = w > 0 && w < PHONE_MAX_WIDTH;
    const content =
      isPhone && isResponsivePath(pathname)
        ? 'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no'
        : 'width=1024, user-scalable=no, maximum-scale=1';

    let meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.name = 'viewport';
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', content);
    // 탭바/헤더가 새 화면 폭에 맞춰 크기를 다시 계산하도록 알림
    requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    const t = setTimeout(() => window.dispatchEvent(new Event('resize')), 150);
    return () => clearTimeout(t);
  }, [pathname]); // ✅ 경로 변경될 때마다 다시 적용

  return null;
}
