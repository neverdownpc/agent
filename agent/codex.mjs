// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Codex(윈도) 지켜보기
// Codex 앱 = 스토어의 ChatGPT 데스크톱 앱(패키지 OpenAI.Codex, 실행 파일 ChatGPT.exe) · 기록 %USERPROFILE%\.codex(CODEX_HOME)
// 1차 범위: ① 놓친 Codex 예약 작업 ② 한도·로그인으로 끝난 차례 ③ Codex 앱 꺼짐 + 폰에서 다시 켜기. 승인 요청은 PermissionRequest 훅으로 감지.
// 서버로는 상태 종류·대화 번호·프로젝트 폴더 이름·예약 작업 id와 시각·결과 종류만(대화 글·지시문·경로는 안 보냄, 이름은 「이름 보이기」 켰을 때만)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { causeAt } from "./sched.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CODEX_APP_ID = "OpenAI.Codex_2p2nqsd0c76g0!App"; // 스토어 앱 — exe를 직접 띄우면 거절돼서 shell:AppsFolder로
export const CODEX_EXE_RE = /^[A-Z]:\\Program Files\\WindowsApps\\OpenAI\.Codex_[^\\]+\\app\\ChatGPT\.exe$/i; // 사용자 폴더의 가짜 ChatGPT.exe는 아님(보안 점검)
export const GRACE_MS = 15 * 60e3; // 예정 + 15분(Codex는 몇 분 어긋나게 도는 장치가 있음 — 이 PC 07:00 → 07:03, 02:00 → 01:57)
export const QUIET_MS = 5 * 60e3; // 차례가 안 끝났는데 대화 기록이 이만큼 안 써지면 「멈춘 듯」(승인 창이 떠 있거나 오래 걸리는 작업 — 승인 창 자체는 기록에 이름이 안 남음, 2026-11-26 실제)
export const EARLY_MS = 15 * 60e3; // 원래 시각보다 이만큼 일찍 돈 것도 그 회차로 셈

export function codexHome() { return process.env.CODEX_HOME || path.join(os.homedir(), ".codex"); }
export function codexInstalled(home = codexHome()) { try { return fs.statSync(home).isDirectory() && (fs.existsSync(path.join(home, "sessions")) || fs.existsSync(path.join(home, "sqlite"))); } catch { return false; } }

// 기록 읽기: 따로 띄운 node(같은 실행 파일)로 codex-read.mjs — 22.12는 --experimental-sqlite가 있어야 하고, 새 판은 그 옵션 없이도 됨
export function readCodexRaw(names, cb, home = codexHome()) {
  const script = path.join(HERE, "codex-read.mjs"), args = [script, home, ...(names ? ["--names"] : [])];
  const run = (flag, next) => execFile(process.execPath, flag ? ["--experimental-sqlite", "--no-warnings", ...args] : ["--no-warnings", ...args], { windowsHide: true, timeout: 20_000, maxBuffer: 4 << 20 }, (err, out) => {
    if (!err) { try { return cb(null, JSON.parse(out)); } catch (e) { return cb(e); } }
    if (next) return next(); cb(err);
  });
  run(true, () => run(false, null));
}

const iso = (ms) => (Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null);
const sec = (v) => (v == null ? NaN : Number(v) * 1000); // threads·turns는 초
const ms = (v) => (v == null ? NaN : Number(v) > 1e12 ? Number(v) : Number(v) * 1000); // automations는 ms(혹시 초면 맞춤)
const cleanId = (v) => String(v || "").replace(/[^\w.-]/g, "").replace(/^[.-]+/, "").slice(0, 40);
const folder = (cwd) => { const b = String(cwd || "").replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").split(/[\\/]/).pop() || ""; return b.replace(/[\u0000-\u001f]/g, "").slice(0, 60); };
const nm = (v) => (typeof v === "string" && v.trim() ? v.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, 60) : null);

