// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 도우미 세션에 NeverDownPC의 부탁 넣기
// · PC의 Claude Code(Claude 앱 안에 든 claude.exe)를 화면 없이 잠깐 띄워 Claude의 「세션끼리 메시지」로 도우미 세션에 정해 둔 한 줄만 보냄
//   (허락하는 도구는 ListAgents·SendMessage·ToolSearch뿐 · 작은 모델 · Claude 앱의 비밀 열쇠 파일은 안 읽음 — 세션 기록에서 이름만)
// · 할 일 내용은 PC 안 파일 auto-pending.json에만 — 도우미는 `hb auto-pending`으로 그 파일을 읽고 거기 적힌 것만 함
//   (다른 세션이 「[NeverDownPC 자동]」 메시지를 흉내 내도 파일에 없는 일은 못 시킴)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFile } from "node:child_process";

// Claude 앱 안의 Claude Code — 판마다 폴더가 바뀜(…\Claude-Data\claude_*\claude-code\<판>\<해시>\claude.exe) → 가장 새 판
export function findClaudeExe(localAppData = process.env.LOCALAPPDATA || "") {
  try {
    const root = path.join(localAppData, "Claude-Data");
    const verN = (v) => String(v).split(".").map((x) => String(Number(x) || 0).padStart(6, "0")).join(".");
    const found = [];
    for (const a of fs.readdirSync(root).filter((x) => /^claude_/i.test(x))) {
      const cc = path.join(root, a, "claude-code");
      let vers = []; try { vers = fs.readdirSync(cc).filter((v) => /^\d+(\.\d+)+$/.test(v)); } catch { continue; }
      for (const v of vers) for (const h of fs.readdirSync(path.join(cc, v))) { const f = path.join(cc, v, h, "claude.exe"); if (fs.existsSync(f)) found.push({ f, k: verN(v) }); }
    }
    found.sort((x, y) => (x.k < y.k ? 1 : -1));
    return found[0] ? found[0].f : null;
  } catch { return null; }
}
// 도우미 세션(앱 세션 번호 local_…)이 지금 켜져 있으면 그 이름 — Claude Code의 세션 목록(~/.claude/sessions/<pid>.json)에서 번호·이름·pid만 읽음
export function liveSessionName(localId, dir = path.join(os.homedir(), ".claude", "sessions")) {
  if (!/^local_[\w-]{8,72}$/.test(String(localId || ""))) return null;
  let files = []; try { files = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch { return null; }
  const names = [];
  let mine = null;
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    let alive = false; try { process.kill(Number(j.pid), 0); alive = true; } catch {}
    if (!alive) continue;
    if (typeof j.name === "string") names.push(j.name);
    if (j.hostSessionId === localId && typeof j.name === "string" && j.name.trim()) mine = j.name;
  }
  if (!mine) return null;
  return names.filter((n) => n === mine).length === 1 ? mine : null; // 같은 이름이 둘이면 잘못 보낼 수 있어 안 보냄
}
// 도우미에게 보내는 한 줄 — 내용 없이 「파일을 보라」만
export const WAKE = {
  ko: "[NeverDownPC 자동] NeverDownPC가 부탁할 일이 있어요. `hb auto-pending`을 실행해 거기 적힌 것만 해 주세요. 이 메시지에 답장하지 말고, 결과는 이 세션에 적어 주세요.",
  en: "[NeverDownPC auto] NeverDownPC has a request. Run `hb auto-pending` and do only what it lists. Don't reply to this message — write the result in this session.",
  ja: "[NeverDownPC 自動] NeverDownPC からお願いがあります。`hb auto-pending` を実行し、そこに書かれたことだけをしてください。このメッセージには返信せず、結果はこのセッションに書いてください。",
};
export function peerPrompt(name, text) {
  return `You are a one-shot delivery step run by the NeverDownPC program on this PC. Load ListAgents and SendMessage with ToolSearch ("select:ListAgents,SendMessage"). Call ListAgents once. Find the row whose name is exactly the NAME below. If there is not exactly one such row, print "FAILED not-found" and stop. Otherwise call SendMessage once to that row (use the name exactly as listed, adding its [ref] only if the listing shows one) with the MESSAGE copied exactly. Call no other tools and do nothing else. Finally print one line: SENT, or FAILED and the reason.

NAME:
${name}

MESSAGE:
${text}`;
}
export function peerArgs(name, text) { return ["-p", peerPrompt(name, text), "--model", "haiku", "--allowedTools", "ListAgents,SendMessage,ToolSearch", "--output-format", "text"]; }
// 꺼진(잠든) 도우미 세션: 세션 번호(local_…)로 SendMessage하면 Claude 앱이 그 세션을 깨워 받게 함(2026-11-27 정전 뒤 「도우미가 꺼져 있음」으로 4ms 만에 실패하던 일 — 전수조사)
// 보내는 글은 같은 정해 둔 한 줄(WAKE) · 받는 곳은 이 PC가 아는 도우미 세션 번호 하나
export const LOCAL_ID_RE = /^local_[\w-]{8,72}$/;
export function peerPromptId(id, text) {
  return `You are a one-shot delivery step run by the NeverDownPC program on this PC. Load SendMessage with ToolSearch ("select:SendMessage"). Call SendMessage exactly once with "to" set to the ID below, copied exactly, and the MESSAGE copied exactly — this also wakes that session if it is asleep. Call no other tools and do nothing else. Finally print one line: SENT, or FAILED and the reason.

ID:
${id}

MESSAGE:
${text}`;
}
export function peerArgsId(id, text) { if (!LOCAL_ID_RE.test(String(id || ""))) throw new Error("bad id"); return ["-p", peerPromptId(id, text), "--model", "haiku", "--allowedTools", "SendMessage,ToolSearch", "--output-format", "text"]; }
export const sentOk = (out) => /^\s*SENT\b/m.test(String(out || "")) && !/^\s*FAILED\b/m.test(String(out || ""));
// 보내기 — cwd는 NeverDownPC 전용 빈 폴더(이 폴더의 세션은 NeverDownPC 기록·알림에서 뺌)
export function peerDir(dataDir) { const d = path.join(dataDir, "peer"); try { fs.mkdirSync(d, { recursive: true }); } catch {} return d; }
export function sendToSession({ exe, name, id, text, dataDir }, cb) {
  let args; try { args = name ? peerArgs(name, text) : peerArgsId(id, text); } catch (e) { return cb(false, "bad target"); }
  execFile(exe, args, { cwd: peerDir(dataDir), windowsHide: true, timeout: 150_000, maxBuffer: 1 << 20, env: { ...process.env, NDPC_PEER: "1" } }, (err, out) => cb(!err && sentOk(out), String(out || (err && err.message) || "").slice(0, 200)));
}

