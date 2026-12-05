// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 폰 앱에서 골라 정리하기
// - 폰이 서명한 waste_pick_list → PC가 정리 목록을 만들어 자료 열쇠로 잠가 보냄(서버는 못 읽음)
// - 폰이 서명한 waste_pick_<목록 번호표>_<고른 번호 묶음> → PC가 그 목록의 번호만 정중히 닫기·세션 보관
// - 미리 고르지 않음 · 추천 없음 · 사용 중은 고를 수 없음 · 강제로 닫기 없음
export const WPICK = { perDay: 10, failStop: 2, listMs: 5 * 60e3, maxSes: 15, maxAi: 25 };
export const WPICK_LIST = "waste_pick_list";
export const WPICK_RE = /^waste_pick_([0-9a-f]{8})_([0-9a-z]{1,10})$/;
const BR_EXE = { chrome: "chrome", edge: "msedge", firefox: "firefox", whale: "whale", brave: "brave" };
const MAX_N = WPICK.maxSes + WPICK.maxAi; // 번호 1..40 → 묶음 숫자는 2^40 아래(정수로 안전)

// 고른 번호(1부터) → 36진 묶음 글자
export function maskOf(nums) {
  let m = 0;
  for (const n of new Set(nums)) { if (!Number.isInteger(n) || n < 1 || n > MAX_N) return null; m += 2 ** (n - 1); }
  return m > 0 ? m.toString(36) : null;
}
// 36진 묶음 글자 → 고른 번호(1부터) · 이상하면 null
export function numsOf(mask) {
  if (!/^[0-9a-z]{1,10}$/.test(String(mask || ""))) return null;
  const m = parseInt(mask, 36);
  if (!Number.isSafeInteger(m) || m <= 0 || m >= 2 ** MAX_N) return null;
  const out = [];
  for (let n = 1; n <= MAX_N; n++) if (Math.floor(m / 2 ** (n - 1)) % 2) out.push(n);
  return out;
}
export function parsePick(action) {
  const m = WPICK_RE.exec(String(action || ""));
  if (!m) return null;
  const nums = numsOf(m[2]);
  return nums ? { ticket: m[1], nums } : null;
}

// 고를 수 없는 까닭(사용 중): cpu · recent · kept · session · tool · unsure
export function aiBlock(x) {
  const w = Array.isArray(x.lwhy) ? x.lwhy : [];
  if (x.label === "left" && !x.tool && !w.some((c) => c === "kept" || c === "refused" || c === "unsure")) return null;
  if (w.includes("kept") || w.includes("refused")) return "kept";
  if (x.tool || w.some((c) => String(c).startsWith("tool:"))) return "tool";
  if (w.includes("session")) return "session";
  if (x.label === "spin" || w.some((c) => c === "cpu" || c === "burst" || c === "io" || c === "spawn")) return "cpu";
  if (w.includes("unsure")) return "unsure";
  return "recent";
}

// wasteListing()의 결과(PC 안 목록) → 폰에 보낼 목록(이름·프로젝트 폴더·안 쓴 시간·MB만 — 경로·명령줄·번호(pid) 없음)
// items: 번호 n(1부터) → 어느 묶음의 몇 번(PC 안에만)
export function buildPick(L, now = Date.now()) {
  const items = [], view = { ses: [], ai: [], br: [] };
  let n = 0;
  for (const s of (L.ses || []).slice(0, WPICK.maxSes)) {
    n++;
    items.push({ n, g: "ses", i: s.i, localId: s.localId, pick: true });
    view.ses.push({ n, t: s.title ? String(s.title).slice(0, 60) : null, p: s.project ? String(s.project).slice(0, 40) : null, m: Math.max(0, Math.round(Number(s.endedMins) || 0)), mb: Math.round(Number(s.ramMb) || 0) });
  }
  for (const a of (L.ai || []).slice(0, WPICK.maxAi)) {
    n++;
    const why = aiBlock(a);
    items.push({ n, g: "ai", i: a.i, pick: !why });
    view.ai.push({ n, k: a.kind || "other", nm: (a.names || []).slice(0, 3).map((s) => String(s).replace(/\.exe$/i, "").slice(0, 30)), p: a.folder ? String(a.folder).slice(0, 40) : null, q: Math.max(0, Math.round(Number(a.quietMins) || 0)), mb: Math.round(Number(a.ramMb) || 0), ...(why ? { u: why } : {}) });
  }
  // 다른 프로그램(회원이 켠 것 — 안내만): 홈 「AI 작업 자리」 카드와 같은 셈(거의 안 쓰며 200MB 넘음 · CPU 5% 넘음)
  const oth = (L.room || []).filter((x) => (x.idle && x.ramMb >= 200) || x.cpu >= 5).slice(0, 8);
  const exeOf = (s) => String(s || "").toLowerCase().replace(/\.exe$/, "");
  view.oth = oth.map((x) => ({ nm: String(x.name || "?").replace(/\.exe$/i, "").slice(0, 30), mb: Math.round(Number(x.ramMb) || 0), ...(x.cpu >= 5 ? { busy: 1 } : {}) }));
  const inOth = new Set(oth.map((x) => exeOf(x.name)));
  for (const b of (L.browsers || []).slice(0, 5)) if (!inOth.has(BR_EXE[b.k] || b.k)) view.br.push({ k: String(b.k).slice(0, 12), mb: Math.round(Number(b.ramMb) || 0) }); // 「다른 프로그램」에 이미 있는 브라우저는 두 번 안 셈
  return { ticket: L.list, at: now, items, view: { v: 2, ticket: L.list, availMb: L.availMb ?? null, totalMb: L.totalMb ?? null, ...view } };
}

