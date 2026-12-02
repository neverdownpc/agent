// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 열쇠 복제 알아채기 — PC 쪽
// 중계 서버에 소식을 보낼 때마다 「이어 가는 값」을 하나씩 넘겨요: 지금 값(c) + 다음 값(n).
// 다음 값은 보내기 **전에** 이 PC 파일(chain.json)에 먼저 적어요 — 응답을 못 받아도 같은 쌍을 다시 보내면 서버가 「같은 소식」으로 알아봐요.
// 서버가 「ok」라고 해야 다음 값을 지금 값으로 올리고, 새 다음 값을 만들어 다시 적어요.
// 누가 연결 열쇠(config.json)를 통째로 복사해 다른 곳에서 쓰면, 두 쪽의 값이 곧 어긋나 서버가 그 PC를 멈추고 폰에 보안 알림을 보내요.
// 값은 무작위라 회원 정보가 아니고, 숨길 값도 아니에요(복사돼도 어긋남을 알아채는 데 쓰는 값).
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const OK = (s) => typeof s === "string" && /^[A-Za-z0-9_-]{20,64}$/.test(s);
const fresh = () => crypto.randomBytes(18).toString("base64url"); // 24글자

export function createChain(dir, log = () => {}) {
  // 정전에도 안 사라지게(2026-11-27 10:06 정전 뒤 chain.json이 비어 처음 값으로 다시 시작 → 서버가 「열쇠 복제」로 멈춤):
  // 쓰기 = 임시 파일에 쓰고 디스크까지 내린 뒤(fsync) 이름 바꾸기 · 바꾸기 전 마지막 좋은 값을 chain.bak에도(같은 방식)
  // 읽기 = chain.json → (비었거나 깨졌으면) 이름 바꾸기 전에 끊긴 chain.json.tmp → chain.bak 순서 — 판단(서버 복제 알아채기)은 그대로, 파일만 튼튼하게
  const f = path.join(dir, "chain.json"), tmpF = f + ".tmp", bakF = path.join(dir, "chain.bak");
  const parse = (file) => { try { const j = JSON.parse(fs.readFileSync(file, "utf8")); const v = { cur: OK(j && j.cur) ? j.cur : null, pend: OK(j && j.pend) ? j.pend : null }; return v.cur || v.pend ? v : null; } catch { return null; } };
  let st = { cur: null, pend: null };
  { let from = null; for (const [file, nm] of [[f, "chain.json"], [tmpF, "chain.json.tmp"], [bakF, "chain.bak"]]) { const v = parse(file); if (v) { st = v; from = nm; break; } }
    if (from && from !== "chain.json") log("chain restored from " + from + " (chain.json empty or broken)"); }
  const durable = (file, text) => { // 임시 파일 → fsync → 이름 바꾸기
    const t = file + ".tmp";
    const fd = fs.openSync(t, "w");
    try { fs.writeSync(fd, text); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    try { fs.renameSync(t, file); } catch { const fd2 = fs.openSync(file, "w"); try { fs.writeSync(fd2, text); fs.fsyncSync(fd2); } finally { fs.closeSync(fd2); } try { fs.unlinkSync(t); } catch {} } // 백신이 잠깐 잡고 있으면 바로 쓰기(fsync까지)
  };
  function save() {
    const prev = parse(f); // 바꾸기 전 마지막 좋은 값 — 본 파일이 정전으로 비면 이걸로
    if (prev) try { durable(bakF, JSON.stringify(prev)); } catch (e) { log("chain bak failed", String(e.message || e).slice(0, 80)); }
    durable(f, JSON.stringify(st));
  }
  return {
    // 소식에 실을 쌍 — 다음 값이 없으면 만들어 먼저 적음. 못 적으면 null(이번 소식엔 안 실음 — 적지 못한 값을 보내면 다음에 어긋나니까)
    forBeat() {
      if (!st.pend) {
        const prev = st.pend;
        st.pend = fresh();
        try { save(); } catch (e) { st.pend = prev; log("chain save failed", String(e.message || e).slice(0, 80)); return null; }
      }
      return { c: st.cur, n: st.pend };
    },
    // 서버가 받아들였을 때만(응답 chain === "ok") — 보낸 쌍이 지금 적힌 쌍과 같을 때만 올림
    commit(sent) {
      if (!sent || sent.n !== st.pend) return;
      const prev = { ...st };
      st = { cur: sent.n, pend: fresh() };
      try { save(); } catch (e) { st = { cur: sent.n, pend: null }; try { save(); } catch { st = prev; } log("chain save failed", String(e.message || e).slice(0, 80)); }
    },
    // 소식 밖의 요청(교체·코드·짝 맺기·조치 요청)에 붙이는 머리글 값 — 서버는 둘 중 하나만 맞으면 받아요
    header() { return (st.cur || "") + "." + (st.pend || ""); },
    state() { return { ...st }; },
  };
}
