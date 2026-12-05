// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 윈도 업데이트 「다시 시작 기다림」 읽기(관리자 권한 없이 레지스트리 표시만)
// 읽는 것: 업데이트가 설치돼 다시 시작을 기다리는지(예/아니요) · 사용 시간(시작·끝 시)
// 업데이트 이름·KB 번호는 읽지 않음. NeverDownPC는 윈도를 다시 시작하거나 미루거나 사용 시간을 바꾸지 않음 — 알리기만.
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

export const WU_KEYS = [
  "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\WindowsUpdate\\Auto Update\\RebootRequired",
  "HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Component Based Servicing\\RebootPending",
];
export const WU_UX = "HKLM\\SOFTWARE\\Microsoft\\WindowsUpdate\\UX\\Settings";
export const WU_EVERY_MS = 15 * 60e3;

// reg.exe query 출력에서 REG_DWORD 값 하나(없으면 null)
export function regValue(out, name) {
  const m = new RegExp("^\\s*" + name + "\\s+REG_DWORD\\s+0x([0-9a-f]+)\\s*$", "im").exec(String(out || ""));
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return Number.isFinite(n) ? n : null;
}
// reg.exe query 끝난 번호: 0 = 키가 있음
export const regHas = (code) => code === 0;

// st: { since } (기다림이 이어지는 동안 기억 — 다시 켜져도 이어짐) · pending: 지금 기다리는지 · ah: [시작, 끝] 또는 null
// 돌려줌: { st, state(서버로 보낼 값 또는 null), event(기다림이 새로 생긴 때 한 번) }
export function wuStep(st, pending, now = Date.now(), ah = null) {
  if (!pending) return { st: null, state: null, event: null };
  const prev = st && typeof st.since === "string" && Number.isFinite(Date.parse(st.since)) ? st.since : null;
  const since = prev || new Date(now).toISOString();
  const okH = (x) => Number.isInteger(x) && x >= 0 && x <= 23;
  const state = { pending: true, since, ...(Array.isArray(ah) && okH(ah[0]) && okH(ah[1]) ? { ah: [ah[0], ah[1]] } : {}) };
  const event = prev ? null : { src: "homebase", t: since, kind: "wu_restart_pending", id: "wu@" + since.slice(0, 16), detail: null };
  return { st: { since }, state, event };
}

export function loadWu(dir) { try { const j = JSON.parse(fs.readFileSync(path.join(dir, "wu-state.json"), "utf8")); return j && typeof j.since === "string" ? j : null; } catch { return null; } }
export function saveWu(dir, st) { try { const f = path.join(dir, "wu-state.json"); if (st) fs.writeFileSync(f, JSON.stringify(st)); else fs.rmSync(f, { force: true }); } catch {} }

const regQuery = (args) => new Promise((res) => execFile("reg.exe", ["query", ...args], { windowsHide: true, timeout: 20_000 }, (err, out) => res({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, out: String(out || "") })));
// 읽기 — 실패하면 null(그때는 상태를 바꾸지 않음)
export async function readWu() {
  if (process.platform !== "win32") return null;
  try {
    const hits = await Promise.all(WU_KEYS.map((k) => regQuery([k])));
    if (hits.some((h) => h.code !== 0 && h.code !== 1)) return null;
    const ux = await regQuery([WU_UX]);
    const s = regValue(ux.out, "ActiveHoursStart"), e = regValue(ux.out, "ActiveHoursEnd");
    return { pending: hits.some((h) => regHas(h.code)), ah: s != null && e != null ? [s, e] : null };
  } catch { return null; }
}
