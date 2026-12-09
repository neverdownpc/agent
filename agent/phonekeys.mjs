// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 폰 열쇠 — 원격 조치는 「이 PC가 믿는 폰」이 서명한 것만 실행합니다.
// 믿는 폰 목록(phones.json)은 이 PC에만 있고, 중계 서버는 바꿀 수 없습니다.
//  · 새 폰 열쇠는 「이 PC가 최근 10분 안에 낸 연결 코드」로 만든 확인값(HMAC)이 맞을 때만 받음
//  · 또는 「이 PC가 이미 믿는 폰」이 새 열쇠에 서명(endorse)했을 때 — 아이폰 사파리의 열쇠를 홈 화면 앱으로 옮길 때(둘의 저장 공간이 따로라서)
//  · 명령 서명 = ECDSA P-256(폰 안에서 만든, 밖으로 못 꺼내는 열쇠) · 15분 안 · 같은 서명 두 번 안 받음
// 한계: 중계 서버가 털린 상태에서 「회원이 코드를 막 받은 그 10분」에는 가짜 열쇠를 끼워 넣을 수 있음 → 새 폰 등록은 모든 폰에 알림으로 알림.
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const subtle = globalThis.crypto.subtle;
const b64u = (buf) => Buffer.from(buf).toString("base64url");
const unb64u = (s) => new Uint8Array(Buffer.from(String(s), "base64url"));
const CODE_MS = 10 * 60e3, SIG_MS = 15 * 60e3;
// 서명하는 조치 이름(앱 makeAuth의 SIGN_ACTION_RE와 같은 식): 정해 둔 이름 또는 예약 작업마다 스위치 pref_autosch_on|off_<작업 id — 「-」·「.」·nd. 표식> · 「|」는 못 들어감(S-04)
export const ACTION_RE = /^(?:[a-z0-9_]{1,40}|pref_autosch_(?:on|off)_[\w.-]{1,40}|now_sched_[\w.-]{1,40})$/;
export const SIGNED_ACTIONS = ["pref_autoclrc_on", "pref_autoclrc_off", "pref_autocllg_on", "pref_autocllg_off", "pref_auto_on", "pref_auto_off", "pref_autocxapp_on", "pref_autocxapp_off", "pref_autocxrc_on", "pref_autocxrc_off", "pref_autocxck_on", "pref_autocxck_off", "pref_autorec", "restart_app", "restart_codex", "codex_ask_checks", "codex_ask_waste_ai", "codex_ask_waste_room", "codex_ask_waste_ssd", "pref_codexhelper_on", "pref_codexhelper_off", "restart_pc", "cancel_restart", "fix_wifi_power", "setup_ssd_health", "wifi_power_restore", "uninstall", "pref_keepawake_on", "pref_keepawake_off", "pref_relaunch_on", "pref_relaunch_off", "pref_remote_off", "rc_server_off", "pause_1h", "pause_night", "pause_off", "pref_wake_on", "pref_wake_off", "wake_peer", "pref_names_on", "pref_names_off", "pref_seal_on", "pref_seal_off", "pref_usage_on", "pref_usage_off", "pref_progs_on", "pref_progs_off", "pref_tidy_on", "pref_tidy_off", "pref_tidythr_512", "pref_tidythr_1024", "pref_tidythr_2048", "pref_tidygap_1", "pref_tidygap_3", "pref_tidygap_24", "pref_autocltd_on", "pref_autocltd_off", "pref_autocllm_on", "pref_autocllm_off", "pref_autoclpw_on", "pref_autoclpw_off", "pref_chat_on", "pref_chat_off"]; // 수시 정리·끝난 세션 저절로 보관(2026-11-27)
// 「원격 조치 받기」를 꺼도 받는 것: 끄기·멈춤·취소(안전한 쪽) — 켜기는 PC 앞에서만(hb remote on)
export const SAFE_WHEN_REMOTE_OFF = ["pref_chat_off", "pref_autoclrc_off", "pref_memclose_off", "pref_autocltd_off", "pref_autocllm_off", "pref_autoclpw_off", "pref_tidy_off", "pref_autocllg_off", "pref_auto_off", "pref_autocxapp_off", "pref_autocxrc_off", "pref_autocxck_off", "cancel_restart", "pref_codexhelper_off", "pref_wake_off", "pref_names_off", "pref_seal_off", "pref_keepawake_off", "pref_relaunch_off", "pref_remote_off", "rc_server_off", "pause_1h", "pause_night", "pause_off", "recheck"];

