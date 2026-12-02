// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// PC 점검표 — 항목마다 { key, group, status: ok|warn|bad|ask|opt(안 켠 선택 기능), value }만 만듦(설명·고치는 법 글은 폰 앱이 key로 가짐).
// 읽기만. 와이파이 장치 절전은 관리자 권한으로만 읽혀서, 사람이 PC에서 허락한 확인 결과(checks-admin.json)를 씀.
import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";
import { claudePath } from "./claude-paths.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url)); // 2026-11-28: URL pathname은 한글·빈칸 사용자 이름을 %인코딩해 checks.ps1을 못 찾았음(새 사용자 PC 「점검 스크립트가 실행되지 않음」)
const fmtMin = (s) => (s == null ? "모름" : s === 0 ? "안 함" : s >= 3600 ? `${Math.round(s / 360) / 10}시간 뒤` : `${Math.round(s / 60)}분 뒤`);

function runPs() {
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "checks.ps1")], { windowsHide: true, timeout: 60_000 }, (err, out, errOut) => {
      try { resolve(JSON.parse(String(out).trim())); } catch { resolve({ __fail: psFailWhy(err, out, errOut) }); }
    });
  });
}
// 점검 스크립트가 왜 실패했나 — 종류 한 마디만(글·경로는 안 남김): 시간 초과 · PowerShell 없음 · 실행이 막힘 · 종료 코드 · 결과를 못 읽음
export function psFailWhy(err, out, errOut) {
  const e = String(errOut || "") + " " + String((err && err.message) || "");
  if (err && (err.killed || err.signal)) return "시간 초과";
  if (err && err.code === "ENOENT") return "PowerShell을 못 찾음";
  if (/digitally signed|cannot be loaded|is not recognized|ExecutionPolicy|스크립트를 실행할 수 없|로드할 수 없|디지털 서명|Application Control|차단/i.test(e)) return "실행이 막힘";
  if (err && typeof err.code === "number") return "종료 코드 " + err.code;
  return String(out || "").trim() ? "결과를 못 읽음" : "결과 없음";
}
function readJson(p) { try { return JSON.parse(fs.readFileSync(p, "utf8").replace(/^﻿/, "")); } catch { return null; } }
function rcServeState() {
  // Claude 앱의 「폰에서 이 PC 쓰기」(rc-serve) 상태 — 앱 기록의 마지막 「state A → B」 줄
  const f = path.join(process.env.LOCALAPPDATA || "", "Claude", "logs", "remote-control.log");
  try {
    const st = fs.statSync(f), fd = fs.openSync(f, "r"), n = Math.min(st.size, 300_000), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, st.size - n); fs.closeSync(fd);
    const m = [...b.toString("utf8").matchAll(/state \w+ → (\w+) trigger=/g)].pop();
    return m ? m[1] : null;
  } catch { return null; }
}

