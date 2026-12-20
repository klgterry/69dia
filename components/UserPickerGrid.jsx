"use client";

import { useMemo, useState } from "react";

/**
 * 유저 선택 버튼 묶음 (PLAYER 탭, RESULT 탭 상대전적에서 같이 사용)
 * - 같은 너비의 칸으로 정렬, 긴 이름은 말줄임
 * - 이름 검색
 * - 선택된 유저 강조
 */
export default function UserPickerGrid({
  users = [],
  selected = [],
  onSelect,
  columns = 8,
  maxHeight = 260,
  placeholder = "이름 검색",
  searchable = true,
  framed = true,
}) {
  const [query, setQuery] = useState("");
  const selectedSet = useMemo(() => new Set(selected.filter(Boolean)), [selected]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => String(u).toLowerCase().includes(q));
  }, [users, query]);

  return (
    <div
      className={
        framed ? "w-full rounded-lg border border-[#4a3f2c] bg-[#1b1f2a]/90 p-3 shadow-inner" : "w-full"
      }
    >
      {searchable && (
      <div className="mb-3 flex items-center gap-3">
        <div className="relative flex-1">
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            className="w-full rounded-md border border-[#4a3f2c] bg-[#11141b] px-3 py-1.5 text-sm text-gray-100 placeholder-gray-500 outline-none focus:border-amber-500"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery("")}
              className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-white"
              aria-label="검색어 지우기"
            >
              ✕
            </button>
          )}
        </div>
        <span className="shrink-0 text-xs text-gray-400">
          {filtered.length}
          {query ? ` / ${users.length}` : ""}명
        </span>
      </div>
      )}

      <div
        className="grid gap-1.5 overflow-y-auto pr-1"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, maxHeight }}
      >
        {filtered.map((u) => {
          const isSelected = selectedSet.has(u);
          return (
            <button
              key={u}
              type="button"
              title={u}
              onClick={() => onSelect?.(u)}
              className={`truncate rounded-md border px-2 py-1.5 text-sm transition-colors duration-150 ${
                isSelected
                  ? "border-amber-400 bg-amber-600 font-semibold text-black"
                  : "border-[#3a4150] bg-[#262c3a] text-gray-200 hover:border-amber-500 hover:bg-[#323a4c] hover:text-amber-200"
              }`}
            >
              {u}
            </button>
          );
        })}
        {filtered.length === 0 && (
          <p className="text-sm text-gray-400" style={{ gridColumn: "1 / -1" }}>
            검색 결과가 없습니다.
          </p>
        )}
      </div>
    </div>
  );
}
