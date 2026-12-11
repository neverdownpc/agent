// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 앱 세션 목록 — 앱이 디스크에 남기는 세션 기록 + 대화 기록 끝부분으로 상태를 정함(훅이 없거나 에이전트를 다시 켜도 정확하게).
// 중계 서버로 보내는 것: 세션 번호 뒤 8자리(폰과 끊긴 세션만 번호 전체 — 다시 붙이기용)·폴더 이름·상태·시각·모델·예약 작업 이름(영문 짧은 이름만)·세션 링크 번호(cse_…, 폰에서 그 세션을 바로 여는 데). 제목·대화 글자는 보내지 않음.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { claudePath } from "./claude-paths.mjs";
import { lostSessions, yieldedSince } from "./app-life.mjs";
import { LOGIN_RETRY_MARKS } from "./login-mem.mjs";

const SESS_ROOT = claudePath("claude-code-sessions");
const PROJ_ROOT = path.join(os.homedir(), ".claude", "projects");

function sessionFiles() {
  const out = [];
  const walk = (d, depth) => {
    let ents = [];
    try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isDirectory() && depth < 3) walk(p, depth + 1);
      else if (e.isFile() && /^local_[\w-]+\.json$/.test(e.name)) out.push(p);
    }
  };
  walk(SESS_ROOT, 0);
  return out;
}
let transcriptIndex = new Map(), indexAt = 0;
function transcriptPath(cliId) {
  if (!cliId) return null;
  if (Date.now() - indexAt > 60_000 || !transcriptIndex.has(cliId)) {
    transcriptIndex = new Map(); indexAt = Date.now();
    try {
      for (const d of fs.readdirSync(PROJ_ROOT)) {
        let fl = []; try { fl = fs.readdirSync(path.join(PROJ_ROOT, d)); } catch { continue; }
        for (const f of fl) if (f.endsWith(".jsonl")) transcriptIndex.set(f.slice(0, -6), path.join(PROJ_ROOT, d, f));
      }
    } catch {}
  }
  return transcriptIndex.get(cliId) || null;
}
function tail(p, bytes) {
  try {
    const st = fs.statSync(p), n = Math.min(bytes, st.size), b = Buffer.alloc(n), fd = fs.openSync(p, "r");
    fs.readSync(fd, b, 0, n, st.size - n); fs.closeSync(fd);
    return { text: b.toString("utf8"), mtime: st.mtimeMs };
  } catch { return null; }
}
// 대화 기록 끝: 마지막 assistant가 end_turn이면 「차례 끝」, 그 뒤가 도구 결과·사용자 말이거나 assistant가 tool_use면 「작업 중」(오래 조용하면 「멈춤」)
// 「다시 붙이기」가 깨울 때 보내는 말의 표시 — 대화에 이게 있으면 NeverDownPC가 다시 붙인 것
export const REATTACH_MARK = "[NeverDownPC Remote Control 복구]"; // 영어 「[NeverDownPC Remote Control restore]」(그 밖의 언어도) · 일본어 「[NeverDownPC Remote Control 復旧]」 · 옛 표시 「[NeverDownPC 다시 붙이기]」도 알아봄
export const REATTACH_RE = /neverdownpc (remote control 복구|remote control restore|remote control 復旧|다시 붙이기)/i; // 깨우기 글의 표시(언어마다)
// Claude 사용 한도: Claude가 남긴 한도 기록(apiError·quotaLimits)에서 종류·풀리는 시각만 — 글자는 안 읽음
// (옛 판 「Claude AI usage limit reached|<초>」도 알아봄)
// Claude 자체 「사용 한도에서 자동으로 이어서」는 프로젝트·로컬 설정 파일에 이 칸이 있으면 꺼짐(공식 문서) — 한도에 걸린 세션만 봄
function projectAutoContinueOff(cwd) {
  if (!cwd) return false;
  for (const f of ["settings.json", "settings.local.json"]) { try { if (/"autoContinueAtUsageLimit"\s*:/.test(fs.readFileSync(path.join(cwd, ".claude", f), "utf8"))) return true; } catch {} }
  return false;
}
export function limitOf(j) {
  if (!j || j.type !== "assistant") return null;
  const q = j.quotaLimits || j.apiErrorParams?.rate_limit_info || null;
  let until = null, t = "";
  if (j.apiError === "usage_limit_reached" || (j.error === "rate_limit" && q && q.status === "rejected")) { if (Number(q?.resetsAt) > 0) until = Number(q.resetsAt) * 1000; t = String(q?.rateLimitType || ""); }
  else {
    const c = j.message?.content, txt = typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && x.type === "text" ? x.text : "")).join("") : "";
    const m = /^Claude AI usage limit reached\|(\d{9,11})/.exec(String(txt).trim());
    if (!m || j.message?.model !== "<synthetic>") return null;
    until = Number(m[1]) * 1000;
  }
  const kind = /seven_day|week/i.test(t) ? "weekly" : /five_hour|5h|session/i.test(t) ? "5h" : "other";
  return { kind, until: until ? new Date(until).toISOString() : null, at: j.timestamp || null };
}
// Claude 마지막 말의 끝(마지막 두 문단)이 사람에게 묻는 말인지 — PC 안에서만 보고 참/거짓만 씀(글자는 어디로도 안 보냄)
export function asksAtEnd(text) {
  const paras = String(text || "").replace(/```[\s\S]*?```/g, " ").split(/\n\s*\n|\n/).map((x) => x.trim()).filter(Boolean);
  const end = paras.slice(-2).join(" ").slice(-500), tailT = paras.join(" ").slice(-700);
  if (!tailT) return false;
  // 끝 두 문단의 물음표 · 끝 부분의 「정해 주세요」「고를 길은 셋」 같은 결정 요청(가운데의 혼잣말 같은 물음표는 안 셈)
  return /[?？]/.test(end) || /(정해|골라|선택해|답해|말해|알려|말씀해)\s?주(세요|셔야|실래요|시겠어요)|고를 (길|것)|고르실|택일/.test(tailT) || /\b(let me know (which|whether|if you want)|which (one|option) do you|should I|do you want|would you like|please (choose|decide|pick|confirm))\b/i.test(tailT);
}
function textOf(j) { const c = j?.message?.content; return typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => (x && x.type === "text" ? x.text : "")).join("") : ""; }
function turnState(cliId) {
  const p = transcriptPath(cliId);
  if (!p) return { state: null };
  const t = tail(p, 96_000);
  if (!t) return { state: null };
  return stateFromLines(t.text.split("\n"), t.mtime);
}
// 대화 기록 끝 줄들 → 상태(순수 함수 — 시험 relay/notifyfixtest.mjs)
export function stateFromLines(lines, mtime = null) {
  const t = { mtime };
  const retryAt = retryMarkAt(lines), rb = resumedByOf(lines);
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/"type":"(assistant|user)"/.test(lines[i])) continue;
    let j; try { j = JSON.parse(lines[i]); } catch { continue; }
    // 알림 고치기 D1: Claude에게 안 간 줄(대화 기록에만 적힌 「뒤에서 돌린 작업 끝남」 등)은 건너뜀 — 한도 메시지 뒤에 이런 줄이 붙어 「작업 중 → 멈춤」으로 잘못 세던 것
    if (j.type === "user" && j.queueTranscriptOnly === true) continue;
    const realAt = Date.parse(j.timestamp || "") || null; // 「○시부터」는 진짜 활동 기준
    if (j.type === "assistant" && authFailOf(j)) return { state: "auth", at: j.timestamp || null, retryAt, mtime: t.mtime, realAt }; // 로그인 만료
    if (j.type === "assistant") { const lim = limitOf(j); if (lim) return { state: "limited", limit: lim, mtime: t.mtime, realAt }; const done = j.message?.stop_reason === "end_turn", asks = done && asksAtEnd(textOf(j)); return { state: done ? "idle" : "busy", asks, ...(asks ? { wrapAsk: wrapAskInTurn(lines, i) } : {}), mtime: t.mtime, realAt, ...rb }; }
    // 「[Request interrupted …]」 = 사람이 멈췄거나 승인이 거절돼 끝난 차례 → 하던 중이 아님
    if (j.type === "user") { const c = j.message?.content, txt = typeof c === "string" ? c : Array.isArray(c) ? c.map((x) => x?.text || "").join("") : ""; return { state: /^\[Request interrupted/.test(txt.trim()) ? "idle" : "busy", mtime: t.mtime, realAt, ...rb }; }
  }
  return { state: null, mtime: t.mtime };
}
// 이 차례(마지막 사람 쪽 말 뒤) 안에서 Claude가 「다음 걸음」 상자(…wrap_up 도구)를 질문(ask — 비지 않음)과 함께 불렀나 — 참/거짓만(글자는 안 씀)
// 질문 단추로 끝난 세션(앱은 「completed」로 적음)도 「대답 기다림」으로 — 사람 쪽 말(다른 세션 메시지 포함)을 만나면 그 차례 끝
export function wrapAskInTurn(lines, from = lines.length - 1) {
  for (let i = from; i >= 0; i--) {
    const l = lines[i];
    if (!/"type":"(assistant|user)"/.test(l)) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.type === "user") {
      if (j.queueTranscriptOnly === true) continue;
      const c = j.message?.content;
      if (Array.isArray(c) && c.length && c.every((x) => x && x.type === "tool_result")) continue; // 도구 결과는 같은 차례
      return false; // 사람 쪽 말 — 차례의 시작
    }
    const c = j.message?.content;
    if (Array.isArray(c) && c.some((x) => x && x.type === "tool_use" && /wrap_up$/.test(String(x.name || "")) && typeof x.input?.ask === "string" && x.input.ask.trim())) return true;
  }
  return false;
}
// 누가 이었나(D7): 마지막 한도 메시지 뒤 첫 진짜 사람 쪽 줄 → human(직접) · ndpc(NeverDownPC 표시가 든 다른 세션 메시지) · auto(Claude 스스로)
// 종류 하나만 서버로(글자·번호 없음) · 한도 메시지가 없거나 24시간 넘었으면 없음
export const LIMIT_RESUME_MARKS = ["[NeverDownPC 한도 풀림]", "[NeverDownPC limit reset]", "[NeverDownPC 上限解除]"];
export function resumedByOf(lines) {
  let li = -1, limAt = 0;
  for (let i = lines.length - 1; i >= 0; i--) { const l = lines[i]; if (!l.includes('"type":"assistant"')) continue; let j; try { j = JSON.parse(l); } catch { continue; } const lim = limitOf(j); if (lim) { li = i; limAt = Date.parse(j.timestamp || "") || 0; break; } }
  if (li < 0 || (limAt && Date.now() - limAt > 86400e3)) return {};
  for (let i = li + 1; i < lines.length; i++) {
    const l = lines[i]; if (!/"type":"(assistant|user)"/.test(l)) continue;
    let j; try { j = JSON.parse(l); } catch { continue; }
    if (j.type === "user") {
      if (j.queueTranscriptOnly === true) continue;
      const s = JSON.stringify(j.message?.content || "");
      if (s.includes("tool_result")) continue;
      if (LIMIT_RESUME_MARKS.some((m) => s.includes(m)) || /neverdownpc/i.test(String(j.origin?.from || "")) || (s.includes("cross-session-message") && /NeverDownPC/.test(s))) return { resumedBy: "ndpc" };
      const k = String(j.origin?.kind || "");
      return { resumedBy: !k || k === "human" ? "human" : "auto" };
    }
    if (j.type === "assistant" && !limitOf(j)) return { resumedBy: "auto" }; // 사람 말 없이 Claude가 다시 일함
  }
  return {};
}

