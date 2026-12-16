import { useEffect, useState } from "react";

// ponytail: mirrors ops/expo/targets.mjs (ids must match); the worker file is outside the Vite build.
const projects = [
  { id: "neurovector", name: "유로벡터", pitch: "드론 배송 시뮬레이션. 주문하면 Gazebo 속 드론이 장애물을 인식하며 날아갑니다.", url: "https://neurovector-sim.forge-lang.org/#/home" },
  { id: "forge", name: "포지랭", pitch: "직접 만든 프로그래밍 언어. 브라우저에서 바로 코드를 컴파일해 실행해 보세요.", url: "https://forge-lang.org/play" },
  { id: "chatgend", name: "ChatGend", pitch: "실시간 대화와 번역을 돕는 AI 채팅.", url: "https://chatgend.helloworld0822.xyz/" },
  { id: "dayflow", name: "DayFlow", pitch: "AI가 하루 일정을 함께 짜 주는 플래너.", url: "https://dayflow.helloworld0822.xyz/" },
  { id: "mines", name: "멀티 지뢰찾기", pitch: "둘이 번갈아 칸을 여는 실시간 대전 지뢰찾기.", url: "https://mines.helloworld0822.xyz/" },
  { id: "instadetective", name: "맞팔탐정", pitch: "내 인스타그램 맞팔·언팔을 내 브라우저 안에서만 분석하는 크롬 확장.", url: "https://instadetective.helloworld0822.xyz/" },
  { id: "portfolio", name: "포트폴리오", pitch: "이 모든 프로젝트를 만든 사람과 과정을 소개합니다.", url: "https://portfolio.helloworld0822.xyz/" },
];

// Static, already-live services stay clickable without a usable status entry.
const fallbackLive = new Set(["forge", "portfolio"]);
const STATUS_URL = "https://status.helloworld0822.xyz/status.json";
// Worker marks entries older than 90s down; 30s extra tolerates visitor clock skew.
const FRESH_MS = 120_000;

type Status = Record<string, boolean>;

// Keep only well-formed, fresh entries ({ up: boolean, at: epoch ms }); everything else counts as absent.
function parseStatus(data: unknown, now: number): Status | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const status: Status = {};
  for (const [id, entry] of Object.entries(data)) {
    const { up, at } = (entry ?? {}) as { up?: unknown; at?: unknown };
    if (typeof up === "boolean" && typeof at === "number" && at <= now + 30_000 && now - at <= FRESH_MS) status[id] = up;
  }
  return status;
}

export default function Expo() {
  const [status, setStatus] = useState<Status | null>(null);

  useEffect(() => {
    const load = () => fetch(STATUS_URL, { cache: "no-store" }).then(r => r.ok ? r.json() : null).then(data => setStatus(parseStatus(data, Date.now()))).catch(() => setStatus(null));
    load();
    const timer = setInterval(load, 30_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <main className="stitch-layout py-8">
      <header className="mb-6">
        <h1 className="section-heading">전시 프로젝트</h1>
        <p className="section-description">체험 가능으로 표시된 카드를 눌러 바로 열어 보세요.</p>
      </header>
      <ul className="grid gap-4 sm:grid-cols-2">
        {projects.map(p => {
          const s = status?.[p.id];
          const available = s ?? fallbackLive.has(p.id);
          return (
            <li key={p.id} className="flex flex-col gap-3 rounded-2xl border border-border-subtle bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-semibold text-primary">{p.name}</h2>
                <span className={`rounded px-2 py-0.5 text-xs ${available ? "bg-surface-subtle text-secondary" : "bg-surface-container text-outline"}`}>
                  {available ? "체험 가능" : s === false ? "점검 중" : "준비 중"}
                </span>
              </div>
              <p className="text-sm text-ink-muted">{p.pitch}</p>
              {available
                ? <a className="mt-auto self-start rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-on-primary" href={p.url} target="_blank" rel="noreferrer">바로 체험 →</a>
                : <span className="mt-auto self-start rounded-lg bg-surface-container px-4 py-2 text-sm text-outline">지금은 열 수 없어요</span>}
            </li>
          );
        })}
      </ul>
    </main>
  );
}
