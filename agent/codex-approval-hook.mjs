// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Codex PermissionRequest observer for NeverDownPC. It never approves or denies.
// Keep only routing metadata; do not persist command, cwd, description, or prompt text.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";

let raw = "";
for await (const chunk of process.stdin) {
  raw += chunk;
  if (raw.length > 64 * 1024) process.exit(0);
}
let e;
try { e = JSON.parse(raw); } catch { process.exit(0); }
if (e?.hook_event_name !== "PermissionRequest") process.exit(0);
const safe = (v, max = 80) => typeof v === "string" && /^[A-Za-z0-9_.-]+$/.test(v) ? v.slice(0, max) : null;
const thread = safe(e.session_id), turn = safe(e.turn_id);
// 도구 이름은 그대로 두지 않고 정해 둔 종류만(MCP 도구 이름엔 서버 이름이 들어 있음 — CLAUDE.md 「커넥터 도구는 MCP로만」, 2026-12-03)
const toolKind = (n) => /mcp|__|:/i.test(n) ? "mcp" : /^(shell|bash|exec|exec_command|local_shell|unified_exec|run_command|powershell|cmd)$/i.test(n) ? "shell" : /patch|edit|write|apply/i.test(n) ? "patch" : "other";
const tool = typeof e.tool_name === "string" ? toolKind(e.tool_name) : "other";
if (!thread || !turn) process.exit(0);
try {
  const dir = path.join(os.homedir(), ".homebase", "codex-approval-inbox");
  fs.mkdirSync(dir, { recursive: true });
  const id = crypto.randomBytes(12).toString("hex");
  const file = path.join(dir, Date.now() + "-" + id + ".json");
  fs.writeFileSync(file, JSON.stringify({ thread, turn, tool, at: new Date().toISOString() }), { flag: "wx" });
} catch {}
