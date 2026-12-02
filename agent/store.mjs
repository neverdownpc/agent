// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Microsoft Store판(MSIX) 도움.
// 스토어판은 C:\Program Files\WindowsApps\<이름>_<판>_…\app\ 에서 돎(읽기 전용 · 판마다 경로가 바뀜) →
//  · 밖에 적는 명령(hb.cmd·Claude 상태 줄)은 판이 안 바뀌는 「별칭」(%LOCALAPPDATA%\Microsoft\WindowsApps\neverdownpc-hb.exe)으로
//  · 자체 업데이트는 끔(스토어 정책 10.2.2 — 업데이트는 스토어로만)
//  · 윈도는 앱을 지울 때 우리가 만든 예약 작업을 안 지움 → 작업마다 「별칭이 없으면 스스로 지움」
//  · 웹 설치판(~\.homebase\app)이 있던 PC면 연결·기록은 그대로 두고 옛 작업·옛 프로그램만 치움
// 데이터는 지금처럼 %USERPROFILE%\.homebase (MSIX가 다른 곳으로 옮기지 않는 자리 — 시험으로 확인)
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";

export const ALIAS = "neverdownpc.exe"; // 창 없는 실행기(로그인 때·예약 작업에서)
export const ALIAS_HB = "neverdownpc-hb.exe"; // 콘솔 실행기(hb 명령 · Claude 상태 줄)
export const STARTUP_TASK_ID = "NeverDownPCAgent";
export const WATCHDOG_TASK = "Homebase Watchdog"; // 웹 설치판과 같은 이름(한 PC에 한 판만)
export const LINK_SCHEME = "neverdownpc";
export const aliasDir = (env = process.env) => path.win32.join(env.LOCALAPPDATA || path.win32.join(os.homedir(), "AppData", "Local"), "Microsoft", "WindowsApps");
export const aliasPath = (which = ALIAS, env = process.env) => path.win32.join(aliasDir(env), which);