// 로그인 만료로 끝난 차례: Claude가 남긴 「authentication_failed」·401 표시만 — 글자는 안 읽음
export function authFailOf(j) { return !!j && j.type === "assistant" && (j.error === "authentication_failed" || (j.isApiErrorMessage === true && Number(j.apiErrorStatus) === 401)); }
// 대화 끝부분에서 「로그인 다시 시도」 표시가 든 사람 쪽 말의 가장 늦은 시각(ms) — 폰 「다시 시도」·도우미가 보낸 것
export function retryMarkAt(lines) {
  let at = 0;
  for (const l of lines) {
    if (!l.includes('"type":"user"') || !LOGIN_RETRY_MARKS.some((m) => l.includes(m))) continue;
    try { const o = JSON.parse(l); if (o.type !== "user" || JSON.stringify(o.message?.content || "").includes("tool_result")) continue; const t = Date.parse(o.timestamp || ""); if (t > at) at = t; } catch {}
  }
  return at;
}
// 차례가 끝났는데 Claude가 사람 대답을 기다림(앱이 차례 끝에 「blocked」로 적어 둠 + 할 일 칸이 비지 않음) — 앱 요약 글자는 안 보냄
// 앱은 질문이 없어도 「blocked」로 적을 때가 있어서 readAppSessions가 마지막 말 끝이 질문인지(asksAtEnd)도 봄
export function answerWaitSince(j) {
  const p = j.postTurnSummary;
  if (!p || p.status_category !== "blocked" || !j.lastAssistantUuid || j.postTurnSummaryFor !== j.lastAssistantUuid) return null;
  if ("needs_action" in p && !String(p.needs_action || "").trim()) return null; // 사람이 할 일이 안 적힘
  const at = j.lastTurnEdgeAt || j.lastActivityAt;
  if (j.latestUserFrameAt && at && j.latestUserFrameAt > at) return null; // 그 뒤 사람이 말을 보냄
  return at || null;
}
// 대답 기다림 판단 한 곳(readAppSessions · finishedSessions가 같이 씀) — 마지막 말 끝이 질문일 때만(asksAtEnd), 그리고
//   ① 앱이 차례 끝에 「blocked」 + 할 일을 적음(answerWaitSince — 11/24 그대로) 또는
//   ② 앱은 「completed」여도 이 차례에 질문 단추(wrap_up ask)를 띄움(한 세션이 「차례 끝」으로 보이고 알림이 없던 일) · 예약 실행 세션은 뺌
//   그 뒤 사람이(또는 다른 세션 메시지가) 말을 보냈으면 아님
export function waitAnswerSince(j, ts) {
  if (!j || !ts || ts.state !== "idle" || !ts.asks) return null;
  const app = answerWaitSince(j);
  if (app) return app;
  if (!ts.wrapAsk || j.scheduledTaskId) return null;
  const at = j.lastTurnEdgeAt || ts.realAt || j.lastActivityAt;
  if (j.latestUserFrameAt && at && j.latestUserFrameAt > at) return null;
  return at || null;
}
// 세션 상태 지문 — 폰에 보이는 상태가 바뀌었는지(작업 중↔차례 끝↔대답·승인 기다림↔멈춤, 폰 연결 끊김). 작업 중 계속 바뀌는 마지막 활동 시각은 안 넣음(그때마다 보내지 않게)
export function sessionSig(list) {
  return (Array.isArray(list) ? list : []).map((s) => [s.session, s.state, /^waiting/.test(String(s.state)) ? s.since : "", s.rcLost ? 1 : 0, s.pcWait || ""].join(":")).sort().join("|");
}
// openRequests: Map(local 세션 번호 → 승인 요청 시각) — Claude 앱 기록에서 응답 없이 열려 있는 승인 요청
// life: app-life.mjs의 readAppLife 결과(Claude 앱이 다시 켜진 일) — 폰 연결이 다시 안 붙은 세션 표시(rcLost)
// ry: readRcYield 결과(메모리가 빠듯해 Claude 앱이 폰에서 시작한 세션을 재움 — 그 뒤 폰 연결이 안 돌아온 세션도 rcLost, rcLostBy "mem") · skipLocal: 도우미 세션(따로 「잠듦」으로 보여 줌)
// 승인 방식: Claude 앱 세션 기록의 permissionMode → 정해 둔 다섯 가지(종류 값만 서버로)
export const PERM_KIND = { default: "ask", acceptEdits: "some", auto: "auto", plan: "plan", bypassPermissions: "none", dontAsk: "none" };
// 한도로 멈춘 세션을 목록에 남길지: 풀리는 시각을 모르면 7일 · 알면 풀린 뒤 6시간까지(이어서 하기·알림이 그 뒤에 돌 수 있게)
export function limitHolds(ts, now = Date.now()) {
  if (!ts || ts.state !== "limited") return false;
  const u = Date.parse((ts.limit && ts.limit.until) || ""), at = Date.parse((ts.limit && ts.limit.at) || "");
  return Number.isFinite(u) ? now < u + 6 * 3600e3 : Number.isFinite(at) ? now - at < 7 * 86400e3 : false;
}
export function readAppSessions(openRequests = new Map(), life = null, ry = null, skipLocal = null) {
  const now = Date.now(), out = [];
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    if (!j || j.isArchived || !j.lastActivityAt) continue;
    const old = now - j.lastActivityAt > 3 * 86400e3;
    const ts = turnState(j.lastAssistantCliSessionId || j.cliSessionId);
    if (old && !limitHolds(ts, now)) continue; // 3일 넘은 세션은 빼되, 한도로 멈춘 세션은 풀리는 시각 + 6시간까지 남김(주간 한도는 7일까지 — 2026-12-02 실제)
    let state = "idle", since = j.lastActivityAt;
    const ans = waitAnswerSince(j, ts); // 마지막 말이 질문으로 끝날 때만 — 앱 blocked 또는 질문 단추(wrap_up ask)
    if (openRequests.has(j.sessionId)) { state = "waiting_permission"; since = openRequests.get(j.sessionId); }
    else if (ts.state === "limited") { state = "limited"; since = Date.parse(ts.limit.at || "") || j.lastActivityAt; }
    else if (ts.state === "busy") { const last = ts.realAt || Math.max(j.lastActivityAt, ts.mtime || 0); state = now - last < 10 * 60e3 ? "running" : "stopped"; if (state === "stopped" && ts.realAt) since = ts.realAt; } // D1: 진짜 활동 기준
    else if (ans) { state = "waiting_answer"; since = ans; }
    const auth = ts.state === "auth" ? new Date(Date.parse(ts.at || "") || j.lastActivityAt).toISOString() : null; // 로그인 만료로 멈춘 시각
    // 도우미 세션(지금 것·바뀌기 전 옛 것 — 첫 말이 도우미 표시)은 폰 연결 끊김으로 안 셈: 할 일이 없는 세션이라 카드·다시 붙이기 대상이 아님(지금 도우미는 따로 「잠듦」으로 보여 줌)
    const helperS = (skipLocal && j.sessionId === skipLocal) || firstUserMarked(j.cliSessionId || j.lastAssistantCliSessionId);
    const lifeLost = life && !helperS ? lostSessions(life, [j]).size > 0 && !((ry && ry.attach && ry.attach.get(String(j.sessionId))) >= life.startAt) : false; // 앱이 다시 켜진 뒤 Remote Control이 다시 붙은 기록(attached)이 있으면 끊김 아님
    const memLost = !lifeLost && ry && !helperS && !j.scheduledTaskId ? yieldedSince(ry, String(j.sessionId), linksOf(j)) : null;
    const rcLost = lifeLost || !!memLost;
    // 다시 붙음: 앱이 다시 켜질 때 폰과 연결돼 있던 세션인데 그 뒤 폰 연결이 다시 켜짐 → NeverDownPC 「다시 붙이기」로 깨운 건지 확인
    let rcBackBy = null;
    if (life && !rcLost && (life.prevEnabled.has(j.sessionId) || life.stoppedOnQuit.has(j.sessionId)) && life.enabledSince.has(j.sessionId)) {
      const tp = transcriptPath(j.lastAssistantCliSessionId || j.cliSessionId), tt = tp ? tail(tp, 200_000) : null;
      // 다른 세션이 보낸 메시지(cross-session)로 앱이 다시 켜진 뒤에 들어왔고, 그 안에 표시가 있을 때만(대화 속 다른 곳에 적힌 같은 글자는 안 셈)
      const woke = tt && tt.text.split(/\r?\n/).some((l) => { if (!l.includes("cross-session-message") || !REATTACH_RE.test(l)) return false; try { const o = JSON.parse(l); return o.type === "user" && Date.parse(o.timestamp || 0) >= life.startAt && !JSON.stringify(o.message?.content || "").includes("tool_result"); } catch { return false; } });
      rcBackBy = woke ? "neverdownpc" : "pc";
    }
    out.push({
      session: String(j.sessionId).slice(-8),
      project: path.basename(String(j.cwd || j.originCwd || "")) || null,
      state,
      since: new Date(since).toISOString(),
      at: new Date(j.lastActivityAt).toISOString(),
      model: j.model || null,
      ...(PERM_KIND[j.permissionMode] ? { perm: PERM_KIND[j.permissionMode] } : {}),
      title: typeof j.title === "string" && j.title.trim() ? j.title.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) : null, // 서버로는 「이름 보이기」를 켰을 때만(에이전트가 거름)
      scheduled: !!j.scheduledTaskId,
      link: linkOf(j),
      task: j.scheduledTaskId ? String(j.scheduledTaskId).replace(/[^\w.-]/g, "").slice(0, 40) || null : null,
      src: "app",
      _uf: Number(j.latestUserFrameAt) || 0, _lid: String(j.sessionId), _realAt: Number(ts.realAt) || 0, // 정전 뒤 이어서(powerstop.mjs)가 씀 — PC 안에서만(밑줄은 서버로 안 감)
      ...(rcLost ? { rcLost: true, rcLostSince: new Date(memLost || life.startAt).toISOString(), localId: String(j.sessionId), ...(memLost ? { rcLostBy: "mem" } : {}) } : {}), // 번호 전체는 끊긴 세션만(다시 붙이기용)
      ...(rcBackBy ? { rcBackBy } : {}),
      ...(auth ? { auth, _localId: String(j.sessionId) } : {}), // 로그인 만료 — 시각은 서버로, 번호 전체는 PC 안에서만(도우미 「다시 시도」가 hb login-stalled로 찾음)
      ...(ts.retryAt ? { _retryAt: new Date(ts.retryAt).toISOString() } : {}),
      ...(state === "limited" ? { limit: { kind: ts.limit.kind, until: ts.limit.until }, ...(projectAutoContinueOff(j.cwd || j.originCwd) ? { acOff: true } : {}), _localIdLim: String(j.sessionId) } : {}), // 번호 전체는 PC 안에서만(hb limit-stalled)
      ...(state !== "limited" && ts.resumedBy ? { resumedBy: ts.resumedBy } : {}), // 누가 이었나 — 종류만 // 한도 종류·풀리는 시각만 · 그 폴더 설정에서 「자동으로 이어서」가 꺼졌는지
    });
  }
  out.sort((a, b) => (a.at < b.at ? 1 : -1));
  const top = out.slice(0, 20); // 한도로 멈춘 세션은 오래돼도 20개 밖으로 밀려나지 않게(이어서 하기 대상)
  for (const q of out.slice(20)) if (q.state === "limited" && top.length < 25) top.push(q);
  return top;
}

