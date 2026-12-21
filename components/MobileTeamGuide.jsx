"use client";

// 팀 생성 사용법 (폰 전용). PC는 /team_manual.png 이미지를 그대로 사용
const STEPS = [
  {
    img: "/guide/mobile/1_input.jpg",
    title: "8명 선택",
    body: ["즐겨찾기에서 플레이어 8명을 눌러 입력합니다.", "※ 목록에 없는 경우에는 입력칸에 직접 입력하세요."],
  },
  {
    img: "/guide/mobile/2_class.jpg",
    title: "클래스 고정 (선택)",
    body: [
      "특정 클래스로 고정하고 싶으면 💎 버튼을 눌러 고정할 클래스를 1개 이상 체크하고 [확인]을 누릅니다.",
      "※ 선택하지 않으면 등록한 클래스 기준으로 동작합니다.",
    ],
  },
  {
    img: "/guide/mobile/3_mix.jpg",
    title: "팀 생성",
    body: [
      "[MIX!] 버튼으로 팀을 생성합니다.",
      "[생성결과 복사]를 누르면 클립보드에 복사되어 인게임 채팅창에 붙여넣을 수 있습니다.",
    ],
  },
  {
    img: "/guide/mobile/4_team.jpg",
    title: "순서 변경",
    body: [
      "왼쪽 초상화 순서(드 → 어 → 넥 → 슴)가 캐릭터 픽 순서입니다.",
      "이름 칸을 누르면 플레이어를 바꿔 클래스별 순서를 변경할 수 있습니다.",
    ],
  },
  {
    img: "/guide/mobile/5_score.jpg",
    title: "결과 등록",
    body: [
      "게임이 끝나면 각 팀의 score를 선택한 뒤 [스코어 복사]를 누릅니다.",
      "69 내부 Discord 아무 채팅창에 붙여넣고 엔터를 치면 결과 등록 화면으로 넘어갑니다.",
    ],
  },
];

export default function MobileTeamGuide({ onClose }) {
  return (
    <div className="fixed inset-0 z-[90] bg-gray-950 flex flex-col">
      <div className="flex items-center justify-between px-4 py-3 border-b border-gray-700 bg-gray-900">
        <h2 className="text-lg font-bold text-yellow-300">팀 생성 사용법</h2>
        <button onClick={onClose} className="text-white text-2xl px-2" aria-label="닫기">
          ✕
        </button>
      </div>
      <ol className="flex-1 overflow-y-auto px-4 py-4 space-y-6 pb-28">
        {STEPS.map((step, i) => (
          <li key={step.title} className="bg-gray-900 border border-gray-700 rounded-xl overflow-hidden">
            <div className="flex items-center gap-2 px-3 pt-3">
              <span className="w-7 h-7 shrink-0 rounded-full bg-green-500 text-black font-bold flex items-center justify-center">
                {i + 1}
              </span>
              <span className="font-bold text-white">{step.title}</span>
            </div>
            <ul className="px-3 py-2 space-y-1 text-sm text-gray-200 leading-relaxed">
              {step.body.map((line) => (
                <li key={line} className={line.startsWith("※") ? "text-sky-300" : ""}>
                  {line}
                </li>
              ))}
            </ul>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={step.img} alt={`${i + 1}. ${step.title}`} className="w-full block border-t border-gray-700" />
          </li>
        ))}
      </ol>
    </div>
  );
}
