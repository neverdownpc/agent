// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 「살린 것」 날짜별 숫자 — PC의 사건 기록(events.jsonl)에서 직접 셈
// 중계 서버는 사건을 최근 것만 두고, 에이전트가 다시 켜질 때 최근 사건을 다시 보내서 서버 쪽 셈이 부풀 수 있어요.
// 그래서 PC가 날짜(UTC)마다 종류별 개수만 보내고, 서버는 그 날들의 「살린 것」을 이 값으로 맞춰요. 이름·번호·글자는 없어요.
import crypto from "node:crypto";

export const HEAL_KINDS = ["rc", "login", "sched", "app", "cx"];
export const HEAL_DAYS_MAX = 400;
const HEAL_RE = /"kind":"(claude_rc_back|heal_sched_rerun|heal_relaunch_claude|claude_login_back|auto_done)"/;

// 서버의 셈과 같은 규칙: 작업 세션(NeverDownPC가 다시 붙임) · 로그인 풀린 세션(다시 시도·앱 다시 켜기) · 예약 작업 다시 돌림 · Claude 앱 다시 켜기 · ChatGPT 앱·폰 연결 살리기
export function healOf(e) {
  if (!e || typeof e.kind !== "string") return null;
  const d = e.detail || {};
  if (e.kind === "auto_done") return d.r === "ok" && (d.a === "codex_app" || d.a === "codex_rc") ? ["cx", 1] : null;
  if (e.kind === "claude_rc_back") return d.by === "neverdownpc" ? ["rc", 1] : null;
  if (e.kind === "heal_sched_rerun") return ["sched", 1];
  if (e.kind === "heal_relaunch_claude") return ["app", 1];
  if (e.kind === "claude_login_back") return d.by === "retry" || d.by === "relaunch" ? ["login", Math.max(1, Number(d.count) || 1)] : null;
  return null;
}

// 날짜별 표 { from, days: { "YYYY-MM-DD": { rc, sched, … } } } — from = 기록이 시작된 날(그날부터 오늘까지 서버가 이 값으로 맞춤)
export function createHealDays() {
  let from = null;
  const days = new Map(), seen = new Set();
  const add = (e) => {
    if (!e || typeof e.t !== "string" || !/^\d{4}-\d{2}-\d{2}/.test(e.t)) return false;
    const day = e.t.slice(0, 10);
    if (!from || day < from) from = day;
    const h = healOf(e);
    if (!h) return false;
    const k = `${e.t}|${e.kind}|${e.id}`;
    if (seen.has(k)) return false;
    seen.add(k);
    const b = days.get(day) || {};
    b[h[0]] = (b[h[0]] || 0) + h[1];
    days.set(day, b);
    return true;
  };
  return {
    add,
    // 사건 기록 파일 전체를 한 번 읽음(살린 사건 줄만 풀어 봄)
    loadText(text) {
      for (const l of String(text || "").split("\n")) {
        if (!l) continue;
        if (!from) { try { const e = JSON.parse(l); if (e && typeof e.t === "string") from = e.t.slice(0, 10); } catch {} }
        if (!HEAL_RE.test(l)) continue;
        try { add(JSON.parse(l)); } catch {}
      }
    },
    forRelay(now = Date.now()) {
      if (!from) return null;
      const cut = new Date(now - HEAL_DAYS_MAX * 86400e3).toISOString().slice(0, 10), out = {};
      for (const [d, b] of [...days.entries()].sort()) if (d >= cut) out[d] = { ...b };
      return { from: from < cut ? cut : from, days: out };
    },
  };
}

// 사건 고정 번호 — PC 안 무작위 열쇠로 만든 16자. 이름 잠금 표식이 바뀌어도 같은 사건은 같은 번호라 서버가 두 번 세지 않아요(글자로 되돌릴 수 없음)
export function evStableId(salt, e) {
  if (!salt || !e) return null;
  return crypto.createHmac("sha256", String(salt)).update(`${e.t}|${e.kind}|${e.id}`, "utf8").digest("hex").slice(0, 16);
}
