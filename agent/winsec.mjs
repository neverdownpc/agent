// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 윈도 보안 확인과 멈춤
// winsec.ps1이 읽은 숫자·참거짓·시각(위협 이름·경로·백신 이름은 그 안에서만)으로 상태를 하나 고름:
//   threat  = 아직 처리 안 된 위협(살아 있는 위협 · 최근 30일 찾음 가운데 처리 전·처리 실패 · 실행 중) → 원격 조치·새 폰 연결·저절로 살리기·도우미 넣기를 멈춤
//   off     = 윈도 보안 실시간 보호 꺼짐(다른 백신이 「켜짐」이면 ok) → 조용히 주의만
//   ok      = 나머지 · unknown = 읽지 못함(멈추지 않음 — 단 위협으로 멈춘 뒤 못 읽으면 풀지 않음)
// 서버로는 { s, at }와 사건 종류 네 가지(winsec_threat · winsec_clear · winsec_handled · winsec_off — detail 없음)만 감.
import fs from "node:fs";
import path from "node:path";

// ThreatStatusID(마이크로소프트 문서 MSFT_MpThreatDetection — 2026-11-26 확인): 0 Unknown · 1 Detected · 2 Cleaned · 3 Quarantined · 4 Removed · 5 Allowed · 6 Blocked
//   · 102 QuarantineFailed · 103 RemoveFailed · 104 AllowFailed · 105 Abandoned · 107 BlockedFailed
export const WS_HANDLED = [2, 3, 4, 6]; // 처리됨(이번 시험의 3 = 격리됨)
export const WS_PENDING = [1, 102, 103, 105, 107]; // 찾았는데 아직 처리 전 · 처리 실패(5 허용·104 허용 실패는 회원이 허용한 것이라 뺌 · 0 모름은 뺌)
export const WS_STATES = ["ok", "off", "threat", "unknown"];
export const WS_EVENTS = ["winsec_threat", "winsec_clear", "winsec_handled", "winsec_off"];
const DAY30 = 30 * 86400e3;
const arr = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? [v] : []);

export function winsecPick(raw, now = Date.now()) {
  if (!raw || raw.ok !== true) return { s: "unknown", handledAt: null };
  const det = arr(raw.det).filter((d) => d && Number.isFinite(Date.parse(d.at)) && now - Date.parse(d.at) <= DAY30);
  // ex 3 = Executing — 행동 감지(Behavior:)는 처리(4 Removed 등)가 끝나도 ex를 3으로 남김 → 처리 성공한 찾음의 ex는 안 봄
  const threat = Number(raw.active) > 0 || det.some((d) => WS_PENDING.includes(Number(d.st)) || (Number(d.ex) === 3 && !(WS_HANDLED.includes(Number(d.st)) && d.done !== false)));
  const handled = det.filter((d) => WS_HANDLED.includes(Number(d.st))).map((d) => Date.parse(d.at));
  const handledAt = handled.length ? new Date(Math.max(...handled)).toISOString() : null;
  const s = threat ? "threat" : raw.rt === false && raw.other !== true ? "off" : "ok";
  return { s, handledAt };
}
// prev = { s, at, seen }(seen = 이미 센 마지막 「처리됨」 찾은 시각) → 다음 상태와 사건(바뀔 때만)
export function winsecStep(prev, raw, now = Date.now()) {
  const p = prev && WS_STATES.includes(prev.s) ? prev : null;
  let { s, handledAt } = winsecPick(raw, now);
  if (s === "unknown" && p && p.s === "threat") s = "threat"; // 위협으로 멈춘 뒤 못 읽으면 풀지 않음(읽기를 막아 멈춤을 푸는 길을 닫음)
  const iso = new Date(now).toISOString(), events = [];
  const ev = (kind) => events.push({ src: "homebase", t: iso, kind, id: kind + "@" + iso.slice(0, 16), detail: null });
  if (p && s !== p.s) {
    if (s === "threat") ev("winsec_threat");
    else if (p.s === "threat" && s !== "unknown") ev("winsec_clear");
    if (s === "off" && p.s !== "off") ev("winsec_off");
  } else if (!p && s === "threat") ev("winsec_threat");
  let seen = p ? p.seen || null : handledAt; // 처음 볼 땐 지난 것을 사건으로 만들지 않음
  if (p && handledAt && (!seen || Date.parse(handledAt) > Date.parse(seen))) { if (s !== "threat") ev("winsec_handled"); seen = handledAt; }
  const at = p && p.s === s ? p.at : iso;
  return { state: { s, at, seen }, events };
}
export function loadWinsec(dir) { try { const j = JSON.parse(fs.readFileSync(path.join(dir, "winsec.json"), "utf8")); return WS_STATES.includes(j.s) ? j : null; } catch { return null; } }
export function saveWinsec(dir, st) { try { const f = path.join(dir, "winsec.json"), t = f + ".tmp"; fs.writeFileSync(t, JSON.stringify(st)); fs.renameSync(t, f); } catch {} }
export const WS_STOP_MSG = "윈도 보안이 찾은 위협을 지운 뒤에 할 수 있어요";
