// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 메모리가 모자라면 회원이 고른 종류만 저절로 닫기(저절로 살리기 조치 mem_close)
// 판단은 waste.mjs 그대로: 꼬리표(label · label2) · 종류 번호(kindCodeOf) · 회원 표시(waste-marks.json의 keep·refused)
// 닫는 조건 — 모두 맞아야: 남은 메모리 10% 아래가 5분 넘게 · 회원이 고른 종류(로컬 AI·봇은 못 고름) · 「남은 것」이고 새 규칙도 「사용 중」이 아님(모르면 사용 중)
//  · AI 작업이 남긴 묶음만(사람이 켠 다른 프로그램은 처음부터 후보 아님) · 창 없음 · 지금 AI 앱 아래 아님 · 「일부러 도는 것」·「지금은 아님」 표시 없음 · 최근 5분 안에 사람이 PC를 안 씀
// 처음 2주는 그림자(닫았을 것만 셈) — 서버 스위치(shadow · live · off)로 정함 · 닫은 것과 같은 프로그램이 30분 안에 다시 켜지면 그 종류를 바로 멈춤
// 모두 순수 함수 — 시험 relay/memclosetest.mjs

export const MC_KINDS = ["dev", "test", "android", "build", "other"]; // 고를 수 있는 종류 — 로컬 AI(llm)·봇(bot)은 일부러 도는 일이 많아 못 고름
export const MC = { lowPct: 10, lowMin: 5, minRamMb: 50, regretMin: 30, maxGroups: 10 };
export const MC_MODES = ["shadow", "live", "off"];
export const mcMode = (v) => (MC_MODES.includes(v) ? v : "shadow"); // 서버가 말하지 않으면(옛 서버) 그림자
const KIND_ALT = MC_KINDS.join("|");
// 폰 서명: pref_memclose_off · pref_memclose_on_<종류.종류…>(고른 종류 전체를 한 번에 — 빼기도 이걸로)
export const MC_PREF_RE = new RegExp("^pref_memclose_(off|on_((?:" + KIND_ALT + ")(?:\\.(?:" + KIND_ALT + ")){0,4}))$");
const cleanKinds = (L) => [...new Set((Array.isArray(L) ? L : []).map(String).filter((k) => MC_KINDS.includes(k)))];

// config.memClose: { on, kinds[], stopped{종류: 멈춘 시각}, asked }
export function mcPrefs(cfg) {
  const m = (cfg && cfg.memClose) || {}, kinds = cleanKinds(m.kinds);
  const stopped = {}; for (const k of kinds) if (m.stopped && Number(m.stopped[k]) > 0) stopped[k] = Number(m.stopped[k]);
  return { on: m.on === true && kinds.length > 0, kinds, stopped };
}
export function applyMcPref(cfg, action) {
  const m = MC_PREF_RE.exec(String(action)); if (!m) return null;
  const cur = { ...((cfg && cfg.memClose) || {}) };
  if (m[1] === "off") { cur.on = false; return { memClose: cur, msg: "메모리가 모자라면 고른 프로그램 닫기 — 끔" }; }
  const kinds = cleanKinds(m[2].split("."));
  const stopped = { ...(cur.stopped || {}) }; for (const k of kinds) delete stopped[k]; // 다시 고른 종류는 「잘못 닫음」 멈춤을 풂(회원이 직접 다시 켬)
  return { memClose: { ...cur, on: kinds.length > 0, kinds, stopped }, msg: "메모리가 모자라면 고른 프로그램 닫기 — 켬(" + kinds.join(", ") + ")" };
}

// 남은 메모리 10% 아래가 몇 분째인지(1분마다 부름) · 못 읽으면 이어짐을 끊음
export function lowStep(st, availMb, totalMb, now) {
  if (!(availMb >= 0) || !(totalMb > 0)) { st.since = null; return 0; }
  if ((availMb / totalMb) * 100 < MC.lowPct) { if (!st.since) st.since = now; } else st.since = null;
  return st.since ? Math.floor((now - st.since) / 60e3) : 0;
}

// 닫을 것 고르기 — g: waste.mjs analyze의 groups 한 줄 · marks: { keep:[sig], refused:[{sig,start}] }
// 돌려줌: { pick: [묶음…], skip: { 까닭: 개수 } }(까닭은 PC 기록에만)
export function mcPick(groups, prefs, marks) {
  const pick = [], skip = {}, no = (w) => { skip[w] = (skip[w] || 0) + 1; };
  const keep = new Set((marks && marks.keep) || []), refused = (marks && marks.refused) || [];
  for (const g of groups || []) {
    if (!g || !prefs.kinds.includes(g.kind) || !MC_KINDS.includes(g.kind)) { no("kind"); continue; }
    if (prefs.stopped[g.kind]) { no("stopped"); continue; }
    if (g.label !== "left") { no("label"); continue; }
    if (!g.label2 || g.label2 === "use") { no("label2"); continue; } // 애매하면 사용 중
    if (g.tool) { no("tool"); continue; }
    if (g.win) { no("win"); continue; }
    if (g.live) { no("live"); continue; }
    if (keep.has(g.sig) || refused.some((x) => x && x.sig === g.sig && x.start === g.start) || (g.lwhy || []).some((w) => w === "kept" || w === "refused")) { no("marked"); continue; }
    if (!g.rootKey || !(g.keys || []).length) { no("nokey"); continue; } // 닫기 직전 같은 프로그램인지 다시 볼 열쇠가 없음
    if ((g.ramMb || 0) < MC.minRamMb) { no("small"); continue; }
    pick.push(g);
  }
  pick.sort((a, b) => b.ramMb - a.ramMb);
  return { pick: pick.slice(0, MC.maxGroups), skip };
}

// 그때 해도 되나: 끔·종류 없음 · 서버 스위치 off · 메모리 10% 아래 5분 안 됨 → 안 함 · 그 밖 → shadow(셈만) | live(닫기)
export function mcGate(prefs, mode, lowMins) {
  if (!prefs.on) return "off";
  if (mcMode(mode) === "off") return "server_off";
  if (lowMins < MC.lowMin) return "not_low";
  return mcMode(mode);
}

// 후회: 저절로 닫은 것과 같은 프로그램(sig)이 30분 안에 새로 켜짐 → 그 종류들. watch: [{ sig, kind, at }](이 함수가 지난 것·찾은 것을 뺌)
export function mcRegret(watch, groups, now) {
  const kinds = new Set();
  for (let i = watch.length - 1; i >= 0; i--) {
    const w = watch[i];
    if (now - w.at > MC.regretMin * 60e3) { watch.splice(i, 1); continue; }
    if ((groups || []).some((g) => g && g.sig === w.sig && g.start && Date.parse(g.start) > w.at)) { kinds.add(w.kind); watch.splice(i, 1); }
  }
  return [...kinds];
}

// 종류 번호별 개수·MB(그중 ChatGPT가 남긴 개수) — 서버로 가는 건 이 숫자만 · { dev: [n, mb, cx] }
export function kindTally(groups) {
  const t = {};
  for (const g of groups || []) {
    const k = g && g.kind; if (!k) continue;
    const r = t[k] || (t[k] = [0, 0, 0]);
    r[0] += 1; r[1] += Math.round(Number(g.ramMb) || 0); if (g.ai === "cx") r[2] += 1;
  }
  return t;
}