// 메모리 정리: 끝난 Claude 세션 — 세션 목록 파일의 번호·이름·대화 기록 번호만(Claude 앱의 비밀 열쇠 파일은 안 읽음)
// 뺌: 보관됨 · 고정(isStarred) · 예약 작업 · 도우미 자신(skipLocal) · 승인 대기(openRequests) · 그 밖에 빼라고 한 것(skip — 폰 연결이 끊긴 세션 등)
// 상태(작업 중·멈춤·대답 기다림·한도·로그인 만료)는 hasProc로 프로세스가 있는 세션만 대화 기록 끝을 봐서 가림 — 이름·번호는 PC 안에서만
export function finishedSessions({ skipLocal = null, openRequests = new Map(), skip = new Set(), hasProc = null, now = Date.now() } = {}) {
  const out = [];
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    if (!j || !j.sessionId || j.isArchived || j.isStarred || j.scheduledTaskId || !j.lastActivityAt || now - j.lastActivityAt > 14 * 86400e3) continue;
    const id = String(j.sessionId);
    if (id === skipLocal || openRequests.has(id) || skip.has(id)) continue;
    if (/\\\.homebase\\peer$/i.test(String(j.cwd || ""))) continue; // NeverDownPC가 도우미에게 말을 넣는 빈 폴더의 세션
    const cli = [j.cliSessionId, j.lastAssistantCliSessionId].filter((x) => typeof x === "string" && x);
    if (hasProc && !hasProc({ cli, createdAt: j.createdAt || 0 })) continue;
    const ts = turnState(j.lastAssistantCliSessionId || j.cliSessionId);
    if (ts.state !== "idle" || now - Math.max(j.lastActivityAt, ts.mtime || 0) < 2 * 60e3) continue; // 끝난 차례만(방금 끝난 것은 잠깐 기다림)
    if (waitAnswerSince(j, ts)) continue; // 사람 대답을 기다리는 세션은 끝난 게 아님(같은 판단 — waitAnswerSince)
    if (cli.some((c) => bgOpen(c))) continue; // 뒤에서 돌린 작업이 안 끝났으면 후보 아님(보관하면 그 작업이 꺼질 수 있음 — 2시간짜리 시험 등)
    out.push({ localId: id, title: typeof j.title === "string" && j.title.trim() ? j.title.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) : null, project: path.basename(String(j.cwd || j.originCwd || "")) || null, endedAt: j.lastActivityAt, createdAt: j.createdAt || 0, cli });
  }
  return out;
}
// 뒤에서 돌린 작업(run_in_background — Bash·Agent)을 시작만 하고 끝 알림(<task-notification>)이 없음 — 대화 기록 끝 400KB에서 횟수만 셈(글자는 안 씀) · 모르면 true(조심)
export function bgOpen(cli) {
  const p = transcriptPath(cli); if (!p) return false;
  const t = tail(p, 400_000); if (!t) return true;
  let starts = 0, notes = 0;
  for (const l of t.text.split("\n")) {
    if (l.includes('"type":"assistant"') && l.includes('"run_in_background":true')) starts += (l.match(/"run_in_background":true/g) || []).length;
    else if (l.includes('"type":"user"') && l.includes("<task-notification>")) notes += (l.match(/<task-notification>/g) || []).length;
  }
  return starts > notes;
}
// 지금 일하는 세션의 작업 폴더(소문자 전체 경로): 차례 중 · 승인·대답 기다림 · 멈춤 · 뒤에서 돌린 작업이 안 끝남 — 그 폴더의 프로그램은 「사용 중」
export function busySessionDirs(now = Date.now()) {
  const out = new Set();
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    if (!j || j.isArchived || !j.lastActivityAt || now - j.lastActivityAt > 2 * 86400e3) continue;
    const cli = j.lastAssistantCliSessionId || j.cliSessionId, ts = turnState(cli);
    const busy = ts.state !== "idle" || now - Math.max(j.lastActivityAt, ts.mtime || 0) < 10 * 60e3 || (now - j.lastActivityAt < 86400e3 && bgOpen(cli));
    if (busy) for (const d of [j.cwd, j.originCwd]) if (typeof d === "string" && d.length >= 8) out.add(d.replace(/[\\/]+$/, "").toLowerCase());
  }
  return [...out];
}
// Claude 앱 세션 목록에 있는 대화의 기록 번호(보관한 것 포함) — 디스크 정리에서 이 대화 기록은 건드리지 않음
// 앱 기록 폴더가 있는데 하나도 못 읽으면 null(모름 — 그때는 대화 기록을 정리 대상에서 통째로 뺌)
export function appCliIds() {
  const out = new Set(), files = sessionFiles();
  let read = 0;
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    read++;
    for (const [k, v] of Object.entries(j || {})) if (/cli/i.test(k)) for (const x of [].concat(v)) if (typeof x === "string" && /^[\w-]{8,80}$/.test(x)) out.add(x);
  }
  if (!read && fs.existsSync(SESS_ROOT)) return files.length ? null : [];
  return [...out];
}
// 그 세션들이 지금 보관됐나(정리 결과를 정직하게 셀 때 — 도우미가 말한 수 대신 실제 보관된 수)
export function archivedCount(localIds) {
  const want = new Set(localIds || []); let n = 0;
  if (!want.size) return 0;
  for (const f of sessionFiles()) {
    const m = /(local_[\w-]+)\.json$/.exec(f); if (!m || !want.has(m[1])) continue;
    try { if (JSON.parse(fs.readFileSync(f, "utf8")).isArchived) n++; } catch {}
  }
  return n;
}