// Codex만 쓰는 PC(2026-11-26): Claude 항목은 「해당 없음」(지우지 않고 앱이 접어 보여 줌) · Codex 폰 연결은 꼭 할 것
export function codexOnlyItems(items, cx) {
  if (!cx || !cx.only) return items;
  const CL = ["claude_startup", "rc_new_sessions", "rc_awake", "rc_serve", "rc_server", "hooks"]; // rc_server: Claude 원격 서버도 해당 없음(2026-11-28)
  for (const it of items) if (CL.includes(it.key)) { it.status = "opt"; it.value = "Claude를 안 써서 해당 없음"; }
  const cr = items.find((it) => it.key === "codex_remote");
  if (cr && !cx.remote) { cr.status = "ask"; cr.value = "권장 — 폰에서 ChatGPT를 쓰려면 필요해요"; } // 빨강 → 주황(폰에서 ChatGPT를 안 쓰는 사람에게도 빨강이던 것)
  return items;
}
// ctx: { dataDir, heal, rcServer(status 함수 결과 또는 null), rcEnabled, lastHookAt, lastRelayOkAt, keepAwake }
export async function runChecks(ctx) {
  const ps = await runPs();
  const items = [];
  const add = (group, key, status, value) => items.push({ group, key, status, value });
  if (!ps || ps.__fail) add("power", "ps_failed", "ask", "점검 스크립트가 실행되지 않음" + (ps && ps.__fail ? "(" + ps.__fail + ")" : ""));
  else {
    add("power", "sleep_ac", ps.sleepAc === 0 ? "ok" : "bad", fmtMin(ps.sleepAc));
    add("power", "screen_ac", ps.screenAc === 0 ? "ok" : "bad", fmtMin(ps.screenAc));
    add("power", "hibernate_ac", ps.hibernateAc === 0 ? "ok" : "bad", fmtMin(ps.hibernateAc));
    const adm = readJson(path.join(ctx.dataDir, "checks-admin.json"));
    const fresh = adm && Date.now() - Date.parse(adm.at) < 30 * 86400e3 && !adm.error && adm.adapters?.length;
    const allOff = fresh && adm.adapters.every((a) => a.after === "Disabled" || a.after === "Unsupported");
    add("power", "wifi_power", !fresh ? "ask" : allOff ? "ok" : "bad", !fresh ? (adm?.error ? "확인 실패" : "관리자 권한이 있어야 읽혀요") : allOff ? "장치를 끄지 않음" : "윈도가 장치를 끌 수 있음");
    const wiredUp = (ps.adapters || []).some((a) => a.wired && a.up);
    const wifiUp = (ps.adapters || []).some((a) => a.wifi && a.up);
    add("power", "wired", wiredUp ? "ok" : "warn", wiredUp ? "연결됨" : wifiUp ? "연결 안 됨(와이파이만)" : "연결 안 됨");
    add("recover", "auto_logon", ps.autoLogon === "1" ? "ok" : "bad", ps.autoLogon === "1" ? "켜짐" : "꺼짐");
    const su = ps.claudeStartupState; // 2·4 켜짐
    add("recover", "claude_startup", su === 2 || su === 4 ? "ok" : "warn", su === 2 || su === 4 ? "켜짐" : ctx.heal ? "꺼짐(NeverDownPC가 로그인 1분 뒤 대신 켬)" : "꺼짐");
    const noReboot = ps.noAutoReboot === 1;
    add("recover", "update_hours", noReboot ? "ok" : "warn", noReboot ? "로그인 중엔 저절로 다시 시작 안 함" : ps.activeHoursStart != null ? `사용 시간 ${String(ps.activeHoursStart).padStart(2, "0")}~${String(ps.activeHoursEnd).padStart(2, "0")}시 — 그 밖엔 저절로 다시 시작할 수 있음` : "모름");
    // 스토어판(2026-11-27): 예약 작업 대신 윈도 「시작 앱」(StartupTask 상태 — 2 켜짐 · 4 정책으로 켜짐 · 1 회원이 끔 · 0/없음 앱을 아직 한 번도 안 엶)
    if (ctx.storeStartup !== undefined) { const s = ctx.storeStartup; add("homebase", "agent_task", s === 2 || s === 4 ? "ok" : "bad", s === 2 || s === 4 ? "로그인할 때" : s === 1 || s === 3 ? "꺼짐 — 작업 관리자 › 시작 앱에서 켜기" : "아직 안 켜짐 — 시작 메뉴에서 NeverDownPC를 한 번 열기"); }
    else add("homebase", "agent_task", ps.agentTask ? "ok" : "bad", ps.agentTask ? "로그인할 때" : "등록 안 됨");
  }
  // 모니터 없이 운영: 모니터를 꺼도(전원을 뽑아도) 되는지는 「AI 작업 중 잠들기 막기」가 켜져 있는지에 달림(모니터가 꺼졌는지는 윈도가 정확히 알려 주지 않음)
  add("power", "headless", ctx.keepAwake === false ? "warn" : "ok", ctx.keepAwake === false ? "작업 중 잠들기 막기가 꺼져 있음 — 모니터를 끄면 잠들 수 있음" : "모니터를 끄거나 전원을 뽑아도 돼요");
  // SSD 온도·수명: 수집기가 1분마다 NVMe 건강 기록을 읽어 에이전트가 ssd-health.json에 씀(관리자 권한 없음). NVMe가 아니면 못 읽음
  const ssd = readJson(path.join(ctx.dataDir, "ssd-health.json"));
  if (!ssd || ssd.src !== "nvme" || !Array.isArray(ssd.disks) || !ssd.disks.length) add("power", "ssd_health", "opt", "이 SSD는 못 읽어요(NVMe SSD만 읽어요)");
  else {
    const ds = ssd.disks;
    const wear = Math.max(...ds.map((d) => d.wearPct ?? 0)), hot = ds.reduce((p, d) => (!p || (d.tempC ?? -1) > (p.tempC ?? -1) ? d : p), null);
    const temp = hot?.tempC, warnC = hot?.warnC || 75, over = ds.reduce((a, d) => a + (d.warnMin || 0), 0);
    const stale = Date.now() - Date.parse(ssd.at || 0) > 30 * 60e3;
    const st = stale ? "ask" : wear >= 95 ? "bad" : wear >= 80 || (temp != null && temp >= warnC - 5) ? "warn" : "ok";
    add("power", "ssd_health", st, stale ? "기록이 멈춤(30분↑) — 다시 점검" : `${temp != null ? temp + "℃" : "온도 모름"} · 수명 ${Math.max(0, 100 - wear)}% 남음 · 경고 온도 넘은 시간 ${over}분`);
  }
  add("recover", "bios", "ask", "앱이 못 읽어요"); // 중계 서버가 「확인했어요」 기록으로 덮음
  const cfg = readJson(claudePath("claude_desktop_config.json"));
  const nsc = cfg ? (cfg.preferences?.ccRemoteControlDefaultEnabled ?? cfg.ccRemoteControlDefaultEnabled) : undefined;
  add("phone", "rc_new_sessions", nsc === true ? "ok" : nsc === false ? "bad" : "ask", nsc === true ? "켜짐" : nsc === false ? "꺼짐" : "못 읽음");
  const awake = cfg ? cfg.preferences?.remoteControlStayReachable : undefined;
  add("phone", "rc_awake", awake === true ? "ok" : awake === false ? "warn" : "ask", awake === true ? "켜짐" : awake === false ? "꺼짐" : "못 읽음");
  const phonesN = (readJson(path.join(ctx.dataDir, "phones.json")) || []).length;
  add("phone", "phone_keys", phonesN > 0 ? "ok" : "bad", phonesN > 0 ? `${phonesN}대` : "없음 — 폰의 원격 조치가 실행되지 않아요");
  const serve = rcServeState();
  add("phone", "rc_serve", serve === "on" || serve === "serving" ? "ok" : serve ? "bad" : "ask", serve === "on" || serve === "serving" ? "켜짐" : serve ? "꺼짐" : "못 읽음");
  // Codex — Codex가 깔린 PC만
  const cx = ctx.codex ? { ...ctx.codex } : null;
  // Codex 「로그인 시 실행」은 윈도 시작 프로그램(ChatGPT) — 2·4 켜짐(Claude 앱과 같은 자리·같은 값, 2026-11-26 실제로 확인)
  if (cx && ps && !ps.__fail && ps.codexStartupState != null) cx.launch = ps.codexStartupState === 2 || ps.codexStartupState === 4;
  if (cx) {
    add("recover", "codex_launch", cx.launch === true || (cx.launch == null && cx.launchGuess) ? "ok" : cx.launch === false ? "warn" : "ask", cx.launch === true ? "켜짐" : cx.launch === false ? "꺼짐" : cx.launchGuess ? "켜짐(PC가 켜진 뒤 저절로 켜짐)" : "확인 필요 — ChatGPT 앱 설정에서 확인");
    add("power", "codex_awake", cx.keepAwake ? "ok" : "warn", cx.keepAwake ? "NeverDownPC가 ChatGPT 작업 중에도 잠들지 않게 붙잡아요" : "「AI 작업 중 잠들지 않게」가 꺼져 있음");
    add("phone", "codex_remote", !cx.remote ? (cx.recent ? "warn" : "opt") : cx.rcAwake === true ? "ok" : cx.rcAwake === false ? "warn" : "ask", !cx.remote ? (cx.recent ? "안 쓰는 중 · 최근 7일 안에 ChatGPT를 썼어요 — 폰에서 이어 쓰려면 켜 두세요" : "선택 · 안 쓰는 중") : cx.rcAwake === true ? "쓰는 중 · Keep this PC awake 켜짐" : cx.rcAwake === false ? "쓰는 중 · Keep this PC awake 꺼짐" : "쓰는 중 · Keep this PC awake 확인 필요");
  }
  const rs = ctx.rcServer;
  add("phone", "rc_server", !ctx.rcEnabled ? "opt" : rs && rs.length && rs.every((r) => r.running) ? "ok" : "bad",
    !ctx.rcEnabled ? "선택 기능 · 안 켰음" : rs && rs.length ? rs.map((r) => `${r.folder} ${r.running ? "켜짐" : "꺼짐"}`).join(", ") : "시작 중");
  if (!ctx.lastRelayOkAt && process.uptime() < 180) add("homebase", "relay", "ask", "에이전트가 막 켜짐 — 1분 안에 보냄"); // 다시 켜진 직후 헛 빨강 막기
  else add("homebase", "relay", ctx.lastRelayOkAt && Date.now() - Date.parse(ctx.lastRelayOkAt) < 3 * 60e3 ? "ok" : "bad", ctx.lastRelayOkAt ? `마지막 ${ctx.lastRelayOkAt}` : "아직 못 보냄");
  add("homebase", "hooks", ctx.lastHookAt && Date.now() - Date.parse(ctx.lastHookAt) < 3 * 86400e3 ? "ok" : "warn", ctx.lastHookAt ? `마지막 ${ctx.lastHookAt}` : "받은 적 없음");
  codexOnlyItems(items, ctx.codex); // 맨 끝에(훅 등 Claude 항목이 다 들어간 뒤)
  return { at: new Date().toISOString(), items };
}

