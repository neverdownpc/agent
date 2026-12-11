// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 앱의 Remote Control 기록(%LOCALAPPDATA%\Claude\logs\remote-control.log)에서 상태 줄만 읽음
// ① PC 전체 폰 연결: 「state A → B trigger=… intent=… lastError=…」 — serving·offline·off · 오류는 종류(network·server·other)로만
// ② PC 화면의 확인 창을 기다리며 멈춘 차례: 「turn not moving … may be waiting on this computer …; session=cse_… local=local_…」
//    → 풀리면 「stalled turn moving again …; session=cse_…」 · 세션이 멈추면 「stopping session (…) session=cse_…」
// 도구 이름·명령·창 이름·오류 글·주소·계정·환경 번호는 꺼내지 않음. 기록 형식을 못 읽으면 null — 아무것도 판단하지 않음.
import fs from "node:fs";
import path from "node:path";

// 앱 기록 시각은 이 PC의 지역 시간
const tsOf = (l) => { const m = /^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/.exec(l); return m ? Date.parse(`${m[1]}T${m[2]}`) : null; };
const iso = (t) => new Date(t).toISOString();
export const RC_OFF_MS = 10 * 60e3, PC_WAIT_MS = 5 * 60e3, APP_SETTLE_MS = 5 * 60e3;

// text → { serve: { to, from, since, at, intent, err } | null, suspendAt, stalls: Map<cse, { since, local }>, offs: [{ from, to }] } 또는 null(알아볼 줄이 하나도 없음)
export function parseRcLog(text) {
  let serve = null, suspendAt = 0, known = false, offStart = null;
  const stalls = new Map(), offs = [];
  for (const l of String(text || "").split("\n")) {
    if (!l.includes(" [")) continue;
    const t = tsOf(l);
    if (!t) continue;
    let m = /\] state (\w+) → (\w+) trigger=\w+(?: intent=(\w+))?/.exec(l);
    if (m) {
      known = true;
      const e = /\blastError=(\w+)/.exec(l), to = m[2];
      if (!serve || serve.to !== to) serve = { from: m[1], to, since: t, at: t, intent: m[3] || null, err: e ? e[1] : null };
      else { serve.at = t; serve.intent = m[3] || serve.intent; if (e) serve.err = e[1]; }
      if (to === "offline" && offStart == null) offStart = t;
      if (to === "serving" && offStart != null) { offs.push({ from: offStart, to: t }); offStart = null; }
      if (to !== "offline" && to !== "serving") offStart = to === "pending" ? offStart : null; // 잠깐 pending을 거쳐도 끊김은 이어짐 · 사람이 끄면(off) 끝
      continue;
    }
    if (/\] suspend: polling stopped/.test(l)) { known = true; suspendAt = t; continue; }
    m = /\] turn not moving for \d+s while running\b.*\bwaiting on this computer\b.*session=(cse_[A-Za-z0-9]+)(?: local=(local_[\w-]+))?/.exec(l);
    if (m) { known = true; if (!stalls.has(m[1])) stalls.set(m[1], { since: t, local: m[2] || null }); continue; }
    m = /\] (?:stalled turn moving again\b.*|stopping session \(\w+\) |idle sweep: )session=(cse_[A-Za-z0-9]+)/.exec(l);
    if (m) { known = true; stalls.delete(m[1]); }
  }
  return known ? { serve, suspendAt, stalls, offs } : null;
}

// 지금 PC 전체 폰 연결 상태 — 서버로 보내는 값: { state: serving|offline|off, since, why? } 또는 null(모름·판단 안 함)
// 판단 안 함: 기록 없음 · PC 잠듦(suspend 뒤 상태 줄 없음) · Claude 앱이 안 켜짐 · 앱이 막 다시 켜짐(5분 안) · 등록 중(pending)
export function rcServeNow(p, { appRunning = true, appStartAt = null, now = Date.now() } = {}) {
  if (!p || !p.serve || !appRunning) return null;
  if (p.suspendAt && p.suspendAt >= p.serve.at) return null;
  if (appStartAt && now - appStartAt < APP_SETTLE_MS) return null;
  const s = p.serve;
  const state = s.to === "serving" ? "serving" : s.to === "offline" ? "offline" : s.to === "off" ? (s.intent === "on" ? "offline" : "off") : null;
  if (!state) return null;
  const why = state !== "offline" ? null : s.err === "network" ? "network" : /server|http|5\d\d|unavailable|overload/i.test(String(s.err || "")) ? "server" : "other";
  return { state, since: iso(s.since), ...(why ? { why } : {}) };
}

