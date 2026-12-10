// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 자동 업데이트 — 설치된 PC(설치 폴더에 manifest.json이 있을 때만)가 6시간마다 새 판을 확인합니다.
// 안전장치:
//  · 판 목록(manifest.json)은 배포 서명 열쇠로 서명돼 있어야 함 — 공개 열쇠(release-pub.json)는 설치 때 받은 이 PC의 것으로 확인
//    (서버가 털려도 서명 없는 코드는 못 넣음)
//  · 파일마다 해시 확인 · 파일 이름은 영문·숫자·-_. 만 · 옛 판으로 되돌리기 거절
//  · .mjs는 문법 검사 통과해야 바꿈 · 받은 것을 임시 폴더에 다 모은 뒤 한꺼번에 교체
// 교체되면 에이전트의 「코드 바뀜 → 다시 켜기」가 새 판으로 다시 켭니다.
//  · 단계 배포(2026-11): 판 목록의 stage.until 전에는 stage.devs(먼저 받는 PC 번호의 해시)에 든 PC만 받음 — 나머지는 그 뒤에
//  · 예비 서명 열쇠(2026-11): 판 목록의 backupPub를 처음 본 것만 고정(release-backup-pub.json) — 주 열쇠로는 못 바꿈.
//    주 열쇠를 잃거나 새면 예비 열쇠로 서명한 판 목록(새 release-pub.json 포함)으로 주 열쇠를 바꿈
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const NAME_OK = /^[A-Za-z0-9_.-]+$/;
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const unb64u = (s) => Buffer.from(String(s), "base64url");

export async function verifyManifest(text, sigB64u, pubJwk) {
  const key = await crypto.subtle.importKey("jwk", { kty: "EC", crv: "P-256", x: pubJwk.x, y: pubJwk.y, ext: true }, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
  return crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key, unb64u(sigB64u), Buffer.from(text, "utf8"));
}