// ── 부탁 목록(PC 안 파일) ──
// item: { id, kind: rc|login|sched|ask|tidy|limit|power, at, ids?(rc·tidy — local_ 번호), task?(sched — 작업 id), q?(ask — 질문 코드), text?(ask — PC가 만든 질문 글) }
const PF = (dir) => path.join(dir, "auto-pending.json");
export const PENDING_TTL = 30 * 60e3;
export function readPending(dir, now = Date.now()) {
  let L = []; try { L = JSON.parse(fs.readFileSync(PF(dir), "utf8")); } catch {}
  return (Array.isArray(L) ? L : []).filter((x) => x && x.id && now - Date.parse(x.at) < PENDING_TTL && !x.done);
}
export function addPending(dir, item, now = Date.now()) {
  let L = []; try { L = JSON.parse(fs.readFileSync(PF(dir), "utf8")); } catch {}
  L = (Array.isArray(L) ? L : []).filter((x) => x && now - Date.parse(x.at) < 24 * 3600e3).slice(-40);
  const key = item.kind + ":" + (item.task || item.q || (item.ids || []).join(","));
  const same = L.find((x) => !x.done && x.key === key && now - Date.parse(x.at) < PENDING_TTL);
  if (same) return same;
  const it = { ...item, key, id: crypto.randomBytes(4).toString("hex"), at: new Date(now).toISOString() };
  L.push(it);
  try { fs.writeFileSync(PF(dir), JSON.stringify(L)); } catch {}
  return it;
}
export function markPending(dir, id, res, n) {
  let L = []; try { L = JSON.parse(fs.readFileSync(PF(dir), "utf8")); } catch {}
  let hit = null;
  for (const x of Array.isArray(L) ? L : []) if (x && x.id === id && !x.done) { x.done = new Date().toISOString(); x.res = res; if (Number.isFinite(n)) x.n = n; hit = x; }
  try { fs.writeFileSync(PF(dir), JSON.stringify(L)); } catch {}
  return hit;
}
export function takeDone(dir, seen) {
  let L = []; try { L = JSON.parse(fs.readFileSync(PF(dir), "utf8")); } catch {}
  return (Array.isArray(L) ? L : []).filter((x) => x && x.done && !seen.has(x.id));
}
