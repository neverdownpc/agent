// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Codex(윈도) 기록 읽기 — 따로 띄우는 작은 프로그램(node:sqlite가 node 22.12에선 --experimental-sqlite가 있어야 열려서)
// 실제 기록 모양은 이 PC에서 2026-11-26 확인
// 읽기만(readOnly) · 표준 출력으로 JSON 한 줄. 대화 글·작업 지시문·첫 메시지는 읽지 않음(칸을 고르지 않음). 이름은 --names일 때만.
//   state_<n>.sqlite    threads: id·cwd·created/updated·source·thread_source·archived (+ name)
//   thread_history_<n>.sqlite  thread_turns: 차례마다 status·error_json·시작·끝
//   sqlite/codex.db     automations: id·status·kind·rrule·next_run_at·next_run_nominal_at·last_run_at·target_thread_id (+ name) · automation_runs: 실행 기록
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { codexLimitText, CX_LIMIT_RE } from "./plans.mjs";

const [home, namesArg] = process.argv.slice(2);
const names = namesArg === "--names";
const latest = (re) => { try { return fs.readdirSync(home).map((f) => [f, (f.match(re) || [])[1]]).filter((x) => x[1] != null).sort((a, b) => Number(b[1]) - Number(a[1]))[0]?.[0] || null; } catch { return null; } };
const open = (f) => { try { return f && fs.existsSync(f) ? new DatabaseSync(f, { readOnly: true }) : null; } catch { return null; } };
const cols = (db, t) => { try { return new Set(db.prepare(`pragma table_info("${t}")`).all().map((c) => c.name)); } catch { return new Set(); } };
const pick = (have, want) => want.filter((c) => have.has(c));
const out = { threads: [], turns: {}, autos: [], runs: [] };
const since = Date.now() / 1000 - 7 * 86400; // 지난 7일 안에 바뀐 대화만