// 끊김 사건: offline 10분 + 이 PC가 중계 서버에 소식을 보내는 중(relayOk) → rc_offline 한 번(끊긴 시각마다)
// 다시 serving → rc_online(끊긴 분 — 알림 없이 기록만) · 그 끊김을 rc_offline으로 알렸을 때만(had로 확인)
export function rcOfflineEvents(p, serve, { relayOk = false, had = () => false, now = Date.now() } = {}) {
  const out = [];
  if (serve && serve.state === "offline") {
    const since = Date.parse(serve.since);
    if (relayOk && now - since >= RC_OFF_MS && now - since < 24 * 3600e3) out.push({ src: "homebase", t: iso(since), kind: "rc_offline", id: "rc-off@" + iso(since).slice(0, 16), detail: { mins: Math.round((now - since) / 60e3) } });
  }
  const last = p && p.offs.length ? p.offs[p.offs.length - 1] : null;
  if (last && serve && serve.state === "serving" && now - last.to < 6 * 3600e3) {
    const id = "rc-off@" + iso(last.from).slice(0, 16);
    if (had(id)) out.push({ src: "homebase", t: iso(last.to), kind: "rc_online", id: id + "u", detail: { mins: Math.max(1, Math.round((last.to - last.from) / 60e3)) } });
  }
  return out;
}

// PC 확인 창 멈춤 — 세션 목록(readAppSessions 결과)에 pcWait(그 차례의 첫 「not moving」 시각)를 붙임
// 작업 중·멈춤 상태인 세션만 · 5분 넘게 · 6시간 안 · 그 뒤 대화 기록이 움직였으면(_realAt) 지난 일로 봄
export function markPcWaits(sessions, p, now = Date.now()) {
  if (!p || !p.stalls.size) return sessions;
  for (const s of sessions) {
    if (!s || (s.state !== "running" && s.state !== "stopped")) continue;
    let w = null;
    for (const [cse, x] of p.stalls) if ((x.local && x.local === s._lid) || (!x.local && cse === s.link)) w = x;
    if (!w || now - w.since < PC_WAIT_MS || now - w.since > 6 * 3600e3) continue;
    if (s._realAt && s._realAt > w.since + 30e3) continue;
    s.pcWait = iso(w.since);
  }
  return sessions;
}
// 세션마다 한 번 — 프로젝트 폴더 이름·분만(도구 이름·창 이름 없음)
export function pcWaitEvents(sessions, now = Date.now()) {
  const out = [];
  for (const s of sessions || []) {
    if (!s || !s.pcWait) continue;
    const t = Date.parse(s.pcWait);
    out.push({ src: "homebase", t: s.pcWait, kind: "pc_prompt_wait", id: "pw-" + String(s.session).slice(-8) + "@" + s.pcWait.slice(0, 16), detail: { ...(s.project ? { project: s.project } : {}), mins: Math.max(5, Math.round((now - t) / 60e3)) } });
  }
  return out;
}

// 기록 끝 300KB · 60초 기억(파일이 그대로면 다시 안 읽음)
let cache = { key: "", p: null, at: 0 };
export function readRcLog(file = path.join(process.env.LOCALAPPDATA || "", "Claude", "logs", "remote-control.log")) {
  try {
    const st = fs.statSync(file), key = `${st.size}|${st.mtimeMs}`;
    if (cache.key === key && Date.now() - cache.at < 60_000) return cache.p;
    const n = Math.min(st.size, 300_000), b = Buffer.alloc(n), fd = fs.openSync(file, "r");
    try { fs.readSync(fd, b, 0, n, st.size - n); } finally { fs.closeSync(fd); }
    cache = { key, p: parseRcLog(b.toString("utf8")), at: Date.now() };
    return cache.p;
  } catch { return null; }
}