// 승인 방식(2026-11-26 실제 기록): 검토자 auto_review → AI 자동 검토 · never → 묻지 않음 · untrusted → 매번 묻기 · on-request·on-failure·세부 설정(granular) → 필요할 때 묻기
export function codexPerm(p) {
  if (!p || typeof p !== "object") return null;
  const pol = String(p.policy || ""), rev = String(p.reviewer || "");
  if (pol === "never") return "none";
  if (/auto/i.test(rev)) return "auto";
  if (pol === "untrusted") return "ask";
  if (pol) return "some";
  return null;
}
// 차례의 끝난 까닭: 한도 · 로그인 · 그 밖 오류 — error_json 글자에서 코드 이름만 찾음
export function turnError(t) {
  const e = String((t && t.error_json) || "").toLowerCase();
  if (!e) return null;
  if (/usage_?limit|rate_?limit|quota|insufficient_?quota/.test(e)) return "limited";
  if (/unauthori[sz]ed|401|auth|login|token.?expired|refresh_?token/.test(e)) return "login";
  return "error";
}
// 대화(세션) 상태: running · quiet(차례 미완료·기록만 조용함 — 멈춤 확정 아님) · idle · stopped(앱이 꺼져 하던 차례가 끊김) · limited · login · error
export function codexSessions(raw, appRunning, now = Date.now(), names = false) {
  const autoByThread = {};
  for (const a of (raw && raw.autos) || []) if (a && a.target_thread_id) autoByThread[a.target_thread_id] = cleanId(a.id);
  for (const r of (raw && raw.runs) || []) if (r && r.thread_id && r.automation_id) autoByThread[r.thread_id] = cleanId(r.automation_id);
  const out = [];
  for (const t of (raw && raw.threads) || []) {
    if (!t || !t.id || Number(t.archived) === 1) continue;
    if (/subagent|guardian/i.test(String(t.source || "") + " " + String(t.thread_source || ""))) continue; // Codex 안의 도우미 AI(승인 자동 검토 guardian_review 등)가 만든 대화 — 회원이 연 대화가 아님(2026-11-26 실제 기록)
    const turns = ((raw.turns || {})[t.id] || []).slice().sort((a, b) => Number(b.started_at || 0) - Number(a.started_at || 0));
    const last = turns[0];
    let state = "idle", at = sec(t.updated_at);
    if (last) {
      const err = turnError(last), done = last.completed_at != null || /complete|fail|error|abort|interrupt|cancel/i.test(String(last.status || ""));
      if (err) state = err;
      else if (!done) state = !appRunning ? "stopped" : Number.isFinite(t.lastWrite) && now - t.lastWrite >= QUIET_MS ? "quiet" : "running";
      at = sec(last.completed_at ?? last.started_at) || at;
    }
    const s = { id: cleanId(t.id), state, at: iso(at), app: "codex" };
    if (state === "quiet") s.quietSince = iso(t.lastWrite);
    const pk = codexPerm(t.perm); if (pk) s.perm = pk;
    const p = folder(t.cwd); if (p) s.project = p;
    if (autoByThread[t.id]) s.task = autoByThread[t.id];
    if (String(t.thread_source || "") === "automation") s.scheduled = true;
    if (names) { const n = nm(t.name) || nm(t.title); if (n) s.title = n; }
    if (s.id && s.at) out.push(s);
  }
  return out.slice(0, 12);
}

// 한도: 마지막 한도 오류(codex-read lim — 7일 창 밖이어도) → { since, until?, plus } · 풀리는 시각이 지났거나 시각을 모르는 채 31일이 지나면 없음
export function codexLimit(raw, now = Date.now()) {
  const l = raw && raw.lim;
  if (!l || !Number.isFinite(Number(l.since))) return null;
  const since = Number(l.since), until = Number.isFinite(Number(l.until)) && Number(l.until) > 0 ? Number(l.until) : null;
  if (until ? until <= now : now - since > 31 * 86400e3) return null;
  return { since: iso(since), ...(until ? { until: iso(until) } : {}), ...(l.plus === true ? { plus: true } : {}) };
}

