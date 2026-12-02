// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// AI 플랜(요금제) · Codex 사용량
// Claude: Claude Code가 PC에 적어 둔 ~/.claude.json의 oauthAccount 요금제 칸 두 개만(organizationType · organizationRateLimitTier) —
//         이메일·이름·계정 번호는 읽어도 꺼내지 않고, 로그인 열쇠 파일(.credentials.json)은 열지 않음
// Codex:  대화 기록의 사용량 줄(rate_limits)의 plan_type · 기간마다 쓴 % · 기간(분) · 초기화 시각
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const CL_PLANS = ["free", "pro", "max5", "max20", "max", "team", "enterprise"];
export const CX_PLANS = ["free", "go", "plus", "pro", "business", "enterprise", "edu"];

// 실제(2026-11-26 이 PC): organizationType "claude_max" · organizationRateLimitTier "default_claude_max_5x"
export function claudePlanOf(acct) {
  if (!acct || typeof acct !== "object") return null;
  const t = String(acct.organizationType || "").toLowerCase(), tier = String(acct.organizationRateLimitTier || acct.userRateLimitTier || "").toLowerCase();
  if (/max/.test(t)) return /20x/.test(tier) ? "max20" : /5x/.test(tier) ? "max5" : "max";
  if (/pro/.test(t)) return "pro";
  if (/team/.test(t)) return "team";
  if (/enterprise/.test(t)) return "enterprise";
  if (/free/.test(t)) return "free";
  return null;
}
// ~/.claude.json은 크고(세션 기록이 같이 있음) 자주 안 바뀜 — 10분에 한 번만 읽음
let clCache = { at: 0, v: null };
export function readClaudePlan(file = path.join(os.homedir(), ".claude.json"), now = Date.now()) {
  if (now - clCache.at < 10 * 60e3 && clCache.file === file) return clCache.v;
  let v = null;
  try { const j = JSON.parse(fs.readFileSync(file, "utf8").replace(/^﻿/, "")); v = claudePlanOf(j && j.oauthAccount); } catch {}
  clCache = { at: now, v, file };
  return v;
}

// Codex rate_limits → { plan, usage: { wins: [{ pct, mins, reset }], at } }
// 실제(2026-11-26, 무료): primary { used_percent: 3, window_minutes: 43200, resets_at: 1798215718 } · secondary null · plan_type "free"
export function codexUsageOf(rl, at) {
  if (!rl || typeof rl !== "object") return null;
  const p = String(rl.plan_type || "").toLowerCase(), plan = p === "team" ? "business" : CX_PLANS.includes(p) ? p : null;
  const win = (w) => {
    if (!w || typeof w !== "object") return null;
    const pct = Number(w.used_percent), mins = Number(w.window_minutes), r = Number(w.resets_at);
    if (!Number.isFinite(pct) || !Number.isFinite(mins) || mins <= 0) return null;
    return { pct: Math.max(0, Math.min(100, Math.round(pct))), mins: Math.round(mins), ...(Number.isFinite(r) && r > 0 ? { reset: new Date(r * 1000).toISOString() } : {}) };
  };
  const wins = [win(rl.primary), win(rl.secondary)].filter(Boolean).sort((a, b) => a.mins - b.mins);
  if (!plan && !wins.length) return null;
  return { ...(plan ? { plan } : {}), ...(wins.length ? { usage: { wins, ...(at ? { at } : {}) } } : {}) };
}
