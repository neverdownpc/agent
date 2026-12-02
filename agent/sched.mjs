// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 예약 작업 감시
// Claude 앱 예약 작업 기록: <Claude 데이터>/claude-code-sessions/<계정>/<조직>/scheduled-tasks.json (Cowork는 local-agent-mode-sessions/… 같은 형식)
//   scheduledTasks[]: id · cronExpression(또는 한 번만 fireAt) · enabled · lastScheduledFor · lastRunAt · createdAt
//   recordedSkips[id]: [{ at, reason }] — Claude 앱이 건너뛴 기록(예: global_limit)
// → 작업마다 「마지막 예정 시각」의 결과(돌았음·늦게·지금 도는 중·안 돌았음·건너뜀·하던 중 멈춤·기다리는 중)와 다음 예정 시각.
// 서버로는 작업 id·시각·결과 종류·건너뛴 이유 코드·원인 종류만 — 표시 이름·작업 내용(filePath)·폴더 경로(cwd)는 안 보냄
import fs from "node:fs";
import path from "node:path";

export const GRACE_MS = 15 * 60e3; // 예정 시각 + 15분 안에 안 돌면 「안 돌았음」

// ── cron: 분 시 일 월 요일(0·7 = 일요일), 이 PC 시간대 — Claude 앱도 PC 시간대로 돌림 ──
function field(spec, lo, hi) {
  const out = new Set();
  for (const part of String(spec).split(",")) {
    const [rng, stepS] = part.split("/");
    const step = stepS != null ? Number(stepS) : 1;
    if (!Number.isInteger(step) || step < 1) return null;
    let a, b;
    if (rng === "*") { a = lo; b = hi; }
    else if (rng.includes("-")) { [a, b] = rng.split("-").map(Number); }
    else { a = Number(rng); b = stepS != null ? hi : a; }
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < lo || b > hi || a > b) return null;
    for (let v = a; v <= b; v += step) out.add(v);
  }
  return out;
}
export function parseCron(expr) {
  const f = String(expr || "").trim().split(/\s+/);
  if (f.length !== 5) return null;
  const m = field(f[0], 0, 59), h = field(f[1], 0, 23), dom = field(f[2], 1, 31), mon = field(f[3], 1, 12), dw = field(f[4], 0, 7);
  if (!m || !h || !dom || !mon || !dw) return null;
  return { m, h, dom, mon, dow: new Set([...dw].map((d) => d % 7)), domAll: f[2] === "*", dowAll: f[4] === "*" };
}
function matches(c, d) {
  if (!c.m.has(d.getMinutes()) || !c.h.has(d.getHours()) || !c.mon.has(d.getMonth() + 1)) return false;
  const dm = c.dom.has(d.getDate()), dw = c.dow.has(d.getDay());
  return c.domAll && c.dowAll ? true : c.domAll ? dw : c.dowAll ? dm : dm || dw; // 일·요일 둘 다 정해지면 둘 중 하나(표준 cron)
}
// t 이하 마지막 실행 시각 / t 다음 첫 실행 시각(분 단위, 최대 62일)
export function prevFire(c, t) {
  const d = new Date(t); d.setSeconds(0, 0);
  for (let i = 0; i < 62 * 1440; i++) { if (matches(c, d)) return d; d.setMinutes(d.getMinutes() - 1); }
  return null;
}
export function nextFire(c, t) {
  const d = new Date(t); d.setSeconds(0, 0); d.setMinutes(d.getMinutes() + 1);
  for (let i = 0; i < 62 * 1440; i++) { if (matches(c, d)) return d; d.setMinutes(d.getMinutes() + 1); }
  return null;
}

// 그 시각 PC 상태(윈도 사건): 대기 모드·잠자기 = "sleep", 꺼져 있었음 = "off", 모름 = null
export function causeAt(events, t) {
  let st = null;
  const list = [...(events || [])].filter((e) => e && e.t).sort((a, b) => (a.t < b.t ? -1 : 1));
  for (const e of list) {
    const et = Date.parse(e.t);
    if (!(et <= t)) break;
    if (/^(standby|sleep)_start$/.test(e.kind)) st = "sleep";
    else if (/^(standby|sleep)_end$/.test(e.kind) || e.kind === "boot") st = null;
    else if (/^(shutdown|power_lost)$/.test(e.kind)) st = "off";
  }
  return st;
}

