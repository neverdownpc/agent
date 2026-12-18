// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 에이전트는 한 PC에 하나만 — 중계 서버로 무엇이든 보내기 전에 127.0.0.1 포트를 먼저 잡아요.
// 포트는 운영체제가 지켜 주는 잠금이에요: 잡은 프로세스가 끝나면 저절로 풀리고, 둘이 같이 잡을 수 없어요.
// 같은 연결 열쇠와 이어 가는 값(chain.json)으로 두 에이전트가 동시에 소식을 보내면 서버가 「열쇠 복제」로 보고 PC를 멈추니까,
// 포트를 못 잡은 쪽은 아무것도 보내지 않고 끝나요.
// 지킴이 판단(watchdogStep)도 여기 — watchdog.ps1(웹 설치판)이 같은 규칙을 PowerShell로 따라 해요.

// 포트 잡기: 잡으면 { ok:true } · 정해 둔 횟수만큼 기다려도 잡혀 있으면 { ok:false, why:"busy", other } · 다른 오류면 { ok:false, why:"error", code }
// quickIfOther: 처음 막혔을 때 다른 판이 대답하면 기다리지 않고 바로 포기(스토어판 — 시작 메뉴에서 다시 눌렀을 때)
export async function holdPort(server, port, { host = "127.0.0.1", tries = 30, waitMs = 1000, otherAnswers = null, quickIfOther = false } = {}) {
  const once = () => new Promise((resolve) => {
    const onErr = (e) => { server.off("listening", onOk); resolve(e); };
    const onOk = () => { server.off("error", onErr); resolve(null); };
    server.once("error", onErr);
    server.once("listening", onOk);
    try { server.listen(port, host); } catch (e) { server.off("error", onErr); server.off("listening", onOk); resolve(e); }
  });
  const ask = async () => { if (!otherAnswers) return false; try { return (await otherAnswers()) === true; } catch { return false; } };
  for (let i = 0; i <= tries; i++) {
    const e = await once();
    if (!e) return { ok: true, tries: i };
    if (e.code !== "EADDRINUSE") return { ok: false, why: "error", code: String(e.code || e.message || e).slice(0, 60) };
    if (i === 0 && quickIfOther && (await ask())) return { ok: false, why: "busy", other: true };
    if (i < tries) await new Promise((r) => setTimeout(r, waitMs));
  }
  return { ok: false, why: "busy", other: await ask() };
}

// 지킴이 한 번의 판단 — answered: /health 대답 · procAlive: 이 폴더의 에이전트 프로세스가 있는지(true·false · 못 보면 null)
// woke: 지난 지킴이가 오래전(PC가 잠들었거나 꺼져 있다 막 돌아옴) · strikes: 「살아 있는데 대답 없음」이 이어진 횟수
// none: 할 일 없음 · start: 새로 띄움 · wait: 두 번째를 띄우지 않고 다음 차례에 다시 봄 · replace: 먹통인 에이전트를 끝내고 새로 띄움
export const REPLACE_AFTER = 3; // 지킴이 5분 간격 — 세 번이면 10분 넘게 먹통
export function watchdogStep({ answered, procAlive, woke = false, strikes = 0 }) {
  if (answered) return { act: "none", strikes: 0 };
  if (procAlive !== true) return { act: "start", strikes: 0 }; // 없거나 못 봄 — 띄움(두 번째였다면 포트를 못 잡고 스스로 끝남)
  const n = (Number(strikes) || 0) + 1;
  if (!woke && n >= REPLACE_AFTER) return { act: "replace", strikes: 0 };
  return { act: "wait", strikes: n };
}
// 지킴이는 5분마다 — 지난 차례가 11분보다 오래전이면 그 사이 PC가 잠들었거나 꺼져 있었음
export const WAKE_GAP_MS = 11 * 60e3;
export function justWoke(lastIso, now = Date.now()) {
  const t = lastIso ? Date.parse(lastIso) : NaN;
  return Number.isFinite(t) && now - t > WAKE_GAP_MS;
}
