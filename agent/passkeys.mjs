// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 원격 「지우기」는 지문·얼굴(패스키)까지: 이 PC가 계정의 패스키 공개 열쇠를 「처음 본 대로」 고정하고,
// 지우기 조치에 붙어 온 패스키 확인을 PC가 직접 맞춰 봄 — 서버가 통째로 털려 바뀐 앱 코드가 폰 열쇠로 몰래 서명해도, 지문·얼굴 없이는 PC가 거절.
// · 고정은 처음 본 번호만(이미 고정된 번호의 열쇠가 다르게 오면 무시하고 알림) · 고정 목록이 비어 있으면(옛 방식·계정 없는 PC) 예전처럼 폰 서명만
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const OK_ID = /^[\w-]{8,400}$/, OK_XY = /^[\w-]{40,48}$/;
const sha = (b) => crypto.createHash("sha256").update(b).digest();
// PC 다시 시작도 — 서버 worker.mjs pkChallenge · 앱 pkWrap과 같은 글
export const PK_ACTIONS = ["uninstall", "restart_pc"];
export const passkeyChallengeText = (dev, ref, ts, action = "uninstall") => `homebase-v1|${dev}|passkey|${action}|${ref}|${ts}`;

export function createPasskeys(dataDir, log = () => {}) {
  const file = path.join(dataDir, "passkeys.json");
  let st = { pinned: {} };
  try { const j = JSON.parse(fs.readFileSync(file, "utf8")); if (j && typeof j.pinned === "object") st = j; } catch {}
  const save = () => { const t = file + ".tmp"; fs.writeFileSync(t, JSON.stringify(st, null, 1)); fs.renameSync(t, file); };
  return {
    count: () => Object.keys(st.pinned).length,
    // 서버가 알려 준 계정 패스키 → 처음 본 번호만 고정. 돌려줌: { added, mismatched }
    pin(list) {
      const added = [], mismatched = [];
      for (const k of Array.isArray(list) ? list.slice(0, 20) : []) {
        if (!k || !OK_ID.test(String(k.id || "")) || !OK_XY.test(String(k.x || "")) || !OK_XY.test(String(k.y || ""))) continue;
        const cur = st.pinned[k.id];
        if (!cur) { st.pinned[k.id] = { x: k.x, y: k.y, at: new Date().toISOString() }; added.push(k.id); }
        else if (cur.x !== k.x || cur.y !== k.y) mismatched.push(k.id);
      }
      if (added.length) save();
      return { added, mismatched };
    },
    // pk = { id, ad, cd, sig }(base64url) · text = passkeyChallengeText(...) · hosts = 받아 줄 주소 이름들
    verify(pk, text, hosts) {
      try {
        if (!pk || typeof pk !== "object") return { ok: false, why: "지문·얼굴 확인이 없음" };
        const cred = st.pinned[String(pk.id || "")];
        if (!cred) return { ok: false, why: "이 PC가 모르는 패스키", unknown: true };
        const cd = Buffer.from(String(pk.cd || ""), "base64url"), ad = Buffer.from(String(pk.ad || ""), "base64url"), sig = Buffer.from(String(pk.sig || ""), "base64url");
        const c = JSON.parse(cd.toString("utf8"));
        if (c.type !== "webauthn.get") return { ok: false, why: "확인 종류가 다름" };
        if (c.challenge !== sha(Buffer.from(text, "utf8")).toString("base64url")) return { ok: false, why: "다른 조치에 한 확인" };
        const host = new URL(String(c.origin || "")).hostname;
        if (!hosts.includes(host)) return { ok: false, why: "다른 주소에서 한 확인" };
        if (ad.length < 37 || !ad.subarray(0, 32).equals(sha(Buffer.from(host, "utf8")))) return { ok: false, why: "주소 해시가 다름" };
        if (!(ad[32] & 0x01) || !(ad[32] & 0x04)) return { ok: false, why: "지문·얼굴 확인 없음" };
        const key = crypto.createPublicKey({ key: { kty: "EC", crv: "P-256", x: cred.x, y: cred.y }, format: "jwk" });
        if (!crypto.verify("sha256", Buffer.concat([ad, sha(cd)]), key, sig)) return { ok: false, why: "패스키 서명이 맞지 않음" };
        return { ok: true };
      } catch (e) { log("passkey verify", String(e).slice(0, 80)); return { ok: false, why: "확인을 읽지 못함" }; }
    },
  };
}
