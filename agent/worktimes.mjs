// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 세션·대화 시각 — 어느 기간에 Claude Code 세션·ChatGPT(Codex) 대화가 언제부터 언제까지 기록됐나(이 PC 안에서만 읽음)
// 대화 글은 읽지 않아요: 파일 만든 시각·마지막으로 바뀐 시각과, 파일 앞쪽의 작업 폴더(cwd)에서 폴더 이름만 꺼냄.
// hb sessions · 앱 안 대화의 base_sessions가 씀
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const HEAD = 64 * 1024, MAX = 80;
// NeverDownPC 자신의 대화(앱 안 대화·도우미 깨우기) 폴더는 뺌
const SELF_DIR = /[\\/]\.homebase[\\/](?:chat|peer)(?:[\\/]|$)/i, SELF_PROJ = /-homebase-(?:chat|peer)$/i;

function cwdOf(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(HEAD), n = fs.readSync(fd, buf, 0, HEAD, 0);
    const m = /"cwd"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(buf.subarray(0, n).toString("utf8"));
    return m ? JSON.parse('"' + m[1] + '"') : null;
  } catch { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch {} }
}
const folderOf = (cwd) => (cwd ? path.basename(String(cwd).replace(/[\\/]+$/, "")) || null : null);
function item(app, file, st, from, to) {
  const last = st.mtimeMs, start = Math.min(st.birthtimeMs || st.ctimeMs || last, last);
  if (last < from || start > to) return null;
  const cwd = cwdOf(file);
  if (cwd && SELF_DIR.test(cwd)) return null;
  return { app, folder: folderOf(cwd), start: new Date(start).toISOString(), last: new Date(last).toISOString() };
}

export function listWork({ home = os.homedir(), hours = 24, end = Date.now() } = {}) {
  const to = end, from = end - hours * 3600e3, out = [];
  const pj = path.join(home, ".claude", "projects");
  let dirs = [];
  try { dirs = fs.readdirSync(pj); } catch {}
  for (const d of dirs) {
    if (SELF_PROJ.test(d)) continue;
    let files = [];
    try { files = fs.readdirSync(path.join(pj, d)).filter((f) => f.endsWith(".jsonl")); } catch { continue; }
    for (const f of files) {
      const p = path.join(pj, d, f);
      try { const it = item("claude", p, fs.statSync(p), from, to); if (it) out.push(it); } catch {}
    }
  }
  // ChatGPT(Codex): sessions/<년>/<월>/<일>/rollout-*.jsonl — 오래 이어진 대화도 잡게 지난 30일 + 기간 폴더를 봄
  const cx = path.join(home, ".codex", "sessions"), seen = new Set();
  const back = Math.max(hours / 24, 30) + 1;
  for (let i = 0; i <= back; i++) {
    const d = new Date(to - i * 86400e3), p2 = (n) => String(n).padStart(2, "0");
    const dir = path.join(cx, String(d.getFullYear()), p2(d.getMonth() + 1), p2(d.getDate()));
    if (seen.has(dir)) continue;
    seen.add(dir);
    let files = [];
    try { files = fs.readdirSync(dir).filter((f) => /^rollout-.*\.jsonl$/.test(f)); } catch { continue; }
    for (const f of files) {
      const p = path.join(dir, f);
      try { const it = item("codex", p, fs.statSync(p), from, to); if (it) out.push(it); } catch {}
    }
  }
  return out.sort((a, b) => Date.parse(b.last) - Date.parse(a.last)).slice(0, MAX);
}

// 가장 많이 겹친 때(동시에 기록이 이어지던 개수)
export function busiest(list) {
  const ev = [];
  for (const x of list) { ev.push([Date.parse(x.start), 1]); ev.push([Date.parse(x.last), -1]); }
  ev.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let n = 0, best = 0, at = null;
  for (const [t, d] of ev) { n += d; if (n > best) { best = n; at = t; } }
  return { n: best, at: at ? new Date(at).toISOString() : null };
}

export function workReport(list, { K, hours, end = Date.now() }) {
  const p2 = (n) => String(n).padStart(2, "0"), at = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const len = (a, b) => { const m = Math.round((Date.parse(b) - Date.parse(a)) / 60e3); return m >= 60 ? Math.round(m / 6) / 10 + K("시간", "h") : m + K("분", "min"); };
  const app = (x) => (x.app === "codex" ? "ChatGPT" : x.app === "antigravity" ? "Antigravity" : "Claude Code");
  const out = [K(`기간: 최근 ${hours}시간 · 이 PC 시간 · 세션·대화 ${list.length}개(처음 기록 ~ 마지막 기록 — 그 사이 쉬었을 수 있어요)`, `Range: last ${hours} h · this PC's time · ${list.length} sessions/chats (first ~ last record — they may have paused in between)`)];
  if (!list.length) { out.push(K("이 기간엔 기록된 세션·대화가 없어요.", "No sessions or chats were recorded in this range.")); return out; }
  const b = busiest(list);
  if (b.n > 1) out.push(K(`가장 많이 겹친 때: ${at(b.at)} — ${b.n}개`, `Most at once: ${at(b.at)} — ${b.n}`));
  const from = end - hours * 3600e3;
  for (const x of list) out.push(`- ${app(x)} · ${x.folder || K("(폴더 모름)", "(unknown folder)")}: ${Date.parse(x.start) < from ? K(`기간 전(${at(x.start)})부터`, `from before the range (${at(x.start)})`) : at(x.start)} ~ ${at(x.last)}${Date.parse(x.start) < from ? "" : ` (${len(x.start, x.last)})`}`);
  out.push(K("세션 제목·대화 글은 읽지 않았어요(시각·폴더 이름만). 예약 작업 실행은 hb status·사건 기록에 있어요.", "Session titles and chat text weren't read (times and folder names only). Scheduled-task runs are in hb status and the events."));
  return out;
}