// 예약 작업: DB의 다음 「원래 시각」(next_run_nominal_at)·마지막 실행(last_run_at)으로 판단 — 지난 결과는 mem에 기억(원래 시각이 넘어가면 DB에서 사라져서)
//   ① 원래 시각이 지나고 15분 넘게 실행이 없으면 「안 돌았음」(앱 꺼짐·PC 잠듦)
//   ② 원래 시각이 앞으로 넘어갔는데 마지막 실행이 그 앞 시각보다 이르면 그 앞 시각을 「안 돌았음」
//   ③ 돌았으면 「돌았음」(+ 그 대화 차례가 한도·로그인으로 끝났으면 limited·login)
//      대상 대화가 있는 작업은 그 대화에 실행 시각 뒤 새 차례가 생겼을 때만 「돌았음」 — 마지막 실행 시각만 바뀌고 새 차례가 없으면
//      한도 중이면 「한도로 못 함」(+ 풀리는 시각) · 아니면 「돌았는지 모름」(unknown — 놓침 알림 안 보냄)
export function codexSched(raw, mem, sessions, events, appOffSince, now = Date.now(), names = false) {
  const out = [], next = {};
  const sess = Object.fromEntries((sessions || []).map((s) => [s.id, s]));
  const lim = codexLimit(raw, now), tt = raw && raw.tt && typeof raw.tt === "object" ? raw.tt : null;
  for (const a of (raw && raw.autos) || []) {
    const id = cleanId(a && a.id); if (!id) continue;
    const on = String(a.status || "ACTIVE").toUpperCase() === "ACTIVE";
    const nominal = ms(a.next_run_nominal_at ?? a.next_run_at), lastRun = ms(a.last_run_at) || 0, nextAt = ms(a.next_run_at);
    const m = (mem && mem[id]) || {};
    let last = m.last || null;
    const outcome = (forMs) => {
      if (lastRun && lastRun >= forMs - EARLY_MS) { // 원래 시각보다 일찍 돌기도 함(실제: 02:00 → 01:57:22)
        const th = a.target_thread_id ? sess[cleanId(a.target_thread_id)] : null;
        const tx = tt && a.target_thread_id ? tt[a.target_thread_id] : null;
        if (tx && !(Number(tx.at) >= forMs - EARLY_MS)) { // 대상 대화에 새 차례가 없음 — 실제로 안 돎
          const limAt = lim && Date.parse(lim.since) <= Math.max(forMs, lastRun) + 60e3;
          return limAt ? { for: iso(forMs), result: "limited", at: iso(lastRun), ...(lim.until ? { until: lim.until } : {}) } : { for: iso(forMs), result: "unknown", at: iso(lastRun) };
        }
        if (tx && (tx.err === "limited" || tx.err === "login") && !(th && th.state === "running")) return { for: iso(forMs), result: tx.err, at: iso(lastRun), ...(tx.err === "limited" && lim && lim.until ? { until: lim.until } : {}) };
        const res = th && th.at && Date.parse(th.at) >= forMs - EARLY_MS && (th.state === "limited" || th.state === "login") ? th.state : th && th.state === "running" && Date.parse(th.at) >= forMs - EARLY_MS ? "running" : "ran";
        return { for: iso(forMs), result: res, at: iso(lastRun), ...(res === "ran" ? { late: Math.max(0, Math.round((lastRun - forMs) / 60000)) } : {}) };
      }
      const cause = causeAt(events, forMs) || (appOffSince && appOffSince <= forMs ? "app" : null);
      return { for: iso(forMs), result: "missed", ...(cause ? { cause } : {}) };
    };
    const edited = m.upd != null && a.updated_at != null && Number(a.updated_at) !== m.upd; // 회원이 시각을 바꿈 → 옛 원래 시각은 안 따짐(실제: 07:00 → 02:00으로 바꾸면 07:00은 그냥 사라짐)
    if (Number.isFinite(nominal)) {
      if (m.nominal && nominal > m.nominal + 60e3 && on && !edited && (m.nominal <= now || (lastRun && lastRun >= m.nominal - EARLY_MS))) last = outcome(m.nominal); // ② 넘어감(지나간 원래 시각, 또는 일찍 돌아 이미 넘어간 것)
      else if (m.nominal && nominal > m.nominal + 60e3 && on && edited && lastRun && lastRun >= m.upd) last = { for: iso(lastRun), result: "ran", at: iso(lastRun), late: 0 }; // 바꾼 뒤 바로 돈 것
      else if (on && now > nominal + GRACE_MS) last = outcome(nominal); // ① 지났는데 안 넘어감
      else if (on && now >= nominal && (!last || Date.parse(last.for) < nominal)) last = { for: iso(nominal), result: "due" };
      else if (last && last.result === "due" && Date.parse(last.for) >= nominal) last = null;
    }
    if (last && (last.result === "running" || (last.result === "unknown" && now - Date.parse(last.for) < 3 * 3600e3))) { const o = outcome(Date.parse(last.for)); if (o.result !== "missed") last = o; }
    else if (last && last.result === "ran" && tt && a.target_thread_id && tt[a.target_thread_id] && last.for) { const o = outcome(Date.parse(last.for)); if (o.result === "limited" || o.result === "unknown") last = o; } // 옛 판이 「돌았음」으로 기억한 것도 대화에 새 차례가 없으면 바로잡음 // 돌던 것 → 끝난 결과로 · 「모름」은 3시간 안 다시 봄(대화 기록이 조금 늦게 써지기도 함)
    const s = { id, on, kind: "cron", app: "codex" };
    if (on && Number.isFinite(nextAt) && nextAt > now) s.next = iso(nextAt);
    if (names) { const n = nm(a.name); if (n) s.name = n; }
    if (last && last.for && now - Date.parse(last.for) <= 7 * 86400e3) s.last = last;
    next[id] = { nominal: Number.isFinite(nominal) ? nominal : m.nominal || null, ...(a.updated_at != null ? { upd: Number(a.updated_at) } : {}), ...(s.last && s.last.result !== "due" ? { last: s.last } : {}) };
    out.push(s);
  }
  return { list: out, mem: next };
}

