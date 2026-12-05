// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 중계 서버로 소식 보내는 차례 지키기
// - 한 번에 하나만 보내요. 끝나면(성공·실패·예외 모두) 다음 차례를 꼭 잡아요.
// - 보내는 쪽이 끝나지 않고 걸려 있으면(stuckMs 넘게) 풀고 새로 시작해요. 늦게 끝난 옛 차례는 상태를 건드리지 않아요.
// - 지킴이 판단(relayStale·restartAllowed): 에이전트는 대답하는데 서버에서 오래 아무 대답도 못 받았을 때만 다시 켜기 후보.
export const RELAY_STALE_MS = 6 * 60e3;
export const RELAY_RESTART_MAX = 3;

export function createRelayLoop({ run, log = () => {}, stuckMs = 120_000, minS = 3, maxS = 120, defaultS = 30, setT = setTimeout, clearT = clearTimeout, now = Date.now }) {
  let busy = false, since = 0, gen = 0, again = false, timer = null, lastEnd = 0;
  const clamp = (s) => Math.max(minS, Math.min(maxS, Number(s) || defaultS));
  function schedule(sec) {
    if (timer) clearT(timer);
    timer = setT(() => { timer = null; push(); }, clamp(sec) * 1000);
  }
  async function push() {
    if (busy) {
      if (now() - since < stuckMs) return; // 보내는 중 — 끝나면 다음 차례를 잡음
      log("relay: send stuck " + Math.round((now() - since) / 1000) + "s - starting over");
    }
    busy = true; since = now();
    const my = ++gen;
    let next = defaultS;
    try {
      const r = await run();
      if (Number.isFinite(r)) next = r;
    } catch (e) {
      log("relay push error", String((e && e.message) || e).slice(0, 120));
    } finally {
      if (my === gen) {
        busy = false; lastEnd = now();
        schedule(next);
        if (again) { again = false; setT(() => { push(); }, 500); }
      }
    }
  }
  // 곧바로 한 번 — 보내는 중이면 끝난 뒤 한 번 더
  function soon() { if (busy && now() - since < stuckMs) again = true; else push(); }
  // 밖에서 주기적으로: 걸린 차례 풀기 · 다음 차례가 없거나 너무 오래 안 보냈으면 보내기
  function tick() { if (busy ? now() - since >= stuckMs : !timer || now() - lastEnd > (maxS + 60) * 1000) push(); }
  return { push, soon, schedule, tick, state: () => ({ busy, since, gen, again, timer: !!timer, lastEnd }) };
}

// 끝나지 않을 수 있는 기다림에 시간 한도
export function withTimeout(p, ms, what = "timeout") {
  let t = null;
  return Promise.race([
    Promise.resolve(p).finally(() => clearTimeout(t)),
    new Promise((_, no) => { t = setTimeout(() => no(new Error(what)), ms); }),
  ]);
}

// alive.json(또는 같은 모양의 값)으로 본 「다시 켤 후보」
// 서버가 오류로라도 대답했으면(relayHeardAt) 다시 켜도 소용없어서 빼요. 에이전트가 파일조차 안 쓰면 「대답 없음」 길이 맡아요.
export function relayStale(a, now = Date.now(), staleMs = RELAY_STALE_MS) {
  if (!a || a.relayHold) return false;
  const at = Date.parse(a.at || ""), st = Date.parse(a.startedAt || ""), heard = Date.parse(a.relayHeardAt || "");
  if (!Number.isFinite(at) || now - at > 3 * 60e3) return false;
  if (!Number.isFinite(st) || now - st < staleMs) return false;
  return !Number.isFinite(heard) || now - heard >= staleMs;
}

// 하루(UTC) 횟수 한도 — rec는 { day, n }
export function restartAllowed(rec, now = Date.now(), max = RELAY_RESTART_MAX) {
  const day = new Date(now).toISOString().slice(0, 10);
  const n = rec && rec.day === day ? Number(rec.n) || 0 : 0;
  return n < max ? { ok: true, rec: { day, n: n + 1, at: new Date(now).toISOString() } } : { ok: false, rec: { day, n } };
}

// 「일하는 중」 깃발 — 끝을 알리는 길이 끊겨도(콜백이 안 옴·예외) maxMs가 지나면 스스로 풀고 한 줄 남김
// 쓰는 법: if (f.on) return; f.on = true; … 끝나면 f.on = false
export function busyFlag(name, maxMs, log = () => {}, now = Date.now) {
  let busy = false, since = 0;
  return {
    get on() {
      if (busy && now() - since > maxMs) { log(name + ": stuck " + Math.round((now() - since) / 1000) + "s - released"); busy = false; }
      return busy;
    },
    set on(v) { busy = !!v; if (busy) since = now(); },
  };
}
