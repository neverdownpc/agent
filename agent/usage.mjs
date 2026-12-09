// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 사용량 보기
// 켜기 = Claude 설정(~/.claude/settings.json)의 「상태 줄」을 NeverDownPC 것으로(원래 것은 따로 적어 두고 함께 돌림) · 끄기 = 원래대로.
// 서버로 보내는 것: 5시간·주간 사용 %(정수)·초기화 시각 · 「이 속도면 다 쓰는 때」 · 그 사이 예약 작업 실행 수(숫자만)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { parseCron, nextFire } from "./sched.mjs";
import { findClaudeCli } from "./rc-server.mjs";

export const CLAUDE_SETTINGS = path.join(os.homedir(), ".claude", "settings.json");
// 우리 상태 줄: 웹 설치판(…\.homebase\…\statusline.mjs) 또는 스토어판 별칭(neverdownpc-hb.exe statusline — store.mjs storeMeterCommand)
const isOurs = (sl) => !!sl && typeof sl.command === "string" && ((/statusline\.mjs/i.test(sl.command) && /\.homebase/i.test(sl.command)) || /neverdownpc-hb\.exe"?\s+statusline\b/i.test(sl.command));
export const meterIsCommand = (settingsFile, command) => { const r = readSettings(settingsFile); return !r.err && !!r.j.statusLine && r.j.statusLine.command === command; };
export function meterCommand(nodePath, appDir) { return `"${nodePath}" "${path.join(appDir, "statusline.mjs")}"`; }

function readSettings(file) {
  let txt = null; try { txt = fs.readFileSync(file, "utf8"); } catch (e) { if (e.code === "ENOENT") return { j: {}, txt: null }; return { err: "settings_unreadable" }; }
  try { const j = JSON.parse(txt.replace(/^﻿/, "")); return j && typeof j === "object" && !Array.isArray(j) ? { j, txt } : { err: "settings_unreadable" }; } catch { return { err: "settings_unreadable" }; }
}
function writeSettings(file, j) { fs.mkdirSync(path.dirname(file), { recursive: true }); const tmp = file + ".ndpc-tmp"; fs.writeFileSync(tmp, JSON.stringify(j, null, 2) + "\n"); fs.renameSync(tmp, file); }

// 켜기: 읽을 수 없는 설정이면 손대지 않음 · 처음 한 번 원래 파일을 data에 적어 둠 · 원래 상태 줄은 usage-prev-statusline.json으로
export function enableMeter({ settingsFile = CLAUDE_SETTINGS, dataDir, command }) {
  const r = readSettings(settingsFile);
  if (r.err) return { ok: false, reason: r.err };
  const j = r.j;
  try { const bk = path.join(dataDir, "claude-settings.before-ndpc.json"); if (r.txt != null && !fs.existsSync(bk)) fs.writeFileSync(bk, r.txt); } catch {}
  if (j.statusLine && !isOurs(j.statusLine)) fs.writeFileSync(path.join(dataDir, "usage-prev-statusline.json"), JSON.stringify(j.statusLine));
  j.statusLine = { type: "command", command, padding: 0 };
  writeSettings(settingsFile, j);
  return { ok: true };
}
// 끄기: 우리 상태 줄이면 원래 것으로 되돌림(없었으면 지움). 남이 바꿔 둔 상태 줄은 안 건드림
export function disableMeter({ settingsFile = CLAUDE_SETTINGS, dataDir }) {
  const pf = path.join(dataDir, "usage-prev-statusline.json");
  const r = readSettings(settingsFile);
  if (r.err) return { ok: false, reason: r.err };
  const j = r.j;
  if (isOurs(j.statusLine)) {
    let prev = null; try { prev = JSON.parse(fs.readFileSync(pf, "utf8")); } catch {}
    if (prev && typeof prev === "object") j.statusLine = prev; else delete j.statusLine;
    writeSettings(settingsFile, j);
  }
  try { fs.unlinkSync(pf); } catch {}
  for (const f of ["usage.json", "usage-cli.json", "usage-cli-state.json"]) { try { fs.unlinkSync(path.join(dataDir, f)); } catch {} }
  return { ok: true };
}
export function meterInstalled(settingsFile = CLAUDE_SETTINGS) { const r = readSettings(settingsFile); return !r.err && isOurs(r.j.statusLine); }

// 상태 줄(usage.json)과 터미널 Claude Code /usage(usage-cli.json)가 적어 둔 사용량 중 더 새것 — 초기화 시각이 지난 창은 숫자를 버림(새 창은 다시 알려 줄 때까지 모름)
export function readUsage(dataDir, now = Date.now()) {
  const rd = (f, src) => { try { const x = JSON.parse(fs.readFileSync(path.join(dataDir, f), "utf8")); return x && x.at ? { ...x, src } : null; } catch { return null; } };
  const a = rd("usage.json", "sl"), b = rd("usage-cli.json", "cli");
  const u = a && b ? (Date.parse(b.at) > Date.parse(a.at) ? b : a) : a || b;
  if (!u) return null;
  const w = (x) => (x && Number.isFinite(x.pct) ? (x.reset && Date.parse(x.reset) <= now ? { pct: null, reset: x.reset, over: true } : { pct: x.pct, reset: x.reset || null }) : null);
  return { at: u.at, src: u.src, five: w(u.five), week: w(u.week) };
}
// 흐름 기록(「이 속도면」 계산용) — 바뀌었거나 10분 지났을 때만 한 줄, 8일치
export function noteUsage(dataDir, u, now = Date.now()) {
  const f = path.join(dataDir, "usage-hist.json");
  let h = []; try { h = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
  if (!Array.isArray(h)) h = [];
  if (u && (u.week || u.five)) {
    const s = { t: now, w: u.week?.pct ?? null, wr: u.week?.reset ?? null, f: u.five?.pct ?? null, fr: u.five?.reset ?? null }, last = h[h.length - 1];
    if (!last || last.w !== s.w || last.f !== s.f || now - last.t >= 10 * 60e3) { h.push(s); h = h.filter((x) => now - x.t < 8 * 86400e3).slice(-2000); try { fs.writeFileSync(f, JSON.stringify(h)); } catch {} }
  }
  return h;
}
// 이 속도면 다 쓰는 때: 같은 창(초기화 시각이 같은) 안에서 45분~6시간 전 기록과 비교. 초기화 전에 다 안 쓰면 null
export function etaOf(hist, key, now = Date.now()) {
  const pk = key === "week" ? "w" : "f", rk = key === "week" ? "wr" : "fr";
  const cur = hist[hist.length - 1];
  if (!cur || cur[pk] == null || !cur[rk]) return null;
  if (cur[pk] >= 97) return null; // D4: 거의 다 썼으면 「이 속도면」 대신 「다 썼어요」(화면)
  const base = hist.filter((x) => x[rk] === cur[rk] && x[pk] != null && now - x.t >= 45 * 60e3 && now - x.t <= 6 * 3600e3)[0];
  if (!base || cur[pk] <= base[pk]) return null;
  const rate = (cur[pk] - base[pk]) / (cur.t - base.t); // %/ms
  const eta = cur.t + (100 - cur[pk]) / rate;
  return eta < Date.parse(cur[rk]) ? new Date(eta).toISOString() : null;
}
// 그 사이 예약 작업이 몇 번 시작되나(켜 둔 작업의 cron으로 셈 — 500번까지)
export function runsBetween(crons, fromIso, toIso) {
  const a = Date.parse(fromIso), b = Date.parse(toIso);
  if (!(a < b)) return 0;
  let n = 0;
  for (const c of crons || []) {
    if (!c || c.on === false || !c.cron) continue;
    const pc = parseCron(c.cron); if (!pc) continue;
    let t = a;
    for (let i = 0; i < 500 && n < 500; i++) { const nx = nextFire(pc, t); if (!nx || nx.getTime() >= b) break; n++; t = nx.getTime() + 1000; }
  }
  return n;
}

// ── 터미널 Claude Code의 /usage
// 데스크톱 Claude 앱 세션은 상태 줄을 안 부름 → PC에 깔린 Claude Code(터미널용)에 한 번 로그인해 두면 /usage가 AI를 부르지 않고(비용 0)
// 5시간·주간 %와 초기화 시각을 줌(2026-11-24 확인 — 데스크톱 앱 값과 같음). 기록을 안 남기고 훅·MCP 없이 돌림.
// 「Current session」「Current week (all models)」 두 줄만 뽑고 나머지(모델별 주간 — 모델 이름 · 「무엇 때문에 많이 썼나」)는 버림.
// 로그인 열쇠는 Claude Code가 자기 것으로 씀 — 여기선 안 읽음. 로그인 상태는 auth status의 loggedIn(참/거짓)만 봄(메일 등은 버림).
export const CLI_ARGS = ["-p", "/usage", "--output-format", "json", "--no-session-persistence", "--strict-mcp-config", "--settings", JSON.stringify({ disableAllHooks: true })];
export const LOGIN_MARK = "usage-login.json"; // NeverDownPC(hb usage-login)가 열어 준 로그인이면 { byUs: true } — 끌 때 그 로그인만 로그아웃
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };
// 「Nov 25, 1:39am」·「1:39am」·「Nov 25」 → 이 PC 시간대로 읽음(Claude Code가 이 PC 시간대로 찍음 — 괄호 속 시간대는 앞에서 뗌)
// Claude Code는 분 아래를 버려 1분 이르게 찍음(같은 때 데스크톱 앱 16:40:00Z ↔ CLI 1:39am) → 시각이 있으면 1분 더해 앱과 맞춤
export function parseReset(s, now = Date.now()) {
  const m = /^(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s*)?(?:(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?)?$/i.exec(String(s || "").trim());
  if (!m || (!m[1] && !m[3])) return null;
  const n = new Date(now), y = n.getFullYear(), mo = m[1] ? MON[m[1].toLowerCase()] : n.getMonth(), d = m[1] ? Number(m[2]) : n.getDate();
  if (mo == null || d < 1 || d > 31) return null;
  const h = m[3] ? (Number(m[3]) % 12) + (m[5].toLowerCase() === "p" ? 12 : 0) : 0, mi = m[3] ? Number(m[4] || 0) : 0;
  if (h > 23 || mi > 59) return null;
  const plus = m[3] ? 60e3 : 0; // D3(2026-11-27): 1분 더하기는 그대로(CLI가 분 아래를 버림 — 화면 시각이 맞게) · 같은 창이 03:40·03:41로 흔들리는 것은 서버가 ±10분으로 같은 창으로 봄
  let t = new Date(y, mo, d, h, mi).getTime() + plus;
  if (m[1] && t < now - 180 * 86400e3) t = new Date(y + 1, mo, d, h, mi).getTime() + plus; // 12월에 본 「Jan 2」
  if (!m[1] && t < now - 60e3) t += 86400e3; // 날짜 없이 시각만 — 지났으면 내일
  return new Date(t).toISOString();
}
export function parseCliUsage(text, now = Date.now()) {
  const out = {};
  for (const line of String(text || "").split(/\r?\n/)) {
    // 줄 모양: 「Current session: 7% used · 17m of 5h · resets Dec 10, 2:59am (Asia/Seoul)」 — 가운데 칸은 판마다 더해지기도 해서 %와 「resets …」만 따로 찾음
    const m = /^\s*Current (session|week \(all models\))\s*:\s*(.*)$/i.exec(line);
    if (!m) continue;
    const p = /^<?\s*(\d{1,3})\s*% used\b/i.exec(m[2]), full = !p && /^limit reached\b/i.test(m[2]);
    if (!p && !full) continue;
    const r = /(?:^|[·•|,-])\s*resets\s+(.+?)\s*(?:\([^)]*\))?\s*$/i.exec(m[2]);
    const k = /session/i.test(m[1]) ? "five" : "week";
    if (!out[k]) out[k] = { pct: full ? 100 : Math.max(0, Math.min(100, Number(p[1]))), reset: r ? parseReset(r[1], now) : null };
  }
  return out.five || out.week ? out : null;
}
// 「Claude Code 안에서 돈다」 표시만 빼고 그대로(에이전트는 작업 스케줄러에서 돌아 보통 없음)
function cliEnv() { const e = { ...process.env }; delete e.CLAUDECODE; delete e.CLAUDE_CODE_ENTRYPOINT; return e; }
export function runCli(exe, args, ms = 60_000) {
  return new Promise((resolve) => {
    let c; try { c = execFile(exe, args, { windowsHide: true, timeout: ms, maxBuffer: 8 << 20, env: cliEnv(), cwd: os.tmpdir() }, (err, out) => resolve({ ok: !err, out: String(out || "") })); } catch { return resolve({ ok: false, out: "" }); }
    try { c.stdin.end(); } catch {}
  });
}
// 로그인했나: true · false · null(모름)
export async function cliLoggedIn(exe = findClaudeCli(), run = runCli) {
  if (!exe) return null;
  const r = await run(exe, ["auth", "status", "--json"], 30_000);
  try { const j = JSON.parse(r.out.trim()); return typeof j.loggedIn === "boolean" ? j.loggedIn : null; } catch { return null; }
}
// 점검표 한 줄(hb checks · 도우미 점검 세션용) — 서버의 usageLoginItem과 같은 규칙
export function usageLoginCheck(on, st) {
  if (!on || !st) return null;
  if (st.why === "login") return { group: "homebase", key: "usage_login", status: "warn", value: "PC Claude Code 로그인 필요" };
  if (!st.why) return { group: "homebase", key: "usage_login", status: "ok", value: "로그인됨 · 숫자 받는 중" };
  return null;
}
export function readCliState(dataDir) { try { return JSON.parse(fs.readFileSync(path.join(dataDir, "usage-cli-state.json"), "utf8")); } catch { return null; } }
// 한 번 묻기 → why가 null이면 숫자를 usage-cli.json에 적음.
// why: noexe(Claude Code 없음) · login(로그인 안 됨) · noplan(요금제 숫자 없음 — API 열쇠 로그인 등) · run(못 돌림·못 읽음) · ai(AI가 불렸음 — 멈춤)
export async function fetchCliUsage({ dataDir, exe = findClaudeCli(), now = Date.now, run = runCli } = {}) { // run: 시험용으로 바꿔 끼움
  const prev = readCliState(dataDir) || {};
  const save = (why) => { const st = { t: new Date(now()).toISOString(), why, okAt: why ? prev.okAt || null : new Date(now()).toISOString() }; try { fs.writeFileSync(path.join(dataDir, "usage-cli-state.json"), JSON.stringify(st)); } catch {} return st; };
  if (!exe) return save("noexe");
  const r = await run(exe, CLI_ARGS, 90_000);
  let j = null; try { j = JSON.parse(r.out.trim()); } catch { try { j = JSON.parse(r.out.trim().split("\n").pop()); } catch {} }
  if (!j || typeof j !== "object") return save("run");
  if (Number(j.num_turns) > 0 || Number(j.total_cost_usd) > 0 || (j.modelUsage && Object.keys(j.modelUsage).length)) return save("ai"); // /usage가 AI 대화가 됐으면 멈춤 — 사용량을 쓰면 안 됨
  const u = j.local_command === "usage" ? parseCliUsage(j.result, now()) : null;
  if (u) {
    const f = path.join(dataDir, "usage-cli.json"), tmp = f + ".tmp";
    try { fs.writeFileSync(tmp, JSON.stringify({ at: new Date(now()).toISOString(), five: u.five || null, week: u.week || null })); fs.renameSync(tmp, f); } catch {}
    return save(null);
  }
  const li = await cliLoggedIn(exe, run);
  return save(li === false ? "login" : li === true ? "noplan" : "run");
}
// 끌 때·지울 때: NeverDownPC가 열어 준 로그인일 때만 로그아웃(원래 터미널에서 쓰던 로그인은 그대로)
export async function cliLogoutIfOurs({ dataDir, exe = findClaudeCli() }) {
  const f = path.join(dataDir, LOGIN_MARK);
  let m = null; try { m = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
  if (!m || m.byUs !== true) return false;
  try { fs.unlinkSync(f); } catch {}
  if (!exe) return false;
  return (await runCli(exe, ["auth", "logout"], 30_000)).ok;
}

// 지울 때(uninstall.ps1): node usage.mjs --off — Claude 상태 줄을 원래대로 · NeverDownPC가 열어 준 로그인이면 로그아웃
if (process.argv[1] && /usage\.mjs$/i.test(process.argv[1]) && process.argv.includes("--off")) {
  const dataDir = process.env.HOMEBASE_DATA || path.join(os.homedir(), ".homebase");
  try { disableMeter({ dataDir }); } catch {}
  try { await cliLogoutIfOurs({ dataDir }); } catch {}
}
