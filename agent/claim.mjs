// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 설치 토큰으로 이 PC를 NeverDownPC 계정에 묶습니다(설치 스크립트가 부름).
// 사용: node claim.mjs <중계 서버 주소> [PC 이름]   — 토큰은 명령줄 대신 환경 변수 HOMEBASE_INSTALL_TOKEN으로(명령 기록에 안 남게)
// · 이미 다른 중계에 등록된 PC면 멈춤(--force일 때만 바꿈) — 잘못 눌러 남의 계정으로 넘어가는 일을 막음
// · 토큰을 이 PC의 「낸 코드」 목록에 기억 → 그 폰의 원격 조치 열쇠를 PC가 직접 확인해 믿음
import fs from "node:fs";
import { dpUnprotect } from "./dpapi.mjs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { createPhoneKeys } from "./phonekeys.mjs";

const args = process.argv.slice(2).filter((a) => a !== "--force");
const force = process.argv.includes("--force");
const [url0, name0] = args;
const token = process.env.HOMEBASE_INSTALL_TOKEN || "";
const say = (s) => console.log(s);
if (!url0 || !/^https?:\/\//.test(url0) || token.length < 20) { say("usage: HOMEBASE_INSTALL_TOKEN=<token> node claim.mjs <relay url> [pc name]"); process.exit(2); }
const url = url0.replace(/\/$/, "");
const DATA = process.env.HOMEBASE_DATA || path.join(os.homedir(), ".homebase");
fs.mkdirSync(DATA, { recursive: true });
const cfgPath = path.join(DATA, "config.json");
let cfg = {};
try { cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8").replace(/^﻿/, "")); } catch { if (fs.existsSync(cfgPath)) { console.log("CONFIG_UNREADABLE: config.json exists but could not be read - nothing changed."); process.exit(4); } }
if ((cfg.relay?.deviceToken || (cfg.relay?.deviceTokenDp && dpUnprotect(cfg.relay.deviceTokenDp))) && !force) { // 감싼 열쇠를 못 풀면(윈도 프로필 초기화 등) 옛 연결은 죽은 것 — 새로 연결되게
  say(`ALREADY_LINKED: this PC is already linked to ${cfg.relay.url || "a relay"} (device ${cfg.relay.deviceId || "?"}). Nothing changed. Re-run with --force only if you really want to move it.`);
  process.exit(3);
}
const name = String(name0 || cfg.deviceName || os.hostname()).slice(0, 60);
let r;
try {
  r = await fetch(url + "/v1/devices/claim", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proof: crypto.createHash("sha256").update("claim|" + token).digest("hex"), name }) /* 보안 점검: 토큰 원문은 안 보냄 */, signal: AbortSignal.timeout(20_000) });
} catch (e) { say("NETWORK_ERROR: " + String(e.message || e).slice(0, 120)); process.exit(1); }
const j = await r.json().catch(() => ({}));
if (!r.ok || !j.deviceToken) { say(`CLAIM_FAILED: ${j.error || r.status}${j.error === "bad_token" ? " (the install link expired or was already used - make a new one in the Homebase phone app)" : ""}`); process.exit(1); }
cfg.relay = { url, deviceToken: j.deviceToken, deviceId: j.id, claimedAt: new Date().toISOString() };
cfg.deviceName = cfg.deviceName || name;
fs.writeFileSync(cfgPath + ".tmp", JSON.stringify(cfg, null, 2));
fs.renameSync(cfgPath + ".tmp", cfgPath);
createPhoneKeys(DATA).rememberCode(token);
say(`LINKED: ${j.name} (${j.id})`);
