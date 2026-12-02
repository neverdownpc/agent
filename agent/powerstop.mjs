// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 다시 켜진 뒤 멈춘 세션(처음엔 정전만(전수조사), 같은 날 「PC·앱이 다시 켜진 뒤」로 넓힘)
// 다시 켜짐 = PC가 다시 켜짐(boot — 정전·윈도 업데이트·블루스크린·직접 다시 시작 모두) 또는 Claude 앱이 다시 켜짐(claude_app_restarted — 업데이트·충돌·NeverDownPC가 다시 켬)
// 그 직전 10분 안에 일하던 중이었고(「하던 중 멈춤」) 다시 켜진 뒤 사람이 말을 안 보낸 세션 — 예약 작업 실행 세션은 빼요(Claude 앱이 따라 돌려요)
// 다시 켜짐이 없는 그냥 「하던 중 멈춤」은 안 셈(사람이 멈췄거나 오류일 수 있어서)
// 서버로는 세션의 표시(다시 켜진 시각 powerStop · 무엇이 다시 켜졌는지 powerWhy pc|app)만 · 세션 번호 전체는 PC 안에서만(hb power-stalled → 도우미)
// 이름(powerStop·claude_power·hb power-stalled)은 정전만 셀 때 지은 것을 그대로 씀
export const POWER_WINDOW_MS = 24 * 3600e3, WORK_BEFORE_MS = 10 * 60e3;

// 가장 최근의 다시 켜짐: { t(ms), why: "pc"|"app" } · 12시간 안 · Claude 앱이 다시 켜진 ±10분 안에 PC 켜짐이 있으면 PC로(로그인 뒤 앱이 켜진 것) — 시각은 PC 켜진 때
export function restartOf(events, now = Date.now()) {
  const evs = (Array.isArray(events) ? events : []).filter((e) => e && e.t && now - Date.parse(e.t) < POWER_WINDOW_MS); // 24시간(2026-12-03 — 주간 한도가 풀리기를 기다리는 동안 12시간을 넘겨 「다시 켜진 뒤 이어서」를 놓친 일)
  const at = (k) => evs.filter((e) => e.kind === k).map((e) => Date.parse(e.t)).filter(Number.isFinite).sort((a, b) => b - a);
  const boots = at("boot"), apps = at("claude_app_restarted");
  const R = Math.max(boots[0] || 0, apps[0] || 0);
  if (!R) return null;
  if (boots[0] === R) return { t: R, why: "pc" };
  const b = boots.find((x) => x <= R && R - x <= 10 * 60e3);
  return b ? { t: b, why: "pc" } : { t: R, why: "app" };
}
// 옛 이름(정전 뒤 부팅 시각) — 이제 다시 켜진 시각
export function powerBoot(events, now = Date.now()) { const r = restartOf(events, now); return r ? r.t : null; }

// sessions(readAppSessions 결과 — _uf: 사람 마지막 말 시각 ms · _lid: local_ 번호)에 표시를 붙이고, 고른 세션을 돌려줌
export function markPowerStops(sessions, events, now = Date.now()) {
  const r = restartOf(events, now);
  if (!r || now - r.t > POWER_WINDOW_MS) return [];
  const B = r.t, ts = (q) => Date.parse(q.state === "stopped" ? q.since : q.at);
  const before = (sessions || []).filter((q) => q && !q.scheduled && Number.isFinite(ts(q)) && ts(q) < B);
  if (!before.length) return [];
  const T = Math.max(...before.map(ts)); // 꺼지기(앱이 닫히기) 직전 마지막 움직임 ≈ 꺼진 때
  const out = before.filter((q) => q.state === "stopped" && ts(q) >= T - WORK_BEFORE_MS && !(q._uf && q._uf >= B));
  for (const q of out) { q.powerStop = new Date(B).toISOString(); q.powerWhy = r.why; if (q._lid) q._lidPw = q._lid; }
  return out;
}
