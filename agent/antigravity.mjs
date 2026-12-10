// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Antigravity CLI(agy, 구글) 지켜보기 — 보기만(살리기 없음)
// 읽는 것: ~/.gemini/antigravity-cli/conversations/*.db 의 파일 이름(대화 번호)·만든 시각·고친 시각(파일은 열지 않음)
//          cache/last_conversations.json(폴더 경로 → 마지막 대화 번호 — 폴더 이름만 뽑음)
//          ~/.gemini/config/sidecars/<id>/sidecar.json 의 예약 작업 종류·cron·켜짐(부탁 글·설명은 버림 · 표시 이름은 「이름 보이기」 켰을 때만)
// 안 읽는 것: oauth_creds.json · google_accounts.json · 실행 기록(log/·cli.log — 계정 메일이 찍힘) · 대화 기록(.db 내용) · brain/ · 프로세스 명령줄
// 대화 상태 창구(127.0.0.1 ConversationService)는 agy가 자기 자식 셸에만 주는 열쇠가 있어야 해서 묻지 않음 —
// 그래서 「일하는 중」은 대화 기록 파일이 방금(2분 안) 바뀌었는지로 어림함
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseCron, prevFire, nextFire, causeAt } from "./sched.mjs";

export const AGY_EXE_RE = /\\agy\.exe$/i;
export const RUN_MS = 2 * 60e3; // 대화 기록이 이 안에 바뀌었으면 「일하는 중」
export const GRACE_MS = 15 * 60e3; // 예정 + 15분 안에 실행 흔적이 없으면 놓침
export const EARLY_MS = 2 * 60e3;
export const KEEP_MS = 7 * 86400e3; // 7일 안에 쓴 대화만

export function agyGemini() { return process.env.GEMINI_HOME || path.join(os.homedir(), ".gemini"); }
export function agyHome(g = agyGemini()) { return path.join(g, "antigravity-cli"); }
export function agyInstalled(g = agyGemini()) { try { return fs.statSync(path.join(agyHome(g), "conversations")).isDirectory(); } catch { return false; } }

const iso = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);
const cleanId = (v) => String(v || "").replace(/[^\w.-]/g, "").replace(/^[.-]+/, "").slice(0, 40);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const folderOf = (p) => { const b = String(p || "").replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || ""; return b.replace(/[\u0000-\u001f]/g, "").slice(0, 60); };
const nm = (v) => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) : null);

// 파일만 읽음(위 목록) — 실패해도 빈 값
export function readAgyRaw(names = false, g = agyGemini(), now = Date.now()) {
  const home = agyHome(g), out = { convs: [], folders: {}, sidecars: [] };
  try {
    for (const f of fs.readdirSync(path.join(home, "conversations"))) {
      const id = f.replace(/\.db$/i, "");
      if (f === id || !UUID_RE.test(id)) continue;
      try { const st = fs.statSync(path.join(home, "conversations", f)); const w = st.mtimeMs, c = st.birthtimeMs || st.ctimeMs || w; if (now - w <= KEEP_MS) out.convs.push({ id: id.toLowerCase(), w, c }); } catch {}
    }
  } catch {}
  try {
    const j = JSON.parse(fs.readFileSync(path.join(home, "cache", "last_conversations.json"), "utf8").replace(/^﻿/, ""));
    for (const [k, v] of Object.entries(j && typeof j === "object" ? j : {})) { const u = typeof v === "string" ? v : v && typeof v === "object" ? v.id || v.conversationId || v.conversation_id : null; if (typeof u === "string" && UUID_RE.test(u)) { const f = folderOf(k); if (f) out.folders[u.toLowerCase()] = f; } }
  } catch {}
  const sdir = path.join(g, "config", "sidecars");
  try {
    for (const d of fs.readdirSync(sdir).slice(0, 40)) {
      const id = cleanId(d); if (!id) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(sdir, d, "sidecar.json"), "utf8").replace(/^﻿/, ""));
        if (!j || j.builtin !== "schedule") continue;
        const a0 = Array.isArray(j.args) && typeof j.args[0] === "string" ? j.args[0] : "";
        const m = /^(?:CRON_TZ=(\S+)\s+)?(\S+\s+\S+\s+\S+\s+\S+\s+\S+)$/.exec(a0.trim()); // 부탁 글(-- 뒤)은 args[0]이 아니라서 아예 안 봄
        if (!m) continue;
        const off = j.enabled === false || j.disabled === true || j.paused === true || /^(disabled|paused|off|inactive)$/i.test(String(j.status || j.state || ""));
        out.sidecars.push({ id, cron: m[2], tz: m[1] || null, on: !off, ...(names && nm(j.display_name) ? { name: nm(j.display_name) } : {}) });
      } catch {}
    }
  } catch {}
  return out;
}