// 사건: 예약 작업 안 돌았음 · 대화가 한도·로그인으로 끝남 · Codex 앱이 꺼짐(켜 둔 예약 작업이 있을 때만)
export function codexEvents(list, sessions, prevSessions, now = Date.now()) {
  const out = [];
  for (const s of list || []) {
    const l = s.last;
    if (!l || l.result !== "missed" || now - Date.parse(l.for) > 2 * 86400e3) continue;
    out.push({ src: "homebase", t: l.for, kind: "sched_missed", id: "cx-" + s.id + "@" + l.for.slice(0, 16), detail: { task: s.id, for: l.for, app: "codex", ...(l.cause ? { cause: l.cause } : {}) } });
  }
  const prev = Object.fromEntries((prevSessions || []).map((s) => [s.id, s]));
  for (const s of sessions || []) {
    if (s.state !== "limited" && s.state !== "login" && s.state !== "quiet") continue;
    const p = prev[s.id];
    if (!p || p.state === s.state) continue; // 처음 본 것(에이전트 시작 직후)이나 이미 알린 것은 안 침
    if (s.state === "quiet") { if (p.state !== "running") continue; out.push({ src: "homebase", t: s.quietSince, kind: "codex_quiet", id: "cx-" + s.id + "@" + s.quietSince.slice(0, 16) + "q", detail: { ...(s.project ? { project: s.project } : {}), mins: Math.max(5, Math.round((now - Date.parse(s.quietSince)) / 60000)) } }); continue; } // 작업 중이던 대화가 조용해짐 — 차례마다 한 번
    if (now - Date.parse(s.at) > 3 * 3600e3) continue;
    out.push({ src: "homebase", t: s.at, kind: s.state === "limited" ? "codex_limit" : "codex_login", id: "cx-" + s.id + "@" + s.at.slice(0, 16), detail: { ...(s.project ? { project: s.project } : {}), ...(s.task ? { task: s.task } : {}) } });
  }
  return out;
}

