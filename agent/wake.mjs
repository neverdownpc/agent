// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// PC 깨우기
// ⑧-1 예약 작업 전에 스스로 깨기: 회원이 켰을 때만(기본 끔) 사용자 범위 작업 스케줄러에 「Homebase Wake」 하나 —
//      Claude 앱 예약 작업의 다음 예정 2분 전 시각들, 깨우기 켬, 깨운 뒤엔 아무것도 안 함(conhost --headless로 cmd를 바로 끝냄 — VBScript 안 씀). 관리자 권한 없음.
//      윈도 전원 옵션 「절전 모드 해제 타이머 허용」은 읽기만(바꾸지 않음 — 꺼져 있으면 앱이 켜는 법을 안내).
// ⑧-2 다른 PC가 깨우기(Wake-on-LAN): 이 PC의 연결된 유선 랜카드 주소·「매직 패킷으로 깨우기」·「이 장치로 깨우기 허용」과
//      공유기 주소의 해시(같은 집인지 보려고 — 공유기 주소 자체·와이파이 이름은 안 보냄)를 소식에 실음.
//      깨워 줄 PC는 폰이 서명한 조치(wake_peer)를 받아 같은 망에 매직 패킷을 보냄.
import { execFile } from "node:child_process";
import crypto from "node:crypto";
import dgram from "node:dgram";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const WAKE_TASK = "Homebase Wake";
const MAC_RE = /^[0-9A-F]{2}([:-][0-9A-F]{2}){5}$/i;
const normMac = (m) => String(m || "").toUpperCase().replace(/:/g, "-");

// FF×6 + 주소×16 = 102바이트
export function magicPacket(mac) {
  if (!MAC_RE.test(String(mac || ""))) throw new Error("bad mac");
  const b = Buffer.from(normMac(mac).split("-").map((h) => parseInt(h, 16)));
  return Buffer.concat([Buffer.alloc(6, 0xff), ...Array(16).fill(b)]);
}
// 보낼 곳: 켜진 망마다 그 망의 브로드캐스트 주소 + 255.255.255.255
export function broadcastAddrs(ifs = os.networkInterfaces()) {
  const out = new Set(["255.255.255.255"]);
  for (const list of Object.values(ifs || {})) for (const a of list || []) {
    if (a.family !== "IPv4" && a.family !== 4) continue;
    if (a.internal) continue;
    const ip = a.address.split(".").map(Number), nm = String(a.netmask || "").split(".").map(Number);
    if (ip.length !== 4 || nm.length !== 4 || nm.some((x) => !Number.isFinite(x))) continue;
    out.add(ip.map((x, i) => (x & nm[i]) | (~nm[i] & 255)).join("."));
  }
  return [...out];
}
export function sendMagic(macs, { repeat = 3, ports = [9, 7] } = {}) {
  return new Promise((resolve, reject) => {
    const pk = macs.map(magicPacket), addrs = broadcastAddrs(), sock = dgram.createSocket("udp4");
    let sent = 0;
    sock.on("error", (e) => { try { sock.close(); } catch {} reject(e); });
    sock.bind(0, () => {
      sock.setBroadcast(true);
      const jobs = [];
      for (let r = 0; r < repeat; r++) for (const p of pk) for (const a of addrs) for (const port of ports) jobs.push([p, a, port, r * 300]);
      let left = jobs.length;
      for (const [p, a, port, delay] of jobs) setTimeout(() => sock.send(p, port, a, (e) => { if (!e) sent++; if (--left === 0) { try { sock.close(); } catch {} sent ? resolve(sent) : reject(new Error("send failed")); } }), delay);
    });
  });
}
export const lanHash = (gwMac) => crypto.createHash("sha256").update("hb-lan|" + normMac(gwMac)).digest("hex").slice(0, 16);
// PowerShell 결과 → 소식에 실을 값(연결된 유선 랜카드만)
export function parseWol(j) {
  const ad = (Array.isArray(j?.adapters) ? j.adapters : j?.adapters ? [j.adapters] : []).filter((a) => a && MAC_RE.test(String(a.mac || "")));
  const wired = ad.filter((a) => a.wired === true), up = wired.filter((a) => a.up === true);
  const pool = up.length ? up : wired;
  const tri = (vals) => (!vals.length || vals.some((v) => v == null) ? (vals.some((v) => v === false) ? false : null) : vals.every(Boolean));
  const magicOf = (a) => (a.magic == null || a.magic === "" ? null : /^(1|enabled|true)$/i.test(String(a.magic)));
  return {
    macs: up.map((a) => normMac(a.mac)).slice(0, 4),
    wired: wired.length ? up.length > 0 : false,
    magic: pool.length ? tri(pool.map(magicOf)) : null,
    arm: pool.length ? tri(pool.map((a) => (typeof a.arm === "boolean" ? a.arm : null))) : null,
    lan: j?.gwMac && MAC_RE.test(String(j.gwMac)) ? lanHash(j.gwMac) : null,
  };
}
// ASCII만(PowerShell 5.1)
const PS_WOL = "$ErrorActionPreference='SilentlyContinue'; $armed=@(powercfg /devicequery wake_armed); " +
  "$gw=(Get-NetRoute -DestinationPrefix '0.0.0.0/0' | Sort-Object RouteMetric | Select-Object -First 1).NextHop; $gm=$null; if ($gw) { $gm=(Get-NetNeighbor -IPAddress $gw | Select-Object -First 1).LinkLayerAddress }; " +
  "$a=@(Get-NetAdapter -Physical | ForEach-Object { $w=($_.NdisPhysicalMedium -eq 14); $m=$null; if ($w) { $p=Get-NetAdapterAdvancedProperty -Name $_.Name -RegistryKeyword '*WakeOnMagicPacket'; if ($p) { $m=[string]($p.RegistryValue | Select-Object -First 1) } }; " +
  "[pscustomobject]@{ mac=$_.MacAddress; up=($_.Status -eq 'Up'); wired=$w; magic=$m; arm=($armed -contains $_.InterfaceDescription) } }); " +
  "[pscustomobject]@{ adapters=$a; gwMac=$gm } | ConvertTo-Json -Depth 4 -Compress";