// 대화 목록: 7일 안에 쓴 것 중 최근 12개 · 일하는 중 = agy 켜짐 + 기록이 2분 안에 바뀜
export function agySessions(raw, running, now = Date.now()) {
  return [...((raw && raw.convs) || [])].sort((a, b) => b.w - a.w).slice(0, 12).map((c) => {
    const s = { id: c.id, state: running && now - c.w <= RUN_MS ? "running" : "idle", at: iso(c.w) };
    const f = raw.folders && raw.folders[c.id]; if (f) s.project = f;
    return s;
  });
}

// 예약 작업(자동화): 예정 시각 + 15분 안에 새 대화가 생겼거나 기록이 바뀌었으면 돎 · 아니면 놓침(그때 PC 잠듦·꺼짐 / agy 꺼짐)
// mem: { [id]: { since, last } } — 처음 본 뒤의 예정만 따짐
export function agySched(raw, mem, events, offSince, now = Date.now()) {
  const out = [], next = {}, convs = (raw && raw.convs) || [];
  for (const sc of (raw && raw.sidecars) || []) {
    const c = parseCron(sc.cron); if (!c) continue;
    const m = (mem && mem[sc.id]) || {}, since = Number(m.since) || now;
    let last = m.last || null;
    const outcome = (forMs) => {
      const hit = convs.some((v) => (v.c >= forMs - EARLY_MS && v.c <= forMs + GRACE_MS) || (v.w >= forMs - EARLY_MS && v.w <= forMs + GRACE_MS && v.c < forMs));
      if (hit) return { for: iso(forMs), result: "ran" };
      const cause = causeAt(events, forMs) || (offSince && offSince <= forMs ? "app" : null);
      return { for: iso(forMs), result: "missed", ...(cause ? { cause } : {}) };
    };
    if (sc.on) {
      const pf = prevFire(c, now - GRACE_MS), pfm = pf ? pf.getTime() : NaN;
      if (Number.isFinite(pfm) && pfm >= since && (!last || Date.parse(last.for) < pfm)) last = outcome(pfm);
      const due = prevFire(c, now), dm = due ? due.getTime() : NaN;
      if (Number.isFinite(dm) && dm > now - GRACE_MS && dm >= since && (!last || Date.parse(last.for) < dm)) { const o = outcome(dm); last = o.result === "ran" ? o : { for: iso(dm), result: "due" }; }
    }
    const s = { id: sc.id, on: sc.on, kind: "cron", app: "antigravity" };
    if (sc.on) { const nf = nextFire(c, now); if (nf) s.next = iso(nf.getTime()); }
    if (sc.name) s.name = sc.name;
    if (last && last.for && now - Date.parse(last.for) <= KEEP_MS) s.last = last;
    next[sc.id] = { since, ...(s.last && s.last.result !== "due" ? { last: s.last } : {}) };
    out.push(s);
  }
  return { list: out, mem: next };
}

// 사건: 예약 작업 안 돌았음(2일 안)
export function agyEvents(list, now = Date.now()) {
  const out = [];
  for (const s of list || []) {
    const l = s.last;
    if (!l || l.result !== "missed" || now - Date.parse(l.for) > 2 * 86400e3) continue;
    out.push({ src: "homebase", t: l.for, kind: "sched_missed", id: "ag-" + s.id + "@" + l.for.slice(0, 16), detail: { task: s.id, for: l.for, app: "antigravity", ...(l.cause ? { cause: l.cause } : {}) } });
  }
  return out;
}

// agy 꺼짐: 켜져 있던 agy가 3분 넘게 꺼졌고 켜 둔 예약 작업이 있을 때만(터미널을 닫는 건 흔한 일) · boot = PC가 다시 켜졌는데 agy가 안 켜짐
export function agyDownEvent(offSince, sched, boot) {
  if (!offSince || !(sched || []).some((q) => q.on)) return null;
  const t = new Date(offSince).toISOString();
  return { src: "homebase", t, kind: "ag_app_down", id: "ag-app@" + t.slice(0, 16), detail: boot ? { boot: true } : null };
}
