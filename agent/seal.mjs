// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 이름 잠그기 — 「서버도 못 읽게 잠그기」를 켠 PC만
// 중계 서버로 보내기 바로 전에, 소식 안의 「이름」 칸을 표식(nd. + HMAC 16자)으로 바꾸고, 서버가 처음 보는 표식만 이름 상자(AES-GCM)를 같이 실어요.
// 잠그는 칸: PC 이름 · 세션 프로젝트 폴더·제목 · 예약 작업 id·이름 · Codex 폴더·제목·작업 id · 내 프로그램 이름 · 「저절로 살리기」로 고른 예약 작업 id · 사건의 폴더·작업·이름 칸
// 숫자·종류·시각·세션 번호는 그대로(다음 단계). 원본(agentsState·사건 목록)은 건드리지 않고 사본만 바꿈.
import { isTag } from "./datakey.mjs";

const NAME_KEYS = ["project", "title", "task"]; // 사건 detail 안의 이름 칸(에이전트가 쓰는 것 — 종류 이름·숫자 칸은 그대로)
export function sealBody(body0, dk, devId) {
  const body = JSON.parse(JSON.stringify(body0)), names = {};
  const T = (s) => {
    if (typeof s !== "string" || !s.trim() || isTag(s)) return s;
    const t = dk.tag(s);
    if (!t) return s;
    if (!names[t] && !dk.sentHas(t)) { const b = dk.box(devId, t, s); if (b) names[t] = b; }
    return t;
  };
  const st = body.status;
  if (st && typeof st === "object") {
    if (st.device) st.device = T(st.device);
    const a = st.prefs && st.prefs.auto;
    if (a && Array.isArray(a.schedIds)) a.schedIds = a.schedIds.map(T);
  }
  const ag = body.agents;
  if (ag && typeof ag === "object") {
    const cc = ag.claudeCode;
    if (cc) {
      for (const s of Array.isArray(cc.sessions) ? cc.sessions : []) if (s && typeof s === "object") { if (s.project) s.project = T(s.project); if (s.title) s.title = T(s.title); if (s.task) s.task = T(s.task); } // task: 예약 작업으로 돈 세션의 작업 id(2026-11-26 실제 저장소 확인에서 찾음 — 예약 작업 목록 id와 같은 표식이라 서로 맞춰짐)
      if (cc.helper && typeof cc.helper === "object") { if (cc.helper.project) cc.helper.project = T(cc.helper.project); if (cc.helper.title) cc.helper.title = T(cc.helper.title); }
    }
    for (const x of Array.isArray(ag.sched) ? ag.sched : []) if (x && typeof x === "object") { if (x.id) x.id = T(x.id); if (x.name) x.name = T(x.name); }
    if (ag.codex && Array.isArray(ag.codex.sessions)) for (const s of ag.codex.sessions) if (s && typeof s === "object") { if (s.project) s.project = T(s.project); if (s.title) s.title = T(s.title); if (s.task) s.task = T(s.task); }
    if (ag.antigravity && Array.isArray(ag.antigravity.sessions)) for (const s of ag.antigravity.sessions) if (s && typeof s === "object" && s.project) s.project = T(s.project);
    if (ag.antigravity && Array.isArray(ag.antigravity.sched)) for (const x of ag.antigravity.sched) if (x && typeof x === "object") { if (x.id) x.id = T(x.id); if (x.name) x.name = T(x.name); }
    if (ag.progs && ag.progs.pings && typeof ag.progs.pings === "object") { const p = {}; for (const [k, v] of Object.entries(ag.progs.pings)) p[T(k)] = v; ag.progs.pings = p; }
  }
  for (const e of Array.isArray(body.events) ? body.events : []) {
    const d = e && e.detail;
    if (!d || typeof d !== "object") continue;
    const plainTask = typeof d.task === "string" && !isTag(d.task) ? d.task : null;
    for (const k of NAME_KEYS) if (typeof d[k] === "string") d[k] = T(d[k]);
    if (Array.isArray(d.tasks)) d.tasks = d.tasks.map(T);
    if (plainTask && typeof e.id === "string" && e.id.includes(plainTask)) e.id = e.id.split(plainTask).join(d.task); // 사건 번호 안의 작업 id도(같은 사건은 같은 번호 그대로)
  }
  return { body, names };
}
