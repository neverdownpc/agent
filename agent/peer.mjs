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
// 꺼진(잠든) 도우미 세션은 이 길로 못 깨움 — 화면 없는 Claude Code의 세션 목록엔 꺼진 세션이 안 보이고, 번호로 보내도 「닿을 수 없음」으로 실패함
// 그래서 꺼져 있으면 보내지 않고 바로 「잠듦」으로 실패 → 지금 상태 helperState "asleep" → 폰이 다음 부탁을 새 세션으로 열고 그 세션이 새 도우미가 됨
// 세션이 지금 켜져 있나(세션 목록 ~/.claude/sessions/<pid>.json에서 번호·pid만): true · false(꺼짐) · null(목록을 못 읽음 — 모름)
export function sessionLive(localId, dir = path.join(os.homedir(), ".claude", "sessions")) {
  if (!/^local_[\w-]{8,72}$/.test(String(localId || ""))) return false;
  let files; try { files = fs.readdirSync(dir).filter((f) => /^\d+\.json$/.test(f)); } catch { return null; }
  for (const f of files) {
    let j; try { j = JSON.parse(fs.readFileSync(path.join(dir, f), "utf8")); } catch { continue; }
    if (!j || j.hostSessionId !== localId) continue;
    try { process.kill(Number(j.pid), 0); return true; } catch {}
  }
  return false;
}
// 1분마다 본 결과로 「잠듦」 세기 — 두 번 연달아 꺼져 있어야 잠듦(앱이 막 다시 켜지는 중일 수 있어서) · 모르면(null) 그대로
export const asleepStep = (n, live) => (live === true ? 0 : live === false ? (n | 0) + 1 : n | 0);
export const isAsleep = (n) => (n | 0) >= 2;
// 저절로 살리기 전에: 도우미가 꺼져 있으면 wait(시도도 실패 셈도 안 함 — 깨어나면 다시) · 꺼졌던 표시가 있는데 지금 켜져 있으면 wake(셈 비우고 다시) · 그 밖엔 go · 모르면(null) go
// 도우미가 켜져 있나: 번호를 알면 그 세션 그대로 · 잠들었던 표시가 있는데 새 도우미 번호를 아직 모르면(폰에서 새 도우미를 막 연 1분 사이) 「꺼짐」으로 기다림 — 다음 확인에 켜져 있으면 wake로 셈을 비우고 다시(두 번 보내지 않게) · 그 밖엔 모름(null)
export const helperLiveFor = (localId, liveFn, asleepMark) => (localId ? liveFn(localId) : asleepMark ? false : null);
export const helperGate = (live, asleepMark) => (live === false ? "wait" : live === true && asleepMark ? "wake" : "go");
export const sentOk = (out) => /^\s*SENT\b/m.test(String(out || "")) && !/^\s*FAILED\b/m.test(String(out || ""));
// 보내기 — cwd는 NeverDownPC 전용 빈 폴더(이 폴더의 세션은 NeverDownPC 기록·알림에서 뺌)
export function peerDir(dataDir) { const d = path.join(dataDir, "peer"); try { fs.mkdirSync(d, { recursive: true }); } catch {} return d; }
export function sendToSession({ exe, name, text, dataDir }, cb) {
  if (!name) return cb(false, "no name");
  const args = peerArgs(name, text);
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
// 골라서 정리하기에서 보관하지 못한 세션(PC 안 파일에만 · 24시간) — 회원이 폰에서 「도우미 세션에서 다시 묻기」를 누르면 도우미가 hb tidy-left로 읽고 한 번 물은 뒤 보관
const LF = (dir) => path.join(dir, "tidy-left.json");
export const TIDY_LEFT_TTL = 24 * 3600e3;
export function saveTidyLeft(dir, ids, now = Date.now()) {
  const L = (ids || []).filter((v) => /^local_[\w-]{8,72}$/.test(v)).slice(0, 40);
  try { if (L.length) fs.writeFileSync(LF(dir), JSON.stringify({ at: new Date(now).toISOString(), ids: L })); else fs.rmSync(LF(dir), { force: true }); } catch {}
  return L;
}
export function readTidyLeft(dir, now = Date.now()) {
  let o = null; try { o = JSON.parse(fs.readFileSync(LF(dir), "utf8")); } catch {}
  if (!o || !Array.isArray(o.ids) || !(now - Date.parse(o.at) < TIDY_LEFT_TTL)) return { at: null, ids: [] };
  return { at: o.at, ids: o.ids.filter((v) => /^local_[\w-]{8,72}$/.test(v)) };
}
export function takeDone(dir, seen) {
  let L = []; try { L = JSON.parse(fs.readFileSync(PF(dir), "utf8")); } catch {}
  return (Array.isArray(L) ? L : []).filter((x) => x && x.done && !seen.has(x.id));
}