// 폰에서 그 세션을 바로 여는 링크 번호(리모트 컨트롤로 연결된 세션만 있음) — claude://code/<번호>
// 앱이 폰 연결을 켤 때 적는 번호는 session_… 형식일 때도 있음 — 같은 뒷부분의 cse_…와 같은 세션(앱 기록으로 확인)
// 최근 7일 쓴 세션의 작업 폴더(소문자 · 전체 경로) — 쓸모없이 잡아먹는 프로그램을 「AI 작업 폴더에서 시작한 것」으로 알아볼 때(이 PC 안에서만)
export function projectDirs() {
  const out = new Set(), now = Date.now();
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    if (!j || now - (j.lastActivityAt || 0) > 7 * 86400e3) continue;
    for (const d of [j.cwd, j.originCwd]) if (typeof d === "string" && d.length >= 8) out.add(d.replace(/[\\/]+$/, "").toLowerCase());
  }
  return [...out];
}
// 그 세션의 폰 링크 전부(cse_…) — 보관이 풀렸는지(unarchive ok) 맞춰 볼 때
export function linksOf(j) { return [].concat(j.bridgeSessionIds || [], j.remoteControlSpawn?.ccrSessionId || []).map((x) => String(x).replace(/^session_/, "cse_")).filter((x) => /^cse_[A-Za-z0-9]{8,64}$/.test(x)); }
export function linkOf(j) {
  const ids = [].concat(j.bridgeSessionIds || [], j.remoteControlSpawn?.ccrSessionId || []).map((x) => String(x).replace(/^session_/, "cse_")).filter((x) => /^cse_[A-Za-z0-9]{8,64}$/.test(x));
  return ids.length ? ids[ids.length - 1] : null;
}
export function sessionInfo(localId) {
  for (const f of sessionFiles()) {
    if (!f.endsWith(localId + ".json")) continue;
    try { const j = JSON.parse(fs.readFileSync(f, "utf8")); return { link: linkOf(j), project: path.basename(String(j.cwd || j.originCwd || "")) || null }; } catch { return null; }
  }
  return null;
}
// 설치를 진행한 세션(설치 시각에 열려 있던, 폰에서 연결된 세션) — 「Claude와 점검 끝내기」가 그 세션으로 바로 이어지게
export function findInstallSession(atMs) {
  let best = null;
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    const link = linkOf(j);
    if (!link || j.scheduledTaskId || !j.createdAt) continue;
    if (j.createdAt <= atMs + 60_000 && (j.lastActivityAt || 0) >= atMs - 60_000 && (!best || j.createdAt > best.createdAt)) best = { link, createdAt: j.createdAt };
  }
  return best ? best.link : null;
}

