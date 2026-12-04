// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 자료 열쇠 — 「서버도 못 읽게」
// · 이 PC의 자료 열쇠(AES-256-GCM, 판 번호 e)와 이름 표식용 비밀(nameKey)은 %USERPROFILE%\.homebase\datakey.json에 DPAPI로 감싸서만 둠
// · 자격 있는 폰마다(phonekeys.mjs dataOk) 그 폰의 자료 공개 열쇠(ECDH P-256)로 자료 열쇠를 감싸서 서버에 맡김 — 서버는 못 풂
//   ECDH(PC 임시 열쇠, 폰 공개 열쇠) → HKDF-SHA256(salt=기기 번호, info="ndpc-dk|<e>") → AES-GCM(AAD "dk|<기기>|<폰>|<e>")
// · 감싸는 것 = 자료 열쇠 32바이트 + 표식 비밀 32바이트(폰도 같은 표식을 만들어야 「내 프로그램」 이름·PC 이름 바꾸기·예약 작업 고르기가 맞음 — 2단계)
// · 폰을 지우면 새 판(rotate) — 자료 열쇠와 표식 비밀을 둘 다 새로(지운 폰이 서버와 짜고 새 이름을 맞혀 보지 못하게) · 남은 폰에만 다시 감쌈
//   같은 판 안에서는 같은 이름 = 같은 표식이라 서버의 세기(예약 작업 실행 세기 등)가 이어짐 — 폰을 지운 때만 새로 시작
// · 이름 표식: "nd." + HMAC-SHA256(nameKey, 이름) hex 16자 · 이름 상자: AES-GCM(자료 열쇠, 이름, AAD "name|<기기>|<표식>")
// 값은 화면·로그·서버로 절대 안 나감(감싼 것·상자만). Node 내장만.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { dpProtect, dpUnprotect } from "./dpapi.mjs";

const WRAP_V = "2"; // 감싼 것의 모양 — 1단계(자료 열쇠만)로 감싼 폰은 다시 감싸 줌
const b64u = (b) => Buffer.from(b).toString("base64url");
const unb64u = (s) => Buffer.from(String(s), "base64url");
export const TAG_RE = /nd\.[0-9a-f]{16}/g;
export const isTag = (s) => typeof s === "string" && /^nd\.[0-9a-f]{16}$/.test(s);

// AES-GCM(WebCrypto와 같은 모양: 암호문 뒤에 16바이트 확인값)
function gcmSeal(key, plain, aad) {
  const n = crypto.randomBytes(12), c = crypto.createCipheriv("aes-256-gcm", key, n);
  if (aad) c.setAAD(Buffer.from(aad, "utf8"));
  const out = Buffer.concat([c.update(plain), c.final(), c.getAuthTag()]);
  return { n: b64u(n), c: b64u(out) };
}
export function gcmOpen(key, box, aad) {
  const buf = unb64u(box.c), d = crypto.createDecipheriv("aes-256-gcm", key, unb64u(box.n));
  if (aad) d.setAAD(Buffer.from(aad, "utf8"));
  d.setAuthTag(buf.subarray(buf.length - 16));
  return Buffer.concat([d.update(buf.subarray(0, buf.length - 16)), d.final()]);
}
// 감싸기에 쓰는 열쇠 — 폰(app.js dkUnwrap)도 똑같이 만듦
export function wrapKeyFor(shared, devId, e) { return Buffer.from(crypto.hkdfSync("sha256", shared, Buffer.from(String(devId), "utf8"), Buffer.from("ndpc-dk|" + e, "utf8"), 32)); }
export const wrapAad = (devId, vid, e) => `dk|${devId}|${vid}|${e}`;
export const nameAad = (devId, tag) => `name|${devId}|${tag}`;
export const dpubFp = (dpub) => crypto.createHash("sha256").update(unb64u(dpub)).digest("hex");

