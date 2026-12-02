// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Claude 원격 서버(`claude remote-control`)를 폴더마다 하나씩 띄워 두고, 꺼지면 다시 띄웁니다.
// 왜: Claude 데스크톱 앱은 다시 켜지면 기존 세션의 리모트 컨트롤을 꺼 둔 채 켜짐(알려진 버그, 2026-11-21 실측).
//     원격 서버는 앱과 따로 도는 프로그램이라, 앱이 멈추거나 다시 켜져도 폰의 Claude 앱(Code 탭)에서 이 PC에 새 세션을 열 수 있음.
// 켜기: ~/.homebase/config.json의 rcServer.enabled = true (Claude Code에 로그인하고 폴더마다 처음 한 번 터미널에서 실행한 뒤).
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { claudePath } from "./claude-paths.mjs";

// Claude Code 실행 파일은 판마다 경로가 바뀜 → 가장 높은 판을 찾음
export function findClaudeCli() {
  const base = claudePath("claude-code");
  let best = null;
  try {
    const vers = fs.readdirSync(base).filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort((a, b) => {
      const x = a.split(".").map(Number), y = b.split(".").map(Number);
      return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
    });
    for (const v of vers.reverse()) {
      for (const sub of fs.readdirSync(path.join(base, v))) {
        const exe = path.join(base, v, sub, "claude.exe");
        if (fs.existsSync(exe)) return exe;
      }
    }
  } catch {}
  return best;
}

// folders: [{ dir, name }] · onEvent(kind, detail) · log(...)
export function startRcServers({ folders, permissionMode, dataDir, onEvent, log }) {
  const state = new Map(); // dir -> { running, pid, since, restarts, lastExit, quickFails, stopped, reason }
  const kids = new Map(); let allStopped = false;
  const logDir = path.join(dataDir, "rc-server");
  fs.mkdirSync(logDir, { recursive: true });
  const launch = (f) => {
    const st = state.get(f.dir) || { restarts: 0, quickFails: 0 };
    state.set(f.dir, st);
    if (st.stopped || allStopped) return;
    const exe = findClaudeCli();
    if (!exe) { st.reason = "Claude Code 실행 파일을 못 찾음"; st.running = false; return setTimeout(() => launch(f), 10 * 60e3); }
    if (!fs.existsSync(f.dir)) { st.reason = "폴더 없음"; st.stopped = true; return; }
    const args = ["remote-control", "--name", f.name];
    if (permissionMode) args.push("--permission-mode", permissionMode);
    const out = fs.openSync(path.join(logDir, path.basename(f.dir).replace(/[^\w.-]/g, "_") + ".log"), "a");
    const startedAt = Date.now();
    let child;
    try { child = spawn(exe, args, { cwd: f.dir, stdio: ["ignore", out, out], windowsHide: true }); }
    catch (e) { st.reason = String(e.message || e).replace(/[A-Za-z]:\\[^\s"']*/g, "…").replace(/\/(?:Users|home)\/[^\s"']*/g, "…").slice(0, 120); return setTimeout(() => launch(f), 60e3); } // 경로·윈도 사용자 이름은 빼고(보안 점검)
    kids.set(f.dir, child);
    st.running = true; st.pid = child.pid; st.since = new Date().toISOString(); st.reason = null;
    onEvent("rc_server_started", { folder: path.basename(f.dir) });
    child.on("exit", (code) => {
      try { fs.closeSync(out); } catch {}
      st.running = false; st.pid = null; st.lastExit = { at: new Date().toISOString(), code };
      const quick = Date.now() - startedAt < 60e3;
      st.quickFails = quick ? st.quickFails + 1 : 0;
      onEvent("rc_server_exited", { folder: path.basename(f.dir), code, quick });
      // 시작하자마자 세 번 이어 꺼지면(로그인·처음 질문·폴더 신뢰가 안 된 경우) 멈추고 안내 — 한 시간 뒤 한 번 더
      if (st.quickFails >= 3) { st.reason = "시작하자마자 꺼짐 — 로그인·처음 한 번 실행이 필요할 수 있음(로그 확인)"; st.quickFails = 0; return setTimeout(() => launch(f), 60 * 60e3); }
      if (allStopped) return;
      st.restarts++;
      setTimeout(() => launch(f), Math.min(5 * 60e3, 5e3 * 2 ** Math.min(st.quickFails, 6)));
    });
    log("rc-server start", f.name, child.pid);
  };
  for (const f of folders) launch(f);
  // 폰에서 「끄기」: 다시 띄우지 않고 지금 도는 것도 끝냄
  const stop = () => { allStopped = true; for (const c of kids.values()) { try { c.kill(); } catch {} } };
  return { stop, status: () => [...state.entries()].map(([dir, s]) => ({ folder: path.basename(dir), running: !!s.running, since: s.since || null, restarts: s.restarts || 0, lastExit: s.lastExit || null, reason: s.reason || null })) };
}
