// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// PC 안 중계 연결 열쇠(deviceToken)를 윈도 DPAPI로 감쌈(보안 점검).
// · 이 윈도 사용자만 풀 수 있어서, config.json 파일만 복사해 가거나 다른 윈도 사용자 계정에서는 못 씀
// · 같은 사용자로 도는 프로그램은 똑같이 풀 수 있음 — 운영체제 권한 구조상 한계(원격 조치는 어차피 폰 서명이 따로 필요)
// · 값은 명령줄이 아니라 표준 입력으로 넘김(프로세스 목록에 안 보이게) · Node 내장 + 윈도 기본 PowerShell 5.1만
// · 감싸기에 실패하면 예전처럼 그대로 둠(연결을 잃지 않게) — watchdog.ps1도 같은 방식(같은 엔트로피)으로 풂
import { execFileSync } from "node:child_process";

export const DP_ENTROPY = "NeverDownPC|relay|v1";
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
const script = (op) => `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $i=[Console]::In.ReadToEnd().Trim(); $b=[Convert]::FromBase64String($i); $e=[Text.Encoding]::UTF8.GetBytes('${DP_ENTROPY}'); $o=[Security.Cryptography.ProtectedData]::${op}($b,$e,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($o))`;
function run(op, b64) {
  if (process.platform !== "win32") return null;
  try {
    const out = execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script(op)], { input: b64, encoding: "utf8", windowsHide: true, timeout: 30_000, stdio: ["pipe", "pipe", "ignore"] });
    const r = String(out || "").trim();
    return B64.test(r) ? r : null;
  } catch { return null; }
}
export function dpProtect(text) { return text ? run("Protect", Buffer.from(String(text), "utf8").toString("base64")) : null; }
export function dpUnprotect(b64) {
  if (typeof b64 !== "string" || !B64.test(b64)) return null;
  const r = run("Unprotect", b64);
  if (!r) return null;
  try { return Buffer.from(r, "base64").toString("utf8") || null; } catch { return null; }
}
// 파일에 쓸 relay 칸: 감쌀 수 있으면 deviceTokenDp만(원문 빼고), 못 하면 예전처럼 원문(연결을 잃지 않게).
// cache = { tok, w } — 같은 토큰은 다시 감싸지 않음(감싼 뒤 풀어서 맞는지까지 확인한 것만 씀)
export function sealRelay(relay, cache) {
  if (!relay || typeof relay !== "object") return relay;
  const r = { ...relay };
  if (!r.deviceToken) { if (r.deviceTokenDp) delete r.deviceToken; return r; }
  if (cache.tok !== r.deviceToken) {
    const w = dpProtect(r.deviceToken);
    cache.tok = r.deviceToken;
    cache.w = w && dpUnprotect(w) === r.deviceToken ? w : null;
  }
  if (cache.w) { r.deviceTokenDp = cache.w; delete r.deviceToken; } else delete r.deviceTokenDp;
  return r;
}