// NeverDownPC 도우미 세션: 앱의 「물어보기」가 연 세션은 첫 말이 표시로 시작함
export const HELPER_MARKS = ["[NeverDownPC 도우미]", "[NeverDownPC helper]", "[NeverDownPC ヘルパー]"]; // 일본어
const markCache = new Map(); // 대화 기록 번호 → 첫 말에 표시가 있나(첫 말이 적힌 뒤에만 기억)
function firstUserMarked(cliId) {
  if (!cliId) return false;
  if (markCache.has(cliId)) return markCache.get(cliId);
  const p = transcriptPath(cliId);
  if (!p) return false;
  let txt = "";
  try { const fd = fs.openSync(p, "r"), b = Buffer.alloc(24_000), n = fs.readSync(fd, b, 0, b.length, 0); fs.closeSync(fd); txt = b.toString("utf8", 0, n); } catch { return false; }
  const line = txt.split(/\r?\n/).find((l) => /"type":"user"/.test(l));
  if (!line) return false;
  const low = line.toLowerCase(), ok = HELPER_MARKS.some((m) => low.includes(m.toLowerCase())); // 옛 표기 NeverdownPC도(대소문자 안 가림)
  markCache.set(cliId, ok);
  return ok;
}
// 도우미 세션 상태: 기억해 둔 링크의 세션이 있나·보관됐나 + 표시로 시작한 가장 새 세션(30일 안)
export function helperInfo(link) {
  let cur = null, marked = null;
  const now = Date.now();
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    const l = linkOf(j);
    if (!l) continue;
    if (link && l === link) cur = { archived: !!j.isArchived, createdAt: j.createdAt || 0, localId: String(j.sessionId || ""), links: linksOf(j) };
    if (j.isArchived || j.scheduledTaskId || !j.createdAt || now - j.createdAt > 30 * 86400e3) continue;
    if ((!marked || j.createdAt > marked.createdAt) && firstUserMarked(j.cliSessionId || j.lastAssistantCliSessionId)) marked = { link: l, createdAt: j.createdAt };
  }
  return { cur, marked };
}