// 한 번 확인·적용. 반환: { status: "skip"|"latest"|"updated"|"error", from, to, why }
const jwkOk = (j) => !!j && typeof j === "object" && /^[\w-]{40,48}$/.test(String(j.x || "")) && /^[\w-]{40,48}$/.test(String(j.y || ""));
// 판 번호 비교(보안 점검, 2026-11-26): 글자 비교는 자리 수가 바뀌면 틀림(예: "9" > "10") — 숫자 묶음을 앞에서부터 수로 비교. 숫자가 없으면 비교 못 함(null)
export function cmpVer(a, b) {
  const p = (v) => (String(v ?? "").match(/\d+/g) || []).map(Number);
  const x = p(a), y = p(b);
  if (!x.length || !y.length) return null;
  for (let i = 0; i < Math.max(x.length, y.length); i++) { const d = (x[i] ?? -1) - (y[i] ?? -1); if (d) return d < 0 ? -1 : 1; }
  return 0;
}
// 같은 폴더 파일 불러오기(./x.mjs · ./x.json)가 모두 있는지 — 없으면 새 판이 켜지자마자 「모듈 없음」으로 꺼짐
// read(name) → 글(없으면 null) · have: 있을 파일 이름 모음 → [[없는 파일, 부르는 파일], …]
export function missingImports(read, names, have) {
  const out = [], re = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`]\.\/([^"'`]+)["'`]/g;
  for (const n of names) {
    if (!/\.mjs$/.test(n)) continue;
    const src = String(read(n) || "").replace(/^\s*\/\/.*$/gm, "");
    for (let m; (m = re.exec(src)); ) if (!have.has(m[1])) out.push([m[1], n]);
  }
  return out;
}
export const devHash = (id) => crypto.createHash("sha256").update("stage|" + String(id || "")).digest("hex").slice(0, 16);
export async function checkUpdate({ appDir, relayUrl, deviceId = null, skillDir = null, fetchImpl = fetch, nodePath = process.execPath, log = () => {}, now = Date.now() }) {
  const localManPath = path.join(appDir, "manifest.json");
  if (!fs.existsSync(localManPath)) return { status: "skip", why: "설치 폴더가 아님(개발 폴더)" };
  const pubPath = path.join(appDir, "release-pub.json");
  if (!fs.existsSync(pubPath)) return { status: "skip", why: "서명 공개 열쇠 없음" };
  if (!/^https:\/\//.test(relayUrl || "") && !/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(relayUrl || "")) return { status: "skip", why: "중계 주소가 https가 아님" };
  let local, pub;
  try { local = JSON.parse(fs.readFileSync(localManPath, "utf8").replace(/^﻿/, "")); pub = JSON.parse(fs.readFileSync(pubPath, "utf8").replace(/^﻿/, "")); } catch (e) { return { status: "error", why: "내 판 정보를 못 읽음" }; }
  const base = relayUrl.replace(/\/$/, "") + "/dl";
  const get = async (p, asText = false) => { const r = await fetchImpl(base + p, { signal: AbortSignal.timeout(30_000) }); if (!r.ok) throw new Error(p + " " + r.status); return asText ? r.text() : Buffer.from(await r.arrayBuffer()); };
  let text, sig, remote;
  try { [text, sig] = await Promise.all([get("/manifest.json", true), get("/manifest.sig", true)]); } catch (e) { return { status: "error", why: "판 목록을 못 받음: " + String(e.message || e).slice(0, 60) }; }
  const bpPath = path.join(appDir, "release-backup-pub.json");
  let bpub = null; try { bpub = JSON.parse(fs.readFileSync(bpPath, "utf8").replace(/^﻿/, "")); if (!jwkOk(bpub)) bpub = null; } catch {}
  const by = (await verifyManifest(text, sig.trim(), pub).catch(() => false)) ? "main" : bpub && (await verifyManifest(text, sig.trim(), bpub).catch(() => false)) ? "backup" : null;
  if (!by) return { status: "error", why: "서명이 맞지 않음 — 적용 안 함" };
  try { remote = JSON.parse(text); } catch { return { status: "error", why: "판 목록 형식" }; }
  // 예비 열쇠: 처음 본 것만 고정(주 열쇠로는 못 바꿈) · 예비 열쇠로 서명한 판 목록은 예비 열쇠 자신을 바꿀 수 있음
  if (jwkOk(remote.backupPub) && (!bpub || by === "backup") && JSON.stringify(bpub) !== JSON.stringify({ kty: "EC", crv: "P-256", x: remote.backupPub.x, y: remote.backupPub.y })) {
    try { fs.writeFileSync(bpPath, JSON.stringify({ kty: "EC", crv: "P-256", x: remote.backupPub.x, y: remote.backupPub.y }) + "\n"); log("backup release key pinned"); } catch {}
  }
  // 단계 배포: 기간 안이면 먼저 받는 PC만
  const st = remote.stage;
  if (st && typeof st === "object" && Date.parse(st.until) > now && !(Array.isArray(st.devs) && deviceId && st.devs.includes(devHash(deviceId)))) return { status: "skip", why: "단계 배포 — 곧 받아요", from: local.version, to: remote.version };
  if (!remote.version || typeof remote.files !== "object") return { status: "error", why: "판 목록 형식" };
  if (remote.version === local.version) return { status: "latest", from: local.version };
  const cv = local.version ? cmpVer(remote.version, local.version) : 1;
  if (cv === null) return { status: "error", why: "판 번호 형식을 몰라 비교 못 함 — 적용 안 함", from: local.version, to: remote.version };
  if (cv < 0) return { status: "skip", why: "서버 판이 더 옛것 — 되돌리지 않음", from: local.version, to: remote.version };
  // 바뀐 파일만 임시 폴더에 받기
  const stage = fs.mkdtempSync(path.join(appDir, ".update-"));
  try {
    const changed = [];
    for (const [name, hash] of Object.entries(remote.files)) {
      if (!NAME_OK.test(name) || !/^[0-9a-f]{64}$/.test(String(hash))) return { status: "error", why: "판 목록에 이상한 파일 이름" };
      const cur = path.join(appDir, name);
      if (fs.existsSync(cur) && sha(fs.readFileSync(cur)) === hash) continue;
      const buf = await get("/agent/" + name);
      if (sha(buf) !== hash) return { status: "error", why: "파일 해시가 맞지 않음: " + name };
      fs.writeFileSync(path.join(stage, name), buf);
      changed.push(name);
    }
    // 문법 검사 — 바뀐 .mjs를 원래 자리 옆(임시 폴더)에서 확인
    for (const name of changed.filter((n) => n.endsWith(".mjs"))) {
      const r = spawnSync(nodePath, ["--check", path.join(stage, name)], { encoding: "utf8", windowsHide: true });
      if (r.status !== 0) return { status: "error", why: "문법 오류: " + name };
    }
    // 빠진 파일 — 새 판의 .mjs가 부르는 같은 폴더 파일이 판 목록에 없으면 적용 안 함(옛 판이 계속 돎)
    const names = Object.keys(remote.files), miss = missingImports((n) => { try { return fs.readFileSync(changed.includes(n) ? path.join(stage, n) : path.join(appDir, n), "utf8"); } catch { return null; } }, names, new Set(names));
    if (miss.length) return { status: "error", why: "판 목록에 빠진 파일: " + miss.map(([t, by]) => t + "(" + by + ")").slice(0, 3).join(", ") + " — 적용 안 함", from: local.version, to: remote.version };
    // 한꺼번에 교체 — .mjs는 맨 나중(에이전트가 다시 켜질 때 나머지가 이미 새 판이도록)
    const order = changed.slice().sort((a, b) => (a.endsWith(".mjs") ? 1 : 0) - (b.endsWith(".mjs") ? 1 : 0));
    for (const name of order) fs.copyFileSync(path.join(stage, name), path.join(appDir, name));
    fs.writeFileSync(localManPath, text);
    if (skillDir && changed.includes("SKILL.md")) { try { fs.mkdirSync(skillDir, { recursive: true }); fs.copyFileSync(path.join(appDir, "SKILL.md"), path.join(skillDir, "SKILL.md")); } catch {} }
    log("updated " + local.version + " -> " + remote.version + " (" + changed.length + " files)");
    return { status: "updated", from: local.version, to: remote.version, files: changed.length };
  } finally {
    fs.rmSync(stage, { recursive: true, force: true });
  }
}
