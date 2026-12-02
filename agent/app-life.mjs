// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 앱이 다시 켜진 일과 「폰 연결이 다시 안 붙은 세션」 — Claude 앱 기록(main.log)에서 읽음
// 11/21 19:33 앱이 스스로 업데이트하며 다시 켜짐 → 하던 세션 3개 멈춤 → 1개만 폰과 다시 붙음.
// 나머지는 PC에서 그 세션에 말을 보내기 전까지 폰에서 「연결이 끊겼습니다」(폰은 계속 도는 표시).
// 기록 형식은 앱 판마다 바뀔 수 있음 — 못 읽으면 null(아무것도 판단하지 않음).
import fs from "node:fs";

// 앱 기록 시각은 이 PC의 지역 시간
const tsOf = (l) => { const m = l.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2})/); return m ? Date.parse(`${m[1]}T${m[2]}`) : null; };

// text: main.log 내용 → { startAt, update, prevEnabled:Set, stoppedOnQuit:Set, enabledSince:Set }
export function parseAppLife(text) {
  const lines = String(text || "").split("\n");
  let start = -1, prevStart = -1;
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!/\] Starting app \{/.test(lines[i])) continue;
    if (start < 0) start = i; else { prevStart = i; break; }
  }
  if (start < 0) return null;
  const startAt = tsOf(lines[start]);
  if (!startAt) return null;
  const re = /Enabling remote control for session (local_[\w-]+)/;
  const prevEnabled = new Set(), stoppedOnQuit = new Set(), enabledSince = new Set();
  let update = false, quitting = false;
  for (let i = Math.max(0, prevStart); i < start; i++) {
    const l = lines[i];
    let m = l.match(re);
    if (m) prevEnabled.add(m[1]);
    if (/active session\(s\) on quit/.test(l)) quitting = true;
    if (quitting && (m = l.match(/\] Stopping session (local_[\w-]+)/))) stoppedOnQuit.add(m[1]);
    if (/beforeQuitForUpdate|going down for update/.test(l)) update = true;
  }
  // 「Version changed since last launch」도 업데이트로 봄(다시 켜진 뒤 첫 줄들)
  for (let i = start; i < Math.min(lines.length, start + 40); i++) if (/Version changed since last launch/.test(lines[i])) update = true;
  for (let i = start; i < lines.length; i++) { const m = lines[i].match(re); if (m) enabledSince.add(m[1]); }
  return { startAt, update, prevEnabled, stoppedOnQuit, enabledSince };
}

// sessions: Claude 앱 세션 기록(local_*.json 내용) 목록 → 폰 연결이 다시 안 붙은 세션 번호 Set
// 조건: 이전 실행에서 폰 연결이 켜졌거나 끌 때 하던 중이었고 · 폰 연결을 켜 둔 세션 · 최근 3일 안에 쓴 세션 · 다시 켜진 뒤 폰 연결이 다시 안 켜짐 · 보관 안 됨
// (11/22 07:17: 밤새 쉬던 세션 3개가 앱 업데이트로 끊겼는데 「끄기 3시간 안에 쓴 세션」만 세서 1개만 잡혔음 — 쉬던 세션도 폰에선 끊긴 것)
export function lostSessions(life, sessions) {
  const out = new Set();
  if (!life) return out;
  for (const j of sessions) {
    const id = j && j.sessionId;
    if (!id || j.isArchived) continue;
    // 기록 창(main.log 끝)에 이전 실행이 안 보여도: 사람이 폰 연결을 켜 둔 세션(세션 파일의 remoteControlUserEnabled + 폰 링크)이면 셈 — 앱이 며칠씩 켜져 있으면
    // 그 세션을 켠 줄이 옛 기록 파일(main1.log)로 넘어가 못 보던 일(11/22 켬 → 11/27 09:43·10:31 다시 켜진 뒤 끊김 — 전수조사) · 예약 작업 세션은 빼요
    const userRc = j.remoteControlUserEnabled === true && Array.isArray(j.bridgeSessionIds) && j.bridgeSessionIds.length > 0 && !j.scheduledTaskId;
    if (!(life.prevEnabled.has(id) || life.stoppedOnQuit.has(id) || userRc)) continue;
    if (!(j.remoteControlUserEnabled || (Array.isArray(j.bridgeSessionIds) && j.bridgeSessionIds.length))) continue;
    if (!j.lastActivityAt || j.lastActivityAt < life.startAt - 3 * 86400e3) continue;
    if (life.enabledSince.has(id)) continue;
    out.add(id);
  }
  return out;
}