// 말이 표시로 시작하나 — 앞에 「/homebase 」(도우미 스킬 직접 부름, 2026-11-26 — 도우미를 Sonnet·보통으로)가 있어도 됨.
// 직접 부르면 대화 기록엔 <command-message>…<command-name>/homebase</command-name><command-args>표시 …</command-args>처럼 남아서, 표시 앞의 글이 태그·/homebase뿐이면 시작으로 봄
export function startsWithMark(txt, marks) {
  const low = String(txt || "").toLowerCase();
  for (const m of marks) {
    const i = low.indexOf(m.toLowerCase());
    if (i >= 0 && low.slice(0, i).replace(/<[^>]*>/g, " ").replace(/\/?homebase\b/g, " ").trim() === "") return true;
  }
  return false;
}

// 도우미에게 질문이 도착한 시각들(숫자만 보냄): 최근 쓴 세션의 대화 기록 끝에서 표시로 시작하는 사람 말
// sinceMs보다 새것만 · 대화 글자는 읽어서 표시만 보고 버림(어디에도 안 남김)
export function helperAsks(sinceMs) {
  const out = [];
  for (const f of sessionFiles()) {
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    if (!j || j.scheduledTaskId || (j.lastActivityAt || 0) <= sinceMs) continue;
    for (const id of new Set([j.cliSessionId, j.lastAssistantCliSessionId].filter(Boolean))) {
      const p = transcriptPath(id), tt = p ? tail(p, 1_500_000) : null;
      if (!tt) continue;
      for (const l of tt.text.split(/\r?\n/)) {
        if (!l.includes('"type":"user"') || !/neverdownpc (도우미|helper|ヘルパー)\]/i.test(l)) continue; // 일본어 표시도(전엔 빠져 있었음 — 2026-11-26)
        let o; try { o = JSON.parse(l); } catch { continue; }
        const c = o.message && o.message.content, txt = typeof c === "string" ? c : Array.isArray(c) ? (c.find((x) => x && x.type === "text") || {}).text || "" : "";
        const t = Date.parse(o.timestamp || "");
        if (t > sinceMs && startsWithMark(txt, HELPER_MARKS)) out.push(t);
      }
    }
  }
  return [...new Set(out)].sort((a, b) => a - b);
}

