// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 사용 한도가 아직 안 풀렸는지(한도 중 도우미 부탁이 날마다 실패하던 일)
// 세션 목록(readAppSessions)에서 「한도로 멈춤」이고 풀리는 시각이 아직 안 지난(+1분) 것 중 가장 늦은 시각(ms) · 없으면 0
// 풀리는 시각을 모르는 한도는 멈춘 지 5시간까지만 한도 중으로 봄
export function claudeLimitUntil(sessions, now = Date.now()) {
  let u = 0;
  for (const q of Array.isArray(sessions) ? sessions : []) {
    if (!q || q.state !== "limited" || !q.limit) continue;
    const t = Date.parse(q.limit.until || "");
    if (Number.isFinite(t)) { if (now < t + 60e3 && t + 60e3 > u) u = t + 60e3; }
    else { const s = Date.parse(q.since || ""); if (Number.isFinite(s) && now - s < 5 * 3600e3 && s + 5 * 3600e3 > u) u = s + 5 * 3600e3; }
  }
  return u;
}
// 잠들지 않게 붙잡을 때: 한도로 멈춘 세션(예약 실행 빼고)의 풀리는 시각 30분 전 ~ 30분 뒤(풀린 뒤 이어서 하기·Remote Control 복구가 돌 수 있게)
export function limitHold(sessions, now = Date.now()) {
  return (Array.isArray(sessions) ? sessions : []).some((q) => { if (!q || q.state !== "limited" || q.scheduled || !q.limit) return false; const t = Date.parse(q.limit.until || ""); return Number.isFinite(t) && now >= t - 30 * 60e3 && now < t + 30 * 60e3; });
}