// Codex 폰 연결 끊김
// rc: codex-read의 { status: connected|connecting|errored|other, since, at } 또는 null(기록 없음 — 모름)
// 끊긴 채 10분 + PC 인터넷 됨(중계 서버에 소식이 가는 중) → codex_remote_down 한 번 · 다시 붙으면 codex_remote_up(알림 없이 기록만)
// 폰 연결을 안 쓰거나 Codex 앱이 꺼져 있으면 안 봄(앱 꺼짐은 codex_app_down이 따로)
export const RC_DOWN_MS = 10 * 60e3;
export function codexRemote(rc, { remote, running, relayOk }, mem = {}, now = Date.now()) {
  if (!remote || !running) return { state: null, events: [], mem: {} };
  const status = rc && rc.status ? rc.status : null;
  if (!status) return { state: null, events: [], mem };
  const iso = (t) => new Date(t).toISOString();
  const state = status === "connected" ? { status } : { status, since: iso(rc.since) };
  const events = [];
  if (status !== "connected") {
    if (!mem.notified && now - rc.since >= RC_DOWN_MS && relayOk) {
      events.push({ src: "homebase", t: iso(rc.since), kind: "codex_remote_down", id: "cx-rc@" + iso(rc.since).slice(0, 16), detail: { mins: Math.round((now - rc.since) / 60e3) } });
      mem = { since: rc.since, notified: true };
    }
    return { state, events, mem };
  }
  if (mem.notified && mem.since) events.push({ src: "homebase", t: iso(rc.since), kind: "codex_remote_up", id: "cx-rc@" + iso(mem.since).slice(0, 16) + "u", detail: { mins: Math.max(1, Math.round((rc.since - mem.since) / 60e3)) } });
  return { state, events, mem: {} };
}

// 폰에서 Codex 도우미에게 부탁 — 폰 서명한 원격 조치 이름마다 정해 둔 말 하나
// 폰에서 글을 보낼 길은 없음(조치 이름만 오고 글은 여기서 꺼냄) · 말 앞 「NeverDownPC:」로 Codex 안의 neverdownpc 스킬이 받음
export const CODEX_ASK = {
  codex_ask_checks: { ko: "NeverDownPC: 점검 같이 끝내자", en: "NeverDownPC: let's finish the checklist", ja: "NeverDownPC: 点検を一緒に終わらせよう" },
  codex_ask_waste_ai: { ko: "NeverDownPC: 쓸모없이 잡아먹는 프로그램 정리해 줘", en: "NeverDownPC: clean up wasteful programs", ja: "NeverDownPC: 無駄に食っているプログラムを整理して" },
  codex_ask_waste_room: { ko: "NeverDownPC: 메모리 부족 확인해 줘", en: "NeverDownPC: check low memory", ja: "NeverDownPC: メモリ不足を確認して" },
  codex_ask_waste_ssd: { ko: "NeverDownPC: SSD가 뜨거운 까닭 봐 줘", en: "NeverDownPC: find out why the SSD is hot", ja: "NeverDownPC: SSDが熱い理由を見て" },
};
// codex.exe queue — 이미 있는 대화에 말을 넣으면 켜져 있는 Codex 앱이 바로 받아 돎(2026-11-26 실제: 받은 지 8초 만에 답)
export function codexQueueArgs(thread, text) { return ["queue", "--thread", thread, "--message", text]; }