// 게시자 이름 → 패키지 가족 이름 뒤 13자(윈도와 같은 계산: UTF-16 SHA-256 앞 8바이트 → base32 13자)
export function publisherId(publisher) {
  const h = crypto.createHash("sha256").update(Buffer.from(String(publisher), "utf16le")).digest().subarray(0, 8);
  const A = "0123456789abcdefghjkmnpqrstvwxyz";
  let bits = ""; for (const b of h) bits += b.toString(2).padStart(8, "0");
  bits += "0";
  let out = ""; for (let i = 0; i < 65; i += 5) out += A[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
const xmlUnesc = (s) => String(s).replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
// 스토어판인지: 실행기가 NDPC_STORE=1을 넣고, 패키지 뿌리(app\ 위)에 AppxManifest.xml이 있음
export function detectStore(here, env = process.env, readFile = (p) => fs.readFileSync(p, "utf8")) {
  const root = path.dirname(here);
  let man = null; try { man = readFile(path.join(root, "AppxManifest.xml")); } catch {}
  if (env.NDPC_STORE !== "1" || !man) return { store: false };
  const id = /<Identity\b([^>]*)>/.exec(man);
  const attr = (n) => { const m = id && new RegExp(`\\b${n}="([^"]*)"`).exec(id[1]); return m ? xmlUnesc(m[1]) : ""; };
  const name = attr("Name"), publisher = attr("Publisher"), version = attr("Version");
  if (!name || !publisher) return { store: false };
  return { store: true, root, name, version, pfn: name + "_" + publisherId(publisher) };
}

// hb.cmd(도우미·Codex가 이 이름으로 부름 — codex-read.mjs가 「.homebase\hb.cmd」로 도우미 대화를 찾음)
export function hbCmdText(store, nodeRef = "node") {
  return store ? `@"%LOCALAPPDATA%\\Microsoft\\WindowsApps\\${ALIAS_HB}" hb %*\r\n` : `@${nodeRef} "%~dp0app\\hb.mjs" %*\r\n`;
}
export function writeHbCmd(dataDir) {
  const f = path.join(dataDir, "hb.cmd"), t = hbCmdText(true);
  let cur = null; try { cur = fs.readFileSync(f, "utf8"); } catch {}
  if (cur !== t) { fs.writeFileSync(f, t); return true; }
  return false;
}
// Claude 상태 줄 명령(「Claude 사용량 보기」) — 판이 바뀌어도 그대로인 별칭
export const storeMeterCommand = (env = process.env) => `"${aliasPath(ALIAS_HB, env)}" statusline`;

// 파일 하나를 내용이 다를 때만 복사(스킬 안내서) — 바뀌었으면 true
export function syncFile(src, dest) {
  const s = fs.readFileSync(src, "utf8");
  let cur = null; try { cur = fs.readFileSync(dest, "utf8"); } catch {}
  if (cur === s) return false;
  fs.mkdirSync(path.dirname(dest), { recursive: true }); fs.writeFileSync(dest, s); return true;
}

// 「별칭이 없으면(앱을 지웠으면) 스스로 지우는」 작업 동작 — conhost --headless로 창 없이
// alsoDelete: 같이 지울 작업(지킴이가 깨우기 작업도 — 깨우기는 정해 둔 시각에만 돌아서 스스로 지울 기회가 늦음)
// 별칭이 있는지는 cmd `if exist`로만 봄(Node fs.existsSync는 별칭 파일을 「없음」으로 봄 — 개발자 모드 시험 2026-11-27)
export function selfCleanAction(taskName, run, { sysRoot = process.env.SystemRoot || "C:\\Windows", guard = aliasPath(), alsoDelete = [] } = {}) {
  const names = [taskName, ...alsoDelete];
  if (!names.every((n) => /^[A-Za-z0-9 ]+$/.test(n))) throw new Error("bad task name");
  const del = names.map((n) => `schtasks.exe /Delete /TN "${n}" /F`).join(" & ");
  return { command: path.win32.join(sysRoot, "System32", "conhost.exe"), args: `--headless "${path.win32.join(sysRoot, "System32", "cmd.exe")}" /d /c if exist "${guard}" (${run}) else (${del})` };
}
const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// 스토어판 지킴이: 5분마다 별칭으로 watchdog.mjs(에이전트가 대답 안 하면 다시 켜고, 서버에 「PC는 켜짐」) — 스토어 업데이트로 앱이 닫힌 뒤에도 5분 안에 다시 켜짐
export function watchdogTaskXml(user, startIso, env = process.env) {
  const a = selfCleanAction(WATCHDOG_TASK, `"${aliasPath(ALIAS, env)}" watchdog`, { sysRoot: env.SystemRoot || "C:\\Windows", guard: aliasPath(ALIAS, env), alsoDelete: ["Homebase Wake"] });
  return `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>NeverDownPC: start the agent again if it stopped (every 5 min). Removes itself when the app is uninstalled.</Description></RegistrationInfo>
  <Triggers><TimeTrigger><Repetition><Interval>PT5M</Interval><StopAtDurationEnd>false</StopAtDurationEnd></Repetition><StartBoundary>${startIso.slice(0, 19)}</StartBoundary><Enabled>true</Enabled></TimeTrigger></Triggers>
  <Principals><Principal id="Author"><UserId>${xmlEsc(user)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <StartWhenAvailable>true</StartWhenAvailable>
    <IdleSettings><StopOnIdleEnd>false</StopOnIdleEnd><RestartOnIdle>false</RestartOnIdle></IdleSettings>
    <Enabled>true</Enabled>
    <ExecutionTimeLimit>PT2M</ExecutionTimeLimit>
  </Settings>
  <Actions Context="Author"><Exec><Command>${xmlEsc(a.command)}</Command><Arguments>${xmlEsc(a.args)}</Arguments></Exec></Actions>
</Task>
`;
}
export function registerWatchdog(dataDir, env = process.env) {
  const user = `${env.USERDOMAIN || os.hostname()}\\${env.USERNAME || os.userInfo().username}`;
  const f = path.join(dataDir, "watchdog-task.xml");
  fs.writeFileSync(f, "\uFEFF" + watchdogTaskXml(user, new Date(Date.now() + 5 * 60e3).toISOString().replace("Z", "")), "utf16le");
  const r = spawnSync("schtasks.exe", ["/Create", "/TN", WATCHDOG_TASK, "/XML", f, "/F"], { encoding: "utf8", windowsHide: true, timeout: 30_000 });
  try { fs.unlinkSync(f); } catch {}
  return r.status === 0;
}

// 웹 설치판에서 옮기기 — 스토어판이 켤 때 한 번. 연결(config.json)·기록·운영 열쇠는 그대로, 옛 작업·옛 프로그램만.
// 옛 판이 47800 자리를 잡고 있으므로 server.listen 전에 부름(동기 — 몇 초).
export function webInstallPresent(dataDir) { return fs.existsSync(path.join(dataDir, "app", "agent.mjs")); }
export const MIGRATE_PS = (dataDir) => `$ErrorActionPreference='SilentlyContinue'
$hb = '${dataDir.replace(/'/g, "''")}'
foreach ($t in 'Homebase Agent', 'Homebase Watchdog') { schtasks.exe /End /TN $t 2>$null | Out-Null; schtasks.exe /Delete /TN $t /F 2>$null | Out-Null }
Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (($_.ExecutablePath -like ($hb + '\\*')) -or ($_.CommandLine -like ('*' + $hb + '\\app\\*'))) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\\Windows\\Start Menu\\Programs\\Uninstall NeverdownPC.lnk') -Force
'ok'`;
export function migrateFromWeb(dataDir, { log = () => {}, runPs = (s) => spawnSync("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", s], { encoding: "utf8", windowsHide: true, timeout: 60_000 }) } = {}) {
  if (!webInstallPresent(dataDir)) return { moved: false };
  const r = runPs(MIGRATE_PS(dataDir));
  const out = String(r.stdout || "").trim();
  // 옛 프로그램 폴더만 치움(설정·기록·열쇠는 그대로) — 프로세스가 막 끝났으면 잠깐 잠겨 있을 수 있어 세 번까지
  const gone = [];
  for (const d of ["app", "node", "node-tmp"]) {
    const p = path.join(dataDir, d);
    for (let i = 0; i < 3 && fs.existsSync(p); i++) { try { fs.rmSync(p, { recursive: true, force: true }); } catch { spawnSync("cmd.exe", ["/d", "/c", "ping -n 2 127.0.0.1 >nul"], { windowsHide: true }); } }
    if (!fs.existsSync(p)) gone.push(d);
  }
  log("store: moved from the web install", out.slice(-20), "removed", gone.join(","));
  return { moved: true, ps: out.endsWith("ok"), removed: gone };
}

// 스토어판 첫 연결: 아직 연결 안 된 PC면 PC 브라우저로 연결 화면을 엶.
// 연결 화면 → 「이 PC 연결」 → neverdownpc://link?… 로 설치 코드가 이 PC로 건너옴. 아무 웹페이지나 그 링크로 남의 계정에 묶지 못하게
// PC가 만든 한 번 쓰는 번호(nonce, 30분)를 주소 조각(#)에 실어 보내고, 돌아온 링크에 같은 번호가 있어야만 연결(link.mjs).
export const NONCE_FILE = "link-nonce.json";
export function newLinkNonce(dataDir, now = Date.now()) {
  const n = crypto.randomBytes(18).toString("base64url");
  fs.writeFileSync(path.join(dataDir, NONCE_FILE), JSON.stringify({ n, exp: now + 30 * 60e3 }));
  return n;
}
export function takeLinkNonce(dataDir, n, now = Date.now()) {
  const f = path.join(dataDir, NONCE_FILE);
  let j = null; try { j = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
  if (!j || typeof j.n !== "string" || typeof n !== "string" || j.exp < now) return false;
  const a = Buffer.from(j.n), b = Buffer.from(n);
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (ok) { try { fs.unlinkSync(f); } catch {} }
  return ok;
}
export const linkPageUrl = (relay, nonce) => `${String(relay).replace(/\/$/, "")}/app/#t=link&n=${encodeURIComponent(nonce)}`;
// neverdownpc://link?t=<설치 토큰>&n=<nonce>&r=<중계 주소> 풀기 — 중계는 정해 둔 주소만
export const LINK_RELAYS = ["https://neverdownpc.com"];
export function parseLinkUri(uri, allowed = LINK_RELAYS) {
  let u; try { u = new URL(String(uri)); } catch { return null; }
  if (u.protocol !== LINK_SCHEME + ":") return null;
  const host = (u.hostname || u.pathname.replace(/^\/+/, "").split("/")[0] || "").toLowerCase();
  if (host !== "link") return null;
  const t = u.searchParams.get("t") || "", n = u.searchParams.get("n") || "", r = (u.searchParams.get("r") || "https://neverdownpc.com").replace(/\/$/, "");
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(t) || !/^[A-Za-z0-9_-]{16,64}$/.test(n) || !allowed.includes(r)) return null;
  return { token: t, nonce: n, relay: r };
}
// 시작 메뉴에서 다시 눌렀을 때 · 첫 연결 때 PC 브라우저로 열기(기본 브라우저 — 창은 브라우저가 띄움)
export function openUrl(url) {
  if (!/^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/[\x21-\x7e]*$/.test(url)) return false;
  spawnSync("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true, timeout: 15_000 });
  return true;
}
// 점검표 「에이전트 자동 시작」: 스토어판은 예약 작업 대신 윈도 「시작 앱」(StartupTask) — 2 켜짐 · 4 정책으로 켜짐 · 0 꺼짐(아직 한 번도 안 엶) · 1 회원이 끔 · 3 정책으로 끔
export const startupTaskKey = (pfn) => `HKCU\\Software\\Classes\\Local Settings\\Software\\Microsoft\\Windows\\CurrentVersion\\AppModel\\SystemAppData\\${pfn}\\${STARTUP_TASK_ID}`;
export function readStartupState(pfn) {
  const r = spawnSync("reg.exe", ["query", startupTaskKey(pfn), "/v", "State"], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
  const m = /State\s+REG_DWORD\s+0x([0-9a-f]+)/i.exec(String(r.stdout || ""));
  return m ? parseInt(m[1], 16) : null;
}
