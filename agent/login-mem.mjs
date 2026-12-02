// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 로그인 풀림 · 메모리 폭주
// 판단만 하는 작은 함수들 — 에이전트(agent.mjs)가 30초·5초마다 부르고, 시험(relay/loginmemtest.mjs)이 따로 부름

// 로그인 다시 시도 표시: 폰 「Claude로 다시 시도」가 채우는 첫 말과 도우미가 멈춘 세션에 보내는 말 앞에 붙음
export const LOGIN_RETRY_MARKS = ["[NeverDownPC 로그인 다시 시도]", "[NeverDownPC login retry]", "[NeverDownPC ログイン再試行]"]; // 일본어
export const LOGIN_GRACE_MS = 10 * 60e3; // 저절로 다시 붙는 일이 있어서(이 PC 9/3 — 5분 뒤 같은 세션 정상) 10분 기다렸다가 알림

// 로그인 풀림 단계(시각은 ms): since = 처음 멈춘 때 · lastFail = 가장 늦은 「로그인 만료」 · retryAt = 가장 늦은 다시 시도 표시 · appStart = Claude 앱이 마지막으로 켜진 때
//   retry    — 아직 다시 시도 전 → 「Claude로 다시 시도」
//   trying   — 다시 시도를 보냈고 그 뒤 새 실패는 없음(답 기다리는 중)
//   relaunch — 다시 시도도 막힘 → 「Claude 앱 다시 켜기」
//   retry2   — 막힌 뒤 앱이 다시 켜짐 → 한 번 더 「다시 시도」
//   login    — 앱을 다시 켠 뒤 다시 시도해도 막힘 → 진짜 로그아웃, PC 앞에서 로그인(단추 없음 · 「왜 폰에서 안 되나요」)
export function loginStage({ since, lastFail, retryAt, appStart }) {
  if (!(retryAt > since)) return "retry";
  if (!(lastFail > retryAt)) return "trying";
  if (appStart > lastFail) return "retry2";
  if (appStart > since && appStart < retryAt) return "login";
  return "relaunch";
}
// 살아난 뒤 누가 살렸나: 다시 시도 뒤면 NeverDownPC(앱을 다시 켠 뒤였으면 relaunch), 아니면 PC 앞에서(pc)
export function loginBackBy({ since, retryAt, appStart }) {
  if (!(retryAt > since)) return "pc";
  return appStart > since && appStart < retryAt ? "relaunch" : "retry";
}

// 메모리: 남은 RAM이 전체의 10% 아래로 10분 넘게 → 한 번 알림(6시간에 한 번까지) · 15% 넘게 돌아오면 끝(오락가락 막기)
export const MEM_LOW = 0.10, MEM_OK = 0.15, MEM_HOLD_MS = 10 * 60e3, MEM_GAP_MS = 6 * 3600e3;
// st: { lowSince, alerted, lastAlertAt } · o: { memAvailMb, memTotalMb } → { st, fire }(fire = 지금 알릴 때 true)
export function memStep(st, o, now) {
  const s = { lowSince: null, alerted: false, lastAlertAt: 0, ...(st || {}) };
  const tot = Number(o && o.memTotalMb), av = Number(o && o.memAvailMb);
  if (!(tot > 0) || !Number.isFinite(av)) return { st: s, fire: false };
  if (av < tot * MEM_LOW) {
    if (!s.lowSince) s.lowSince = now;
    if (!s.alerted && now - s.lowSince >= MEM_HOLD_MS && (!s.lastAlertAt || now - s.lastAlertAt >= MEM_GAP_MS)) { s.alerted = true; s.lastAlertAt = now; return { st: s, fire: true }; }
  } else if (av >= tot * MEM_OK) { s.lowSince = null; s.alerted = false; }
  return { st: s, fire: false };
}
// 가장 많이 쓰는 묶음(이미 서버로 보내는 「RAM 많이 쓴 묶음」에서 — 윈도 자체는 빼고)
export function topGroup(snap) {
  const g = (snap && Array.isArray(snap.groups) ? snap.groups : []).filter((x) => x && x.g && x.g !== "windows" && Number(x.mb) > 0).sort((a, b) => b.mb - a.mb)[0];
  return g ? { top: String(g.g).slice(0, 20), topMb: Math.round(g.mb) } : {};
}