// 와이파이 장치 절전 확인·고치기 — 관리자 허락 창(UAC)을 PC 화면에 띄움. 사람이 「예」를 눌러야 실행됨.
export function runWifiPowerFix(dataDir, fix, done) {
  const out = path.join(dataDir, "checks-admin.json");
  const script = path.join(HERE, "wifi-power.ps1");
  const inner = `-NoProfile -ExecutionPolicy Bypass -File "${script}" -Out "${out}"${fix === "restore" ? " -Restore" : fix ? " -Fix" : ""}`;
  const cmd = `try { $p = Start-Process powershell.exe -Verb RunAs -WindowStyle Hidden -Wait -PassThru -ArgumentList '${inner.replace(/'/g, "''")}'; exit $p.ExitCode } catch { Write-Output 'DENIED'; exit 5 }`;
  const before = fs.existsSync(out) ? fs.statSync(out).mtimeMs : 0;
  execFile("powershell.exe", ["-NoProfile", "-Command", cmd], { windowsHide: true, timeout: 4 * 60_000 }, (err, stdout) => {
    if (/DENIED/.test(String(stdout))) return done("failed", "PC에서 관리자 허락을 하지 않음");
    if (err && err.killed) return done("failed", "PC의 관리자 허락 창에 4분 동안 응답이 없음");
    const r = readJson(out);
    if (!r || !fs.existsSync(out) || fs.statSync(out).mtimeMs === before) return done("failed", "결과를 받지 못함");
    if (r.error) return done("failed", "확인 중 오류: " + String(r.error).slice(0, 80));
    done("done", r.restored ? "와이파이 장치 절전을 윈도 기본값(켜짐)으로 되돌렸어요" : fix === "restore" ? "이미 기본값이에요" : r.fixed ? "와이파이 장치 절전을 껐어요" : (r.adapters || []).every((a) => a.after === "Disabled") ? "이미 꺼져 있어요" : "확인했어요");
  });
}