const st = open(path.join(home, latest(/^state_(\d+)\.sqlite$/) || "-"));
if (st) {
  const c = cols(st, "threads");
  const want = pick(c, ["id", "cwd", "created_at", "updated_at", "source", "thread_source", "archived", "rollout_path", ...(names ? ["name", "title"] : [])]);
  if (want.includes("id") && want.includes("updated_at")) {
    try { out.threads = st.prepare(`select ${want.join(",")} from threads where updated_at >= ? order by updated_at desc limit 30`).all(since); } catch {}
  }
  st.close();
}
// Codex가 적은 기록 경로가 윈도 긴 경로 모양(\\?\C:\...)일 때가 있음 — 같은 이 PC 안 경로로 바꿈(네트워크 경로 \\?\UNC\·\\서버\는 그대로 두어 아래에서 거름)
for (const t of out.threads) if (typeof t.rollout_path === "string" && /^\\\\\?\\[A-Za-z]:\\/.test(t.rollout_path)) t.rollout_path = t.rollout_path.slice(4);
const th = open(path.join(home, latest(/^thread_history_(\d+)\.sqlite$/) || "-"));
// 마지막 한도 오류(7일 창과 상관없이 — 무료 한도는 몇 주씩 감): 그 차례 시각 + 오류 글에서 뽑은 풀리는 시각·「Plus로 올리라」 여부만 내보냄(글은 안 내보냄)
//   그 뒤 정상으로 끝난 차례가 있으면 한도가 풀린 것 → 안 내보냄
if (th) {
  try {
    const rows = th.prepare("select started_at, completed_at, error_json from thread_turns where error_json is not null order by started_at desc limit 20").all();
    const r = rows.find((x) => CX_LIMIT_RE.test(String(x.error_json || "")));
    if (r) {
      const at = Number(r.completed_at || r.started_at) * 1000, okAfter = th.prepare("select count(*) n from thread_turns where started_at > ? and error_json is null and completed_at is not null").get(Number(r.started_at)).n;
      if (!okAfter && Number.isFinite(at)) { const L = codexLimitText(String(r.error_json).slice(0, 4000), at); out.lim = { since: at, until: L.until, plus: L.plus }; }
    }
  } catch {}
}
if (th && out.threads.length) {
  const c = cols(th, "thread_turns");
  const want = pick(c, ["thread_id", "turn_id", "status", "error_json", "started_at", "completed_at"]);
  if (want.includes("thread_id")) {
    const q = th.prepare(`select ${want.join(",")} from thread_turns where thread_id = ? order by started_at desc limit 3`);
    for (const t of out.threads) { try { out.turns[t.id] = q.all(t.id).map((r) => ({ ...r, error_json: r.error_json ? String(r.error_json).slice(0, 2000) : null })); } catch {} }
  }
}
// 대화마다 마지막 승인 방식: 대화 기록(jsonl) 끝 256KB에서 마지막 turn_context의 approval_policy·approvals_reviewer·권한 묶음 이름만(2026-11-26)
const SESS = [path.resolve(home, "sessions") + path.sep, path.resolve(home, "archived_sessions") + path.sep]; // 보관한 대화도 같은 Codex 폴더 안
const inSess = (p) => { const r = path.resolve(String(p || "")); return !/^\\\\|^\/\//.test(String(p || "")) && SESS.some((d) => r.toLowerCase().startsWith(d.toLowerCase())); }; // 보안 점검(2026-11-26)
const tailText = (f, n) => { try { const st = fs.statSync(f), fd = fs.openSync(f, "r"), len = Math.min(st.size, n), b = Buffer.alloc(len); fs.readSync(fd, b, 0, len, st.size - len); fs.closeSync(fd); return b.toString("utf8"); } catch { return ""; } };
for (const t of out.threads) {
  if (!t.rollout_path || !inSess(t.rollout_path)) continue;
  // 끝 256KB에 없으면(한 차례가 아주 긴 대화) 8MB까지 늘려 다시 찾음 — 마지막 turn_context 한 줄만
  let lines = tailText(String(t.rollout_path), 256 * 1024).split("\n").reverse();
  if (!lines.some((l) => l.includes('"turn_context"'))) lines = tailText(String(t.rollout_path), 8 * 1024 * 1024).split("\n").reverse();
  for (const l of lines) {
    if (!l.includes('"turn_context"')) continue;
    try { const j = JSON.parse(l), p = j.payload || {}; const pol = p.approval_policy; t.perm = { policy: typeof pol === "string" ? pol : pol && typeof pol === "object" ? Object.keys(pol)[0] : null, reviewer: typeof p.approvals_reviewer === "string" ? p.approvals_reviewer : null, profile: String(p.active_permission_profile?.id || p.permission_profile?.type || "").slice(0, 40) }; } catch {}
    break;
  }
}
// Codex 앱 설정 세 개(Launch at login · Prevent sleep while running · Keep this PC awake) — 저장 자리를 몰라 설정 파일들에서 그 이름의 참·거짓만 찾음(못 찾으면 null)
const SET = { launch: /launch_?at_?login/i, sleep: /prevent_?sleep_?while_?running/i, rcAwake: /keep_?remote_?control_?awake/i };
out.settings = { launch: null, sleep: null, rcAwake: null };
const seek = (o, depth = 0) => { if (!o || typeof o !== "object" || depth > 6) return; for (const [k, v] of Object.entries(o)) { for (const [n, re] of Object.entries(SET)) if (re.test(k) && typeof v === "boolean") out.settings[n] = v; if (typeof v === "string" && v.length < 200000 && /^[\[{]/.test(v)) { try { seek(JSON.parse(v), depth + 1); } catch {} } else seek(v, depth + 1); } };
try { seek(JSON.parse(fs.readFileSync(path.join(home, ".codex-global-state.json"), "utf8"))); } catch {}
const gs = open(path.join(home, ".codex-global-state.sqlite"));
if (gs) { try { for (const r of gs.prepare("select key, value from settings").all()) { const o = {}; try { o[r.key] = JSON.parse(r.value); } catch { o[r.key] = r.value === "true" ? true : r.value === "false" ? false : r.value; } seek(o); } } catch {} gs.close(); }
try { for (const ln of fs.readFileSync(path.join(home, "config.toml"), "utf8").split("\n")) { const m = ln.match(/^\s*([\w.-]+)\s*=\s*(true|false)\s*$/); if (m) for (const [n, re] of Object.entries(SET)) if (re.test(m[1])) out.settings[n] = m[2] === "true"; } } catch {}
// Codex 폰 연결(Remote connections)을 쓰는지 — 등록된 연결이 켜져 있는지만(주소·이름은 안 읽음)
const st2 = open(path.join(home, latest(/^state_(\d+)\.sqlite$/) || "-"));
if (st2) { try { const c = cols(st2, "remote_control_enrollments"); if (c.has("remote_control_enabled")) out.remote = st2.prepare("select count(*) n from remote_control_enrollments where remote_control_enabled = 1").get().n > 0; } catch {} st2.close(); }
// Codex 폰 연결 상태 — logs_<n>.sqlite의 remote_control::websocket 「next_status=…」 줄에서 상태 낱말과 시각만
//   실제(2026-11-26 와이파이 시험): Connected→Connecting(끊김) → Errored(다시 붙기 실패, 30초쯤마다) → Connected(3분 18초 뒤). 기록은 3시간쯤만 남음 — 줄이 없으면 null(모름)
// 계정 번호·서버 번호·설치 번호·주소·오류 글은 읽어도 내보내지 않음
const lg = open(path.join(home, latest(/^logs_(\d+)\.sqlite$/) || "-"));
if (lg) {
  try {
    const rows = lg.prepare("select ts, feedback_log_body b from logs where target like '%remote_control::websocket' and feedback_log_body like '%next_status=%' order by ts desc, id desc limit 200").all();
    const W = { connected: "connected", connecting: "connecting", errored: "errored" };
    const st = (b) => { const m = String(b || "").match(/next_status=(\w+)/); return m ? W[m[1].toLowerCase()] || "other" : null; };
    const list = rows.map((r) => ({ t: Number(r.ts) * 1000, s: st(r.b) })).filter((x) => x.s && Number.isFinite(x.t));
    if (list.length) {
      const now = list[0];
      let since = now.t;
      if (now.s !== "connected") for (const x of list) { if (x.s === "connected") break; since = x.t; } // 마지막으로 붙어 있던 뒤 처음 끊긴 때
      out.rc = { status: now.s, since, at: now.t };
    }
  } catch {}
  lg.close();
}
// Codex 도우미 대화: NeverDownPC 안내서를 쓴(hb.cmd를 실행한) 가장 최근 대화
// 대화 기록 파일에서 「.homebase\hb.cmd」 글자가 있는지만 봄(대화 글은 꺼내지 않음) · 최근 8개 · 파일마다 끝 4MB까지 · 번호는 PC 안에서만 씀(서버엔 있음/없음만)
{
  const NEEDLE = [1, 2, 4].map((n) => Buffer.from(".homebase" + "\\".repeat(n) + "hb.cmd")); // 기록 파일 안에서 역슬래시가 1·2·4개로 적힘(명령 글 · JSON · 코드 속 JSON)
  const cand = out.threads.filter((t) => t.rollout_path && inSess(t.rollout_path) && !/subagent|guardian/i.test(String(t.source || "") + String(t.thread_source || ""))).slice(0, 8);
  for (const t of cand) {
    try {
      const fd = fs.openSync(String(t.rollout_path), "r"), size = fs.fstatSync(fd).size, n = Math.min(size, 4 * 1024 * 1024), buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, size - n); fs.closeSync(fd);
      if (NEEDLE.some((x) => buf.includes(x))) { out.helperThread = t.id; break; }
    } catch {}
  }
}
// Codex 사용량·플랜: 가장 최근 대화 기록 끝의 사용량 줄(token_count의 rate_limits)
//   요금제 칸·기간마다 쓴 %·기간(분)·초기화 시각만 꺼냄(크레딧·계정 칸은 버림) · 최근 3개 대화 · 파일마다 끝 512KB
{
  const cand = out.threads.filter((t) => t.rollout_path && inSess(t.rollout_path)).slice(0, 3);
  for (const t of cand) {
    try {
      const fd = fs.openSync(String(t.rollout_path), "r"), size = fs.fstatSync(fd).size, n = Math.min(size, 512 * 1024), buf = Buffer.alloc(n);
      fs.readSync(fd, buf, 0, n, size - n); fs.closeSync(fd);
      const lines = buf.toString("utf8").split("\n");
      for (let i = lines.length - 1; i >= 0; i--) {
        if (lines[i].indexOf('"rate_limits"') < 0) continue;
        let j; try { j = JSON.parse(lines[i]); } catch { continue; }
        const rl = j && j.payload && j.payload.rate_limits;
        if (!rl || typeof rl !== "object") continue;
        const w = (x) => (x && typeof x === "object" ? { used_percent: x.used_percent, window_minutes: x.window_minutes, resets_at: x.resets_at } : null);
        out.rl = { plan_type: typeof rl.plan_type === "string" ? rl.plan_type.slice(0, 20) : null, primary: w(rl.primary), secondary: w(rl.secondary) };
        if (typeof j.timestamp === "string") out.rlAt = j.timestamp;
        break;
      }
    } catch {}
    if (out.rl) break;
  }
}
// 차례가 안 끝난 대화: 대화 기록 파일이 마지막으로 쓰인 시각만(승인 창이 떠 있으면 몇 분씩 아무것도 안 써짐 — 2026-11-26 실제) · 경로는 밖으로 안 내보냄
for (const t of out.threads) {
  const open = (out.turns[t.id] || [])[0];
  if (open && open.completed_at == null && t.rollout_path && inSess(t.rollout_path)) { try { t.lastWrite = fs.statSync(String(t.rollout_path)).mtimeMs; } catch {} }
  delete t.rollout_path;
}
const cx = open(path.join(home, "sqlite", "codex.db"));
if (cx) {
  const c = cols(cx, "automations");
  const want = pick(c, ["id", "status", "kind", "rrule", "next_run_at", "next_run_nominal_at", "last_run_at", "target_thread_id", "created_at", "updated_at", ...(names ? ["name"] : [])]);
  if (want.includes("id")) { try { out.autos = cx.prepare(`select ${want.join(",")} from automations limit 30`).all(); } catch {} }
  const rc = cols(cx, "automation_runs");
  const rw = pick(rc, ["thread_id", "automation_id", "status", "created_at", "updated_at"]);
  if (rw.includes("automation_id")) { try { out.runs = cx.prepare(`select ${rw.join(",")} from automation_runs order by created_at desc limit 60`).all(); } catch {} }
  cx.close();
}
// 예약 작업 대상 대화의 마지막 차례(시작 시각 · 한도·로그인으로 끝났는지 종류만) — 「마지막 실행 시각」만 바뀌고 대화엔 새 차례가 없으면 실제로 안 돈 것(한도로 건너뜀)
if (th) {
  out.tt = {};
  try {
    const q = th.prepare("select started_at, error_json from thread_turns where thread_id = ? order by started_at desc limit 1");
    for (const a of out.autos) {
      const id = a && a.target_thread_id; if (!id || out.tt[id]) continue;
      const r = q.get(String(id)), e = r && r.error_json ? String(r.error_json) : "";
      out.tt[id] = r ? { at: Number(r.started_at) * 1000, ...(e ? { err: CX_LIMIT_RE.test(e) ? "limited" : /unauthori[sz]ed|401|auth|login|token.?expired|refresh_?token/i.test(e) ? "login" : "error" } : {}) } : { at: null };
    }
  } catch {}
  th.close();
}
process.stdout.write(JSON.stringify(out));
