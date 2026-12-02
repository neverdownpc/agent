// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 로컬 AI 서버 확인(Ollama · LM Studio)
// PC 안에서만, 1분마다 자기 자신(127.0.0.1)의 정해 둔 문 두 개에 「살아 있니」를 한 번 물음 — 대답이 왔는지(HTTP 200)만 보고 내용은 읽지 않고 버림.
// 모델 이름·대화·설정·주소는 읽지도 보내지도 않음. 서버로 가는 값: 종류 이름(아래 둘 중)·대답함/안 함·마지막으로 대답한 시각·끊긴 시각뿐.
import fs from "node:fs";
import path from "node:path";
import http from "node:http";

export const LOCAL_AI = [{ kind: "ollama", port: 11434, path: "/api/version" }, { kind: "lmstudio", port: 1234, path: "/v1/models" }];
export const LA_STEADY_MS = 30 * 60e3; // 이만큼 이어서 잘 대답하던 서버가 멈췄을 때만 알림(그때그때 켜고 끄는 사람에게 헛알림을 안 보내려고)
export const LA_DOWN_MS = 10 * 60e3; // 대답이 끊기고 이만큼 지나면 알림
export const LA_BLIP_MS = 3 * 60e3; // 이보다 짧게 놓친 것은 끊긴 것으로 안 침
export const LA_GAP_MS = 5 * 60e3; // 이만큼 못 물어봤으면(PC가 잤거나 NeverDownPC가 꺼져 있었음) 이어진 것으로 안 침
export const LA_FORGET_MS = 7 * 86400e3; // 이만큼 한 번도 대답이 없으면 칸을 없앰(지운 프로그램)

// 한 번 물어보기 → true(200으로 대답) / false. 내용은 받지 않고 흘려 버림
export function probeOne(t, { host = "127.0.0.1", timeout = 2500 } = {}) {
  return new Promise((resolve) => {
    let done = false; const fin = (v) => { if (!done) { done = true; resolve(v); } };
    try {
      const req = http.get({ host, port: t.port, path: t.path, timeout, headers: { accept: "application/json" } }, (res) => { const ok = res.statusCode === 200; res.resume(); res.destroy(); fin(ok); });
      req.on("timeout", () => { req.destroy(); fin(false); });
      req.on("error", () => fin(false));
    } catch { fin(false); }
  });
}

// 판단(시각은 ms): st = { okSince(이번에 이어서 대답하기 시작한 때), lastOk, failSince, downSince(잘 대답하다 끊긴 때 — 알림 후보일 때만), alerted, lastTick }
// → { st, fire: null | "down" | "up", mins } — down은 끊김 하나에 한 번, up은 down을 알린 뒤 다시 대답했을 때 한 번
export function laStep(st0, ok, now) {
  const st = { okSince: null, lastOk: null, failSince: null, downSince: null, alerted: false, lastTick: null, ...(st0 || {}) };
  const gap = st.lastTick != null && now - st.lastTick > LA_GAP_MS;
  st.lastTick = now;
  if (gap) { st.okSince = null; st.failSince = null; if (!st.alerted) st.downSince = null; }
  if (ok) {
    const fire = st.alerted ? "up" : null, mins = fire && st.downSince != null ? Math.max(1, Math.round((now - st.downSince) / 60e3)) : 0;
    if (!st.okSince || st.downSince != null) st.okSince = now;
    st.lastOk = now; st.failSince = null; st.downSince = null; st.alerted = false;
    return { st, fire, mins };
  }
  if (!st.failSince) st.failSince = now;
  if (st.okSince && now - st.failSince >= LA_BLIP_MS) {
    st.downSince = st.lastOk != null && st.lastOk - st.okSince >= LA_STEADY_MS ? st.lastOk : null;
    st.okSince = null;
  }
  if (st.downSince != null && !st.alerted && now - st.downSince >= LA_DOWN_MS) { st.alerted = true; return { st, fire: "down", mins: Math.round((now - st.downSince) / 60e3) }; }
  return { st, fire: null, mins: 0 };
}

// 서버로 보낼 모양: 한 번이라도 대답한 적 있는(7일 안) 서버만 — [{ kind, ok, lastOk, since?, warn? }]
export function laForRelay(all, now) {
  const out = [];
  for (const t of LOCAL_AI) {
    const s = all[t.kind];
    if (!s || !s.lastOk || now - s.lastOk > LA_FORGET_MS) continue;
    const ok = !!s.okSince;
    out.push({ kind: t.kind, ok, lastOk: new Date(s.lastOk).toISOString(), ...(!ok && s.downSince != null ? { since: new Date(s.downSince).toISOString() } : {}), ...(!ok && s.alerted ? { warn: true } : {}) });
  }
  return out;
}

// 파일(~/.homebase/localai.json)에는 다시 켜도 이어 가야 하는 것만: 마지막 대답 시각 · 알린 끊김
export function laLoad(dir) {
  const all = {};
  try { const j = JSON.parse(fs.readFileSync(path.join(dir, "localai.json"), "utf8")); for (const t of LOCAL_AI) { const s = j && j[t.kind]; if (s && Number.isFinite(s.lastOk)) all[t.kind] = { lastOk: s.lastOk, ...(s.alerted && Number.isFinite(s.downSince) ? { alerted: true, downSince: s.downSince } : {}) }; } } catch {}
  return all;
}
export function laSave(dir, all) {
  const o = {};
  for (const t of LOCAL_AI) { const s = all[t.kind]; if (s && s.lastOk) o[t.kind] = { lastOk: s.lastOk, ...(s.alerted && s.downSince != null ? { alerted: true, downSince: s.downSince } : {}) }; }
  try { fs.writeFileSync(path.join(dir, "localai.json"), JSON.stringify(o)); } catch {}
}

// 한 바퀴: 둘 다 물어보고 판단 → { all, fires: [{ kind, fire, mins }], changed(파일에 남길 것이 바뀜) }
export async function laTick(all, now = Date.now(), probe = probeOne) {
  const fires = []; let changed = false;
  for (const t of LOCAL_AI) {
    const before = all[t.kind], ok = await probe(t);
    if (!before && !ok) continue; // 한 번도 대답한 적 없는 서버는 없는 것으로
    const r = laStep(before, ok, now);
    if (!before || !!before.alerted !== !!r.st.alerted) changed = true; // 마지막 대답 시각은 에이전트가 10분마다 따로 남김
    all[t.kind] = r.st;
    if (r.fire) fires.push({ kind: t.kind, fire: r.fire, mins: r.mins });
  }
  return { all, fires, changed };
}