export function createPhoneKeys(dataDir, log = () => {}) {
  const P = { phones: path.join(dataDir, "phones.json"), codes: path.join(dataDir, "issued-codes.json"), used: path.join(dataDir, "used-sigs.json") };
  const read = (p, d) => { try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch { return d; } };
  const write = (p, v) => { const t = p + ".tmp"; fs.writeFileSync(t, JSON.stringify(v, null, 1)); fs.renameSync(t, p); };
  let phones = read(P.phones, []);
  let codes = read(P.codes, []);
  let used = read(P.used, {});
  const prune = () => {
    const now = Date.now();
    codes = codes.filter((c) => now - c.at < CODE_MS);
    for (const k of Object.keys(used)) if (now - used[k] > 2 * SIG_MS) delete used[k];
  };
  // 자료 열쇠 자격: 이 변경(2026-11-26) 전부터 믿던 폰(via 없음)은 자격 있음 — 그땐 서버가 끼어들 길이 없었음
  const dataOk = (id) => { const p = phones.find((x) => x.id === id); return !!p && (p.via ? p.dk === true : true); };
  return {
    dataOk,
    via: (id) => phones.find((x) => x.id === id)?.via || "old",
    // 자격 있고 자료 공개 열쇠를 보낸 폰들 — 자료 열쇠를 감싸 줄 곳
    dataPhones: () => phones.filter((p) => p.dpub && dataOk(p.id)).map((p) => ({ id: p.id, dpub: p.dpub })),
    // 폰의 자료 공개 열쇠 등록 — 그 폰의 서명 열쇠(이미 믿는 것)로 서명했을 때만. 서버는 전달만
    // 서명 글: homebase-v1|<기기>|dkey|<sha256(공개 열쇠 원래 바이트) hex>|<nonce>|<ts>
    async dataReg(deviceId, r) {
      if (!r || !/^[0-9a-f]{12}$/.test(String(r.id || "")) || !deviceId) return { ok: false, why: "bad" };
      const p = phones.find((x) => x.id === r.id);
      if (!p) return { ok: false, why: "unknown" };
      if (!/^[\w-]{86,88}$/.test(String(r.pub || "")) || !/^\d{10,16}$/.test(String(r.ts || "")) || !/^[\w-]{8,32}$/.test(String(r.nonce || "")) || !r.sig) return { ok: false, why: "bad" };
      const pub = unb64u(r.pub);
      if (pub.length !== 65 || pub[0] !== 4) return { ok: false, why: "bad" };
      if (p.dpub === r.pub && Number(p.dts) >= Number(r.ts)) return { ok: dataOk(p.id), why: dataOk(p.id) ? undefined : "code", same: true };
      if (p.dts && Number(r.ts) < Number(p.dts)) return { ok: false, why: "old" }; // 예전 등록을 다시 들이밀어도 안 바뀜
      try {
        const k = await subtle.importKey("raw", unb64u(p.pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
        const fp = crypto.createHash("sha256").update(pub).digest("hex");
        const msg = new TextEncoder().encode(`homebase-v1|${deviceId}|dkey|${fp}|${r.nonce}|${r.ts}`);
        if (!(await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64u(r.sig), msg))) return { ok: false, why: "sig" };
      } catch { return { ok: false, why: "sig" }; }
      if (!dataOk(p.id)) { log("data key not given (linked with a 6-digit code)", p.id); return { ok: false, why: "code" }; }
      p.dpub = r.pub; p.dts = Number(r.ts); write(P.phones, phones);
      log("phone data key registered", p.id);
      return { ok: true };
    },
    list: () => phones.map((p) => ({ id: p.id, name: p.name, addedAt: p.addedAt })),
    // 열쇠 지문(공개 열쇠 글자의 sha256 앞 16자) — 서버가 「같은 번호인데 열쇠가 바뀜」을 알아채게(S-08 한계 보완)
    fps: () => Object.fromEntries(phones.map((p) => [p.id, crypto.createHash("sha256").update(String(p.pub)).digest("hex").slice(0, 16)])),
    // 연결 코드를 이 PC가 냈다는 기록(10분)
    rememberCode(code) { prune(); codes.push({ code: String(code), at: Date.now() }); write(P.codes, codes); },
    // 중계가 넘겨준 등록 요청 → 확인값(또는 믿는 폰의 서명)이 맞으면 믿는 폰에 추가
    async register(reg, deviceId = "") {
      prune();
      if (!reg || !/^[0-9a-f]{12}$/.test(reg.id || "") || !reg.pub || !(reg.mac || reg.endorse)) return false;
      const pub = unb64u(reg.pub);
      if (pub.length !== 65 || pub[0] !== 4) return false;
      // via: 믿게 된 길(서버도 못 읽게 — 자료 열쇠 자격) · qr = PC 화면의 QR(또는 설치 링크) · code = 숫자 6자리(서버가 만든 숫자라 자료 열쇠는 안 줌) · endorse = 믿는 폰의 허락
      // dk: 자료 열쇠 자격 — 믿게 된 그때 정해 둠(허락한 폰을 나중에 지워도 그대로)
      const trust = (via) => {
        const by = reg.endorse ? String(reg.endorse.by).slice(0, 12) : null;
        const dk = via === "qr" || (via === "endorse" && dataOk(by));
        phones = phones.filter((p) => p.id !== reg.id);
        phones.push({ id: reg.id, name: String(reg.name || "폰").slice(0, 40), pub: reg.pub, addedAt: new Date().toISOString(), via, dk, ...(by ? { by } : {}) });
        write(P.phones, phones);
      };
      if (reg.endorse) {
        const en = reg.endorse, by = phones.find((p) => p.id === en.by);
        if (!by || !en.sig || !en.ts || !/^\d{10,16}$/.test(String(en.ts)) || !/^[\w-]{86,88}$/.test(String(reg.pub)) || Math.abs(Date.now() - Number(en.ts)) > SIG_MS || !deviceId) { log("phone key rejected (endorse)", reg.id); return false; }
        const key = `endorse|${reg.id}|${en.ts}`;
        if (used[key]) return false;
        try {
          const k = await subtle.importKey("raw", unb64u(by.pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
          const msg = new TextEncoder().encode(`homebase-v1|${deviceId}|endorse|${reg.id}|${reg.pub}|${en.ts}`);
          if (await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64u(en.sig), msg)) {
            used[key] = Date.now(); write(P.used, used);
            trust("endorse");
            log("phone key trusted (endorsed by", by.id + ")", reg.id);
            return true;
          }
        } catch {}
        log("phone key rejected (bad endorse)", reg.id);
        return false;
      }
      for (const c of codes) {
        const mac = crypto.createHmac("sha256", Buffer.from(c.code, "utf8")).update(pub).digest();
        const got = Buffer.from(unb64u(reg.mac));
        if (got.length === mac.length && crypto.timingSafeEqual(got, mac)) {
          codes = codes.filter((x) => x !== c); write(P.codes, codes); // 코드는 한 번만
          trust(/^\d{6}$/.test(c.code) ? "code" : "qr");
          log("phone key trusted", reg.id);
          return true;
        }
      }
      log("phone key rejected (no matching code)", reg.id);
      return false;
    },
    revoke(ids) {
      const before = phones.length;
      phones = phones.filter((p) => !ids.includes(p.id));
      if (phones.length !== before) { write(P.phones, phones); log("phone keys revoked", ids.join(",")); }
      return before - phones.length;
    },
    // 앱 안 대화의 말 서명 확인 — 서명 글: homebase-v1|<기기>|chat|<상자 sha256>|<대화 번호>|<시각>
    // 자료 열쇠를 받은 폰(dataOk)만 · 같은 서명은 한 번만
    async verifyChat(deviceId, q) {
      prune();
      const a = q?.auth, b = q?.box, cid = String(q?.cid || "");
      if (!a || !a.sig || !a.ts || !b) return { ok: false, why: "sig" };
      if (!/^[\w-]{8,40}$/.test(cid) || !/^\d{10,16}$/.test(String(a.ts)) || !Number.isInteger(b.e) || typeof b.n !== "string" || typeof b.c !== "string") return { ok: false, why: "sig" };
      if (Math.abs(Date.now() - Number(a.ts)) > SIG_MS) return { ok: false, why: "old" };
      const key = `chat|${cid}|${a.ts}`;
      if (used[key]) return { ok: false, why: "replay" };
      const h = crypto.createHash("sha256").update(`${b.e}.${b.n}.${b.c}`).digest("hex");
      const msg = new TextEncoder().encode(`homebase-v1|${deviceId}|chat|${h}|${cid}|${a.ts}`);
      for (const p of phones) {
        try {
          const k = await subtle.importKey("raw", unb64u(p.pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
          if (await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64u(a.sig), msg)) {
            if (!dataOk(p.id)) return { ok: false, why: "nodata" };
            used[key] = Date.now(); write(P.used, used);
            return { ok: true, phone: p.id };
          }
        } catch {}
      }
      return { ok: false, why: "sig" };
    },
    // 명령 서명 확인 — 맞으면 서명한 폰 번호, 아니면 null과 이유
    async verify(deviceId, c) {
      prune();
      const a = c.auth;
      if (!a || !a.sig || !a.ts || !a.ref || !a.kind) return { ok: false, why: "서명 없음" };
      // 조각마다 형식 검사 — 「|」가 끼어 다른 조치로 읽히는 일 막음(보안 점검)
      if (!["cmd", "approve"].includes(a.kind) || !/^[\w-]{1,64}$/.test(String(a.ref)) || !/^\d{10,16}$/.test(String(a.ts)) || !ACTION_RE.test(String(c.action || ""))) return { ok: false, why: "서명 형식이 틀림" };
      if (Math.abs(Date.now() - Number(a.ts)) > SIG_MS) return { ok: false, why: "서명이 오래됨" };
      const key = `${a.kind}|${a.ref}|${a.ts}`;
      if (used[key]) return { ok: false, why: "같은 서명이 다시 옴" };
      const msg = new TextEncoder().encode(`homebase-v1|${deviceId}|${a.kind}|${c.action}|${a.ref}|${a.ts}`);
      if (a.kind === "approve" && a.ref !== c.id) return { ok: false, why: "다른 요청의 승인" };
      for (const p of phones) {
        try {
          const k = await subtle.importKey("raw", unb64u(p.pub), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
          if (await subtle.verify({ name: "ECDSA", hash: "SHA-256" }, k, unb64u(a.sig), msg)) {
            used[key] = Date.now(); write(P.used, used);
            return { ok: true, phone: p.id, name: p.name };
          }
        } catch {}
      }
      return { ok: false, why: phones.length ? "믿는 폰의 서명이 아님" : "이 PC에 등록된 폰 열쇠가 없음" };
    },
  };
}