// 승인 대기 헛울림 막기: 요청 뒤에 그 세션이 다른 일을 했거나 보관됐으면 이미 처리된 것으로 봄
export function sessionMovedOn(localId, requestAt) {
  for (const f of sessionFiles()) {
    if (!f.endsWith(localId + ".json")) continue;
    try {
      const j = JSON.parse(fs.readFileSync(f, "utf8"));
      if (j.isArchived) return true;
      return (j.lastActivityAt || 0) > requestAt + 15_000;
    } catch { return false; }
  }
  return false;
}
// 보관된 세션 번호 묶음(골라서 정리하기 — 줄마다 결과)
// 보관하지 못한 세션 다시 보기(hb tidy-left) — 제목·폴더·보관됐는지·고정·일하는 중(지금 값만, PC 안에서만)
export function leftInfo(localIds, now = Date.now()) {
  const want = new Set(localIds || []), out = new Map();
  if (!want.size) return [];
  for (const f of sessionFiles()) {
    const m = /(local_[\w-]+)\.json$/.exec(f); if (!m || !want.has(m[1])) continue;
    let j; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch { continue; }
    const ts = turnState(j.lastAssistantCliSessionId || j.cliSessionId);
    out.set(m[1], { localId: m[1], title: typeof j.title === "string" && j.title.trim() ? j.title.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) : null, project: path.basename(String(j.cwd || j.originCwd || "")) || null, archived: !!j.isArchived, starred: !!j.isStarred, busy: ts.state !== "idle" || now - Math.max(j.lastActivityAt || 0, ts.mtime || 0) < 2 * 60e3 });
  }
  return [...want].map((id) => out.get(id) || { localId: id, gone: true });
}
export function archivedSet(localIds) {
  const want = new Set(localIds || []), out = new Set();
  if (!want.size) return out;
  for (const f of sessionFiles()) {
    const m = /(local_[\w-]+)\.json$/.exec(f); if (!m || !want.has(m[1])) continue;
    try { if (JSON.parse(fs.readFileSync(f, "utf8")).isArchived) out.add(m[1]); } catch {}
  }
  return out;
}