let cache = { key: "", life: null, at: 0 };
export function readAppLife(file) {
  try {
    const st = fs.statSync(file), key = `${st.size}|${st.mtimeMs}`;
    if (key === cache.key || Date.now() - cache.at < 60_000) return cache.life;
    const n = Math.min(st.size, 8_000_000), b = Buffer.alloc(n), fd = fs.openSync(file, "r");
    fs.readSync(fd, b, 0, n, st.size - n); fs.closeSync(fd);
    cache = { key, life: parseAppLife(b.toString("utf8")), at: Date.now() };
    return cache.life;
  } catch { return null; }
}

// Claude 앱 다시 켜기 단계
// 30초마다 셈(앱이 안 보인 횟수): 2번째(약 1분) 다시 켬 · 12번째(그 5분 뒤) 한 번 더 · 22번째(또 5분 뒤 — 꺼진 지 약 11분)에도 안 보이면 「2번 실패」(한 번만)
export const RELAUNCH_AT = [2, 12], RELAUNCH_FAIL_AT = 22;
export function relaunchStep(streak) { return RELAUNCH_AT.includes(streak) ? "relaunch" : streak === RELAUNCH_FAIL_AT ? "fail" : null; }

// 메모리가 빠듯해 Claude 앱이 폰에서 시작한 세션을 재움
// Claude 앱 기록: 「Pausing session local_… (governor_evict, remote-started session yielded)」 → 그 뒤 폰 쪽 세션은 「보관됨」이 되고 입력칸이 없음.
// 그 뒤 다시 붙었거나(main.log 「Remote Control attach … → attached」 · remote-control.log 「attached (attached) … local=…」) 보관이 풀렸으면(「unarchive ok: cse_…」) 괜찮음.
// 반환: { attach: Map<local, ms>, yielded: Map<local, ms>, unarch: Map<cse, ms> } — 줄이 시간 순이라 마지막 값이 가장 새것
export function parseRcYield(mainText, rcText) {
  const attach = new Map(), yielded = new Map(), unarch = new Map();
  const up = (m, k, t) => { if (t && t >= (m.get(k) || 0)) m.set(k, t); };
  for (const l of String(mainText || "").split("\n")) {
    if (!l.includes("local_")) continue;
    let m = l.match(/Remote Control attach for (local_[\w-]+) → attached/);
    if (m) { up(attach, m[1], tsOf(l)); continue; }
    m = l.match(/Pausing session (local_[\w-]+) \(governor_evict, remote-started session yielded\)/);
    if (m) up(yielded, m[1], tsOf(l));
  }
  for (const l of String(rcText || "").split("\n")) {
    let m = l.match(/unarchive ok: (cse_[A-Za-z0-9]+)/);
    if (m) { up(unarch, m[1], tsOf(l)); continue; }
    m = l.match(/attached \(attached\) session=cse_[A-Za-z0-9]+ local=(local_[\w-]+)/);
    if (m) up(attach, m[1], tsOf(l));
  }
  return { attach, yielded, unarch };
}
// 재운 뒤 아직 폰 연결이 안 돌아온 세션이면 재운 시각(ms), 아니면 null · cses: 그 세션의 폰 링크들(cse_…)
export function yieldedSince(ry, localId, cses = []) {
  if (!ry || !localId) return null;
  const y = ry.yielded.get(localId);
  if (!y) return null;
  if ((ry.attach.get(localId) || 0) >= y) return null;
  for (const c of cses) if ((ry.unarch.get(c) || 0) >= y) return null;
  return y;
}
let ryCache = { key: "", ry: null, at: 0 };
function tailText(file, max) {
  const st = fs.statSync(file), n = Math.min(st.size, max), b = Buffer.alloc(n), fd = fs.openSync(file, "r");
  try { fs.readSync(fd, b, 0, n, st.size - n); } finally { fs.closeSync(fd); }
  return { text: b.toString("utf8"), key: `${st.size}|${st.mtimeMs}` };
}
export function readRcYield(mainFile, rcFile) {
  try {
    if (ryCache.ry && Date.now() - ryCache.at < 60_000) return ryCache.ry;
    const a = tailText(mainFile, 8_000_000);
    let b = { text: "", key: "" }; try { b = tailText(rcFile, 2_000_000); } catch {}
    const key = a.key + "|" + b.key;
    if (key !== ryCache.key) ryCache = { key, ry: parseRcYield(a.text, b.text), at: Date.now() };
    else ryCache.at = Date.now();
    return ryCache.ry;
  } catch { return null; }
}