export function readWol() {
  return new Promise((resolve) => execFile("powershell.exe", ["-NoProfile", "-Command", PS_WOL], { windowsHide: true, timeout: 40_000 }, (err, out) => {
    try { resolve(parseWol(JSON.parse(String(out).trim() || "{}"))); } catch { resolve(null); }
  }));
}
// 윈도 전원 옵션 「절전 모드 해제 타이머 허용」(AC): on · off · important(중요한 것만 — 작업 스케줄러 깨우기는 안 됨)
export function readWakeTimers() {
  return new Promise((resolve) => execFile("powercfg.exe", ["/q", "SCHEME_CURRENT", "SUB_SLEEP", "RTCWAKE"], { windowsHide: true, timeout: 20_000 }, (err, out) => {
    const m = String(out || "").match(/0x([0-9a-f]{8})/gi);
    if (err || !m) return resolve(null);
    resolve({ 0: "off", 1: "on", 2: "important" }[parseInt(m[0], 16)] || null);
  }));
}
// 깨울 시각: 켜 둔 작업의 다음 예정 2분 전(2.5분~26시간 안) · 5분 안에 몰린 예정은 하나로 · 8개까지
export function wakeTimes(sched, now = Date.now()) {
  const nx = (Array.isArray(sched) ? sched : []).filter((s) => s && s.on && s.next && /^[\w.-]{1,40}$/.test(String(s.id || "")))
    .map((s) => ({ id: s.id, t: Date.parse(s.next) })).filter((x) => Number.isFinite(x.t) && x.t - now > 150e3 && x.t - now <= 26 * 3600e3).sort((a, b) => a.t - b.t);
  const out = [];
  for (const x of nx) {
    const g = out[out.length - 1];
    if (g && x.t - g.first <= 5 * 60e3) { if (!g.ids.includes(x.id)) g.ids.push(x.id); continue; }
    out.push({ first: x.t, ids: [x.id] });
  }
  return out.slice(0, 8).map((g) => ({ at: new Date(g.first - 120e3).toISOString(), ids: g.ids }));
}
const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// 깨운 뒤 하는 일 없는 동작: conhost --headless로 cmd를 곧바로 끝냄(창 없음 · VBScript 안 씀 — 윈도가 2027년쯤부터 VBScript를 기본으로 끔)
// guard(2026-11-27 스토어판): 그 파일(웹 설치판 = agent.mjs · 스토어판 = 별칭 neverdownpc.exe)이 없으면 — NeverDownPC를 지웠으면 —
// 이 작업이 스스로 지워짐(윈도는 앱을 지울 때 우리 예약 작업을 안 지움 · 지운 뒤에도 PC를 깨우지 않게)
export function wakeAction(sysRoot = process.env.SystemRoot || "C:\\Windows", guard = null) {
  const cmd = path.win32.join(sysRoot, "System32", "cmd.exe");
  if (guard && /["%^&|<>()]/.test(guard)) guard = null;
  return { command: path.win32.join(sysRoot, "System32", "conhost.exe"), args: guard ? `--headless "${cmd}" /d /c if exist "${guard}" (exit 0) else (schtasks.exe /Delete /TN "${WAKE_TASK}" /F)` : `--headless "${cmd}" /d /c exit 0` };
}
export function wakeTaskXml(times, user, act = wakeAction()) {
  const trig = times.map((w) => `    <TimeTrigger><StartBoundary>${w.at.slice(0, 19)}Z</StartBoundary><Enabled>true</Enabled></TimeTrigger>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>NeverDownPC: wake this PC 2 minutes before scheduled AI tasks (Claude, ChatGPT). Turn off in the NeverDownPC app (Settings - What NeverDownPC does).</Description></RegistrationInfo>
  <Triggers>
${trig}
  </Triggers>
  <Principals><Principal id="Author"><UserId>${xmlEsc(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <AllowHardTerminate>true</AllowHardTerminate>
    <StartWhenAvailable>false</StartWhenAvailable>
    <RunOnlyIfNetworkAvailable>false</RunOnlyIfNetworkAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <AllowStartOnDemand>true</AllowStartOnDemand>
    <Enabled>true</Enabled>
    <Hidden>false</Hidden>
    <RunOnlyIfIdle>false</RunOnlyIfIdle>
    <WakeToRun>true</WakeToRun>
    <ExecutionTimeLimit>PT1M</ExecutionTimeLimit>
    <Priority>7</Priority>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xmlEsc(act.command)}</Command><Arguments>${xmlEsc(act.args)}</Arguments></Exec></Actions>
</Task>
`;
}
const run = (file, args) => new Promise((resolve) => execFile(file, args, { windowsHide: true, timeout: 30_000 }, (err, out, er) => resolve({ ok: !err, out: String(out || "") + String(er || "") })));
// 작업 스케줄러에 올리기(시각이 바뀌었을 때만) · 지우기
export async function registerWakeTask(times, dataDir, here, guard = here ? path.join(here, "agent.mjs") : null) {
  if (!times.length) return removeWakeTask();
  const f = path.join(dataDir, "wake-task.xml");
  fs.writeFileSync(f, "\uFEFF" + wakeTaskXml(times, `${process.env.USERDOMAIN || os.hostname()}\\${process.env.USERNAME || os.userInfo().username}`, wakeAction(undefined, guard)), "utf16le");
  const r = await run("schtasks.exe", ["/Create", "/TN", WAKE_TASK, "/XML", f, "/F"]);
  try { fs.unlinkSync(f); } catch {}
  return r;
}
export const removeWakeTask = () => run("schtasks.exe", ["/Delete", "/TN", WAKE_TASK, "/F"]);
export const wakeTaskExists = async () => (await run("schtasks.exe", ["/Query", "/TN", WAKE_TASK])).ok;
// 깨운 때 알아보기: 깨울 시각 30초 전~3분 뒤에 대기 모드가 끝났으면(윈도 기록) 「깨움」
export function wokeAt(plan, events) {
  const t = Date.parse(plan.at);
  return (events || []).some((e) => (e.kind === "standby_end" || e.kind === "sleep_end") && Date.parse(e.t) >= t - 30e3 && Date.parse(e.t) <= t + 180e3);
}
