// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// NeverDownPC 상태 줄
// Claude Code가 상태 줄 프로그램에 넘겨주는 JSON에서 사용량(rate_limits — 5시간·주간 %와 초기화 시각)만 꺼내 이 PC에 적어 둠.
// 대화 글자·경로·로그인 열쇠는 안 봄. 원래 쓰던 상태 줄이 있으면 같은 입력으로 그대로 돌려 그 결과를 보여 줌. 네트워크 안 씀(빨라야 함).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

const DATA = process.env.HOMEBASE_DATA || path.join(os.homedir(), ".homebase");
let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => { raw += d; if (raw.length > 2_000_000) raw = raw.slice(0, 2_000_000); });
process.stdin.on("end", () => {
  try {
    const j = JSON.parse(raw);
    const rl = j && j.rate_limits;
    const win = (x) => (x && Number.isFinite(Number(x.used_percentage)) ? { pct: Math.max(0, Math.min(100, Math.round(Number(x.used_percentage)))), reset: Number(x.resets_at) > 0 ? new Date(Number(x.resets_at) * 1000).toISOString() : null } : null);
    if (rl && typeof rl === "object") {
      const out = { at: new Date().toISOString(), five: win(rl.five_hour), week: win(rl.seven_day) };
      if (out.five || out.week) { const f = path.join(DATA, "usage.json"), tmp = f + ".tmp"; fs.writeFileSync(tmp, JSON.stringify(out)); fs.renameSync(tmp, f); }
    }
  } catch {}
  // 원래 쓰던 상태 줄(켤 때 따로 적어 둔 것)이 있으면 그대로
  try {
    const prev = JSON.parse(fs.readFileSync(path.join(DATA, "usage-prev-statusline.json"), "utf8"));
    if (prev && typeof prev.command === "string" && prev.command.trim()) {
      const r = spawnSync(prev.command, { shell: true, input: raw, encoding: "utf8", timeout: 4000, windowsHide: true });
      if (r.stdout) process.stdout.write(r.stdout);
    }
  } catch {}
});
