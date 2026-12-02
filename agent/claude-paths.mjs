// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 데스크톱 앱이 기록을 두는 곳 — 스토어판(이 PC에서 확인함)과 일반 설치판(확인 전, 흔한 위치)을 차례로 찾음.
import fs from "node:fs";
import path from "node:path";

const CANDIDATES = [
  path.join(process.env.LOCALAPPDATA || "", "Claude-Data", "claude_pzs8sxrjxfjjc"), // Microsoft Store 판
  path.join(process.env.APPDATA || "", "Claude"), // claude.ai에서 받은 설치판(확인 전)
];
let cached = null;
export function claudeDataRoot() {
  if (cached && fs.existsSync(cached)) return cached;
  cached = CANDIDATES.find((d) => d && fs.existsSync(path.join(d, "claude_desktop_config.json"))) || CANDIDATES.find((d) => d && fs.existsSync(d)) || CANDIDATES[0];
  return cached;
}
export const claudePath = (...p) => path.join(claudeDataRoot(), ...p);