// 고른 번호 확인: 같은 목록 · 5분 안 · 고를 수 있는 것만(하나라도 아니면 아무것도 안 함)
export function checkPick(P, pick, now = Date.now()) {
  if (!P || !pick) return { error: "list_stale" };
  if (now - P.at > WPICK.listMs) return { error: "list_stale" };
  if (pick.ticket !== P.ticket) return { error: "list_changed" };
  const got = pick.nums.map((n) => P.items.find((x) => x.n === n));
  if (!got.length || got.some((x) => !x)) return { error: "bad_pick" };
  if (got.some((x) => !x.pick)) return { error: "in_use" };
  return { ses: got.filter((x) => x.g === "ses"), ai: got.filter((x) => x.g === "ai") };
}

// 하루 횟수 · 연속 두 번 실패하면 그날 멈춤 — rec = { day, n, fails, g }
// g=2: 도우미 쪽 사정(세션 보관을 못 맡김)은 실패로 안 세는 판 — g가 없는 옛 기록의 실패 셈은 믿지 않고 비움(옛 판이 도우미 꺼짐을 실패로 세어 그날 정리가 통째로 멈췄음)
const GEN = 2;
const fresh = (rec, day) => (rec && rec.day === day ? { ...rec, fails: rec.g === GEN ? rec.fails || 0 : 0, g: GEN } : { day, n: 0, fails: 0, g: GEN });
export function pickGate(rec, day) {
  const r = fresh(rec, day);
  if (r.fails >= WPICK.failStop) return { ok: false, why: "stopped", rec: r };
  if (r.n >= WPICK.perDay) return { ok: false, why: "day", rec: r };
  return { ok: true, rec: { ...r, n: r.n + 1 } };
}
// 끝난 뒤: 하나라도 됐으면 실패 셈을 비움 · 아무것도 안 됐으면 하나 더 · soft(도우미 세션이 꺼져 보관을 못 맡김 — 아무것도 건드리지 않았고 사람이 할 일이 아님)면 셈은 그대로
export function pickDone(rec, day, any, soft = false) {
  const r = fresh(rec, day);
  return { ...r, fails: any ? 0 : soft ? r.fails : r.fails + 1 };
}
// 결과 한 줄(숫자만 — 서버·폰이 읽음): c 닫음 · l 안 꺼져 그대로 · s 보관 맡김 · x 사용 중이 돼서 뺌
export const resultMsg = (o) => `wpick c=${o.c | 0} l=${o.l | 0} s=${o.s | 0} x=${o.x | 0}`;
// 보고: 세션 보관은 도우미에게 넣었을 때만 s=개수 · 못 넣었으면(도우미 세션이 멈춤 등) s=0 h=0 — 폰이 「보관하지 못했어요」로 보임(「도우미가 보관해요」 거짓 성공 막기)
export const pickReport = (o) => resultMsg({ c: o.c, l: o.l, x: o.x, s: o.sent ? o.ses : 0 }) + (o.ses > 0 && !o.sent ? " h=0" : "");
