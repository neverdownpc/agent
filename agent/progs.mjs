// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 내 프로그램 지켜보기 — Pro · 기본 끔
// 회원의 프로그램 끝에 넣은 한 줄(hb ping 이름)이 보낸 「돌았어요」 신호 시각을 이름별로 PC에 적어 둠.
// 서버로는 「내 프로그램 지켜보기」를 켰을 때만 이름(20자)·마지막 신호 시각을 보냄 — 프로그램 내용·파일·경로·명령은 안 보냄
import fs from "node:fs";
import path from "node:path";

export const PROG_NAME_MAX = 20, PROG_MAX = 10;
// 이름 다듬기: 앞뒤 공백·줄바꿈·제어 문자 빼고 20자까지(빈 이름은 null)
export function cleanProgName(v) {
  const s = String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, PROG_NAME_MAX);
  return s || null;
}
export function readPings(dataDir) {
  try { const j = JSON.parse(fs.readFileSync(path.join(dataDir, "progs.json"), "utf8")); return j && typeof j.pings === "object" && j.pings ? j.pings : {}; } catch { return {}; }
}
// 신호 하나 적기 — 이름이 새로 생기면 최근 것 PROG_MAX*2개까지만 둠
export function notePing(dataDir, name, now = Date.now()) {
  const n = cleanProgName(name);
  if (!n) return null;
  const p = readPings(dataDir);
  p[n] = new Date(now).toISOString();
  const keep = Object.entries(p).sort((a, b) => (a[1] < b[1] ? 1 : -1)).slice(0, PROG_MAX * 2);
  try { fs.writeFileSync(path.join(dataDir, "progs.json"), JSON.stringify({ pings: Object.fromEntries(keep) })); } catch {}
  return n;
}
// 서버로 보낼 것: 지난 30일 안의 신호만, 이름·시각
export function pingsForRelay(dataDir, now = Date.now()) {
  const out = {};
  for (const [k, v] of Object.entries(readPings(dataDir))) { const n = cleanProgName(k), t = Date.parse(v); if (n && t && now - t < 30 * 86400e3) out[n] = new Date(t).toISOString(); }
  return out;
}