export function createDataKey(dir, log = () => {}, opts = {}) {
  const F = path.join(dir, "datakey.json"), M = path.join(dir, "datakey-meta.json");
  const protect = opts.protect || dpProtect, unprotect = opts.unprotect || dpUnprotect;
  const write = (p, v) => { const t = p + ".tmp", s = JSON.stringify(v); fs.writeFileSync(t, s); try { fs.renameSync(t, p); } catch { fs.writeFileSync(p, s); try { fs.unlinkSync(t); } catch {} } };
  let sec = null; // { e, k: Buffer, nk: Buffer }
  let meta = { wrapped: {}, sent: { e: 0, tags: [] } }; // 비밀 아님: 누구에게 몇 판을 감쌌는지 · 서버에 어느 판 상자를 올렸는지
  try { const m = JSON.parse(fs.readFileSync(M, "utf8")); meta = { wrapped: m.wrapped && typeof m.wrapped === "object" ? m.wrapped : {}, sent: m.sent && Array.isArray(m.sent.tags) ? m.sent : { e: 0, tags: [] } }; } catch {}
  const saveMeta = () => { try { write(M, meta); } catch (e) { log("datakey meta save failed", String(e.message || e).slice(0, 80)); } };
  function save() {
    const plain = JSON.stringify({ e: sec.e, k: b64u(sec.k), nk: b64u(sec.nk) });
    const w = protect(plain);
    // 감싸기에 실패하면(윈도가 아니거나 PowerShell이 막힘) 연결 열쇠와 같은 방식으로 그대로 둠 — 이 PC 사용자 폴더 안에만
    write(F, w && unprotect(w) === plain ? { v: 1, dp: w } : { v: 1, plain });
    if (!w) log("datakey: DPAPI not available - stored without wrapping");
  }
  function load() {
    if (sec) return sec;
    let j = null;
    try { j = JSON.parse(fs.readFileSync(F, "utf8")); } catch {}
    if (j) {
      let s = null;
      try { s = JSON.parse(j.dp ? unprotect(j.dp) || "null" : j.plain || "null"); } catch {}
      if (s && Number.isInteger(s.e) && s.e > 0 && s.k && s.nk) {
        sec = { e: s.e, k: unb64u(s.k), nk: unb64u(s.nk) };
        if (sec.k.length === 32 && sec.nk.length === 32) { if (j.plain) { try { save(); } catch {} } return sec; }
      }
      if (j.dp) { sec = null; log("datakey: could not unwrap (other Windows user?) - keeping file, not usable"); return null; } // 다른 사용자로 돌면 만들지 않음(덮어쓰면 열쇠를 잃음)
    }
    sec = { e: 1, k: crypto.randomBytes(32), nk: crypto.randomBytes(32) };
    meta = { wrapped: {}, sent: { e: 0, tags: [] } };
    try { save(); saveMeta(); log("datakey created"); } catch (e) { sec = null; log("datakey save failed", String(e.message || e).slice(0, 80)); }
    return sec;
  }
  return {
    ready: () => !!load(),
    epoch: () => (load() ? sec.e : 0),
    // 새 판 — 폰을 지웠을 때. 감싼 기록·올린 상자 기록은 처음부터(새 판으로 다시)
    rotate() {
      if (!load()) return 0;
      const prev = sec;
      sec = { e: prev.e + 1, k: crypto.randomBytes(32), nk: crypto.randomBytes(32) };
      try { save(); } catch (e) { sec = prev; log("datakey rotate failed", String(e.message || e).slice(0, 80)); return prev.e; }
      meta = { wrapped: {}, sent: { e: 0, tags: [] } }; saveMeta();
      log("datakey rotated to", sec.e);
      return sec.e;
    },
    // 이 폰에 지금 판을 감싸 줘야 하나(공개 열쇠가 바뀌었거나 판이 바뀜)
    needsWrap(vid, dpub) { return !!load() && meta.wrapped[vid] !== sec.e + ":" + dpubFp(dpub).slice(0, 16) + ":" + WRAP_V; },
    wrapFor(devId, vid, dpub) {
      if (!load()) return null;
      const pub = unb64u(dpub);
      if (pub.length !== 65 || pub[0] !== 4) return null;
      const ec = crypto.createECDH("prime256v1"); ec.generateKeys();
      let shared; try { shared = ec.computeSecret(pub); } catch { return null; }
      const box = gcmSeal(wrapKeyFor(shared, devId, sec.e), Buffer.concat([sec.k, sec.nk]), wrapAad(devId, vid, sec.e));
      return { id: vid, e: sec.e, fp: dpubFp(dpub).slice(0, 16), epk: b64u(ec.getPublicKey()), ...box };
    },
    markWrapped(w) { if (w && w.id) { meta.wrapped[w.id] = w.e + ":" + w.fp + ":" + WRAP_V; saveMeta(); } },
    forget(ids) { let ch = false; for (const id of ids) if (meta.wrapped[id]) { delete meta.wrapped[id]; ch = true; } if (ch) saveMeta(); },
    // ── 이름 잠그기(2단계) ──
    tag(s) { if (!load()) return null; return "nd." + crypto.createHmac("sha256", sec.nk).update(String(s), "utf8").digest("hex").slice(0, 16); },
    // 폰이 보낸 표식(예약 작업 고르기 등)을 이 PC의 이름으로 — 후보 중 표식이 같은 것
    plainOf(tag, candidates) { if (!isTag(tag) || !load()) return null; for (const c of candidates || []) if (typeof c === "string" && c && this.tag(c) === tag) return c; return null; },
    box(devId, tag, s) { if (!load()) return null; return { e: sec.e, ...gcmSeal(sec.k, Buffer.from(String(s), "utf8"), nameAad(devId, tag)) }; },
    // 앱 안 대화: 폰이 잠근 말을 풀고(판이 같을 때만) 답을 같은 열쇠로 잠금 — AAD로 대화 번호·방향을 묶음
    sealText(aad, s) { if (!load()) return null; return { e: sec.e, ...gcmSeal(sec.k, Buffer.from(String(s), "utf8"), aad) }; },
    openText(box, aad) { if (!load() || !box || box.e !== sec.e) return null; try { return gcmOpen(sec.k, box, aad).toString("utf8"); } catch { return null; } },
    sentHas(tag) { return !!load() && meta.sent.e === sec.e && meta.sent.tags.includes(tag); },
    markSent(tags) { if (!load() || !tags.length) return; if (meta.sent.e !== sec.e) meta.sent = { e: sec.e, tags: [] }; for (const t of tags) if (!meta.sent.tags.includes(t)) meta.sent.tags.push(t); if (meta.sent.tags.length > 600) meta.sent.tags = meta.sent.tags.slice(-500); saveMeta(); },
    resetSent() { meta.sent = { e: 0, tags: [] }; saveMeta(); },
    _keyForTest: () => (load() ? sec.k : null),
    _nkForTest: () => (load() ? sec.nk : null),
  };
}