const cleanId = (v) => String(v || "").replace(/[^\w.-]/g, "").replace(/^[.-]+/, "").slice(0, 40);
export function taskStatus(t, skips, sessions, events, now = Date.now(), opts = null) {
  const id = cleanId(t && t.id);
  if (!id) return null;
  const on = t.enabled !== false;
  const c = t.cronExpression ? parseCron(t.cronExpression) : null;
  let due = null, next = null;
  if (c) { due = prevFire(c, now); next = nextFire(c, now); }
  else if (t.fireAt != null) { const f = Number(t.fireAt) || Date.parse(t.fireAt); if (Number.isFinite(f)) { if (f <= now) due = new Date(f); else next = new Date(f); } }
  const out = { id, on, kind: c ? "cron" : "once" };
  if (opts && opts.names && typeof t.displayName === "string" && t.displayName.trim()) out.name = t.displayName.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60); // 「이름 보이기」를 켰을 때만
  if (next && on) out.next = next.toISOString();
  if (!due) return out;
  const dueMs = due.getTime();
  if (Number(t.createdAt) > dueMs) return out; // 만들기 전 예정은 따지지 않음
  const lastFor = Date.parse(t.lastScheduledFor || "") || 0, lastRun = Date.parse(t.lastRunAt || "") || 0;
  const sk = (Array.isArray(skips) ? skips : []).filter((s) => Number(s && s.at) >= dueMs - 60e3).pop();
  let r = null;
  // 「지금 돌리기」: 예정 실행은 놓쳤지만 그 뒤 한 번 돌렸으면(마지막 실행 시각·실행 세션이 예정 시각 뒤) → 「돌았음」 + rerun
  let rerun = lastFor < dueMs && !sk && (lastRun >= dueMs || (sessions || []).some((s) => s && s.task === id && Date.parse(s.at) >= dueMs));
  // 한도로 헛돈 뒤 다시 돌림(2026-11-24): 같은 예정 뒤 실행 중 한도로 끝난 게 있고, 그보다 나중 실행은 한도가 아님 → 살린 것
  const runsAfter = (sessions || []).filter((s) => s && s.task === id && Date.parse(s.at) >= dueMs).sort((a, b) => (a.at < b.at ? 1 : -1));
  if (runsAfter.length > 1 && runsAfter[0].state !== "limited" && runsAfter.slice(1).some((s) => s.state === "limited")) rerun = true;
  if (lastFor >= dueMs || rerun) {
    const run = (sessions || []).filter((s) => s && s.task === id && Date.parse(s.at) >= dueMs).sort((a, b) => (a.at < b.at ? 1 : -1))[0];
    if (run && run.state === "limited") r = { result: "limited", at: new Date(lastRun || lastFor).toISOString(), ...(run.limit?.until ? { until: run.limit.until } : {}), ...(run.limit?.kind ? { limit: run.limit.kind } : {}) }; // Claude 사용 한도로 시작하자마자 끝남
    else if (run && run.state === "stopped") r = { result: "stopped", at: new Date(lastRun || lastFor).toISOString(), quietSince: run.at };
    else if (run && (run.state === "running" || run.state === "waiting_permission" || run.state === "waiting_answer")) r = { result: "running", at: new Date(lastRun || lastFor).toISOString() };
    else r = { result: "ran", at: new Date(lastRun || lastFor).toISOString(), late: lastRun ? Math.max(0, Math.round((lastRun - dueMs) / 60000)) : 0 };
  } else if (sk) r = { result: "skipped", reason: cleanId(sk.reason) || "unknown" };
  else if (!on) r = null; // 꺼 둔 작업이 안 돈 건 정상
  else if (now - dueMs < GRACE_MS) r = { result: "due" };
  else { const cause = causeAt(events, dueMs); r = { result: "missed", ...(cause ? { cause } : {}) }; }
  if (r && rerun && r.result !== "skipped") r.rerun = true;
  if (r) out.last = { for: due.toISOString(), ...r };
  return out;
}

const RANK = { missed: 0, limited: 0, stopped: 1, skipped: 2, running: 3, due: 4, ran: 5 };
// Code 탭 예약 작업 + Cowork 예약 작업(Cowork 기록은 local-agent-mode-sessions에 같은 형식으로 따로 있음)
const SCHED_DIRS = [["claude-code-sessions", null], ["local-agent-mode-sessions", "cowork"]];
export function schedFiles(claudeRoot) {
  const files = [];
  for (const [dir, app] of SCHED_DIRS) {
    const base = path.join(claudeRoot || "", dir);
    try {
      for (const a of fs.readdirSync(base)) {
        const pa = path.join(base, a);
        try { if (!fs.statSync(pa).isDirectory()) continue; } catch { continue; }
        for (const b of fs.readdirSync(pa)) { const f = path.join(pa, b, "scheduled-tasks.json"); if (fs.existsSync(f)) files.push({ f, app }); }
      }
    } catch {}
  }
  return files;
}
// 켜 둔 예약 작업의 cron만(사용량 「그 뒤 예약 작업 n번」 계산용 — PC 안에서만 씀, 서버로 안 보냄)
export function readCrons(claudeRoot) {
  const out = [];
  for (const { f } of schedFiles(claudeRoot)) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { continue; }
    for (const t of Array.isArray(j && j.scheduledTasks) ? j.scheduledTasks : []) if (t && t.cronExpression) out.push({ id: String(t.id || ""), cron: String(t.cronExpression), on: t.enabled !== false });
  }
  return out;
}
export function readSchedules(claudeRoot, sessions, events, now = Date.now(), opts = null) {
  const files = schedFiles(claudeRoot);
  const out = [];
  for (const { f, app } of files) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8").replace(/^﻿/, "")); } catch { continue; }
    const skips = (j && j.recordedSkips) || {};
    for (const t of Array.isArray(j && j.scheduledTasks) ? j.scheduledTasks : []) {
      const s = taskStatus(t, skips[t && t.id], sessions, events, now, opts);
      if (s && app) s.app = app; // 어느 쪽 예약 작업인지(종류 값만 — Cowork면 "cowork")
      // 지난 7일 Claude 앱이 건너뛴 횟수(첫 진단 「지난 7일, 이 PC에서 있었던 일」 — 숫자만)
      const sk7 = (Array.isArray(skips[t && t.id]) ? skips[t.id] : []).filter((x) => Number(x && x.at) >= now - 7 * 864e5).length;
      if (s && sk7) s.skips7 = sk7;
      if (s && !out.some((x) => x.id === s.id)) out.push(s);
    }
  }
  out.sort((a, b) => (a.on !== b.on ? (a.on ? -1 : 1) : (RANK[a.last?.result] ?? 9) - (RANK[b.last?.result] ?? 9) || String(a.next || "~").localeCompare(String(b.next || "~"))));
  return out.slice(0, 30);
}

// 안 돌았음·건너뜀·하던 중 멈춤(20분↑ 조용) → 사건(예정 시각마다 한 번 — 같은 id면 에이전트가 걸러 냄)
export function schedEvents(list, now = Date.now()) {
  const out = [];
  for (const s of list || []) {
    const l = s.last;
    // 놓친 예약 작업을 다시 돌림(「지금 돌리기」) → NeverDownPC가 살린 것
    if (l && l.rerun && (l.result === "ran" || l.result === "running") && now - Date.parse(l.for) <= 2 * 86400e3) { out.push({ src: "homebase", t: l.at || new Date(now).toISOString(), kind: "heal_sched_rerun", id: s.id + "@" + l.for.slice(0, 16) + "#rerun", detail: { task: s.id, for: l.for } }); continue; }
    if (!l || !["missed", "skipped", "stopped"].includes(l.result)) continue;
    if (now - Date.parse(l.for) > 2 * 86400e3) continue;
    if (l.result === "stopped" && (!l.quietSince || now - Date.parse(l.quietSince) < 20 * 60e3)) continue;
    out.push({ src: "homebase", t: l.result === "stopped" ? l.quietSince : l.for, kind: "sched_" + l.result, id: s.id + "@" + l.for.slice(0, 16), detail: { task: s.id, for: l.for, ...(l.reason ? { reason: l.reason } : {}), ...(l.cause ? { cause: l.cause } : {}) } });
  }
  return out;
}
