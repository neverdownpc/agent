// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 저절로 살리기
// 원칙: 폰에서 서명해 켠 조치만 · 정해 둔 목록 안에서만 · PC가 스스로 판단(서버·AI는 켜거나 일으킬 수 없음) · PC 다시 시작·프로그램 닫기·승인 창 누르기는 목록에 없음
// 안전장치: 조치마다 하루 횟수 한도 · 두 번 이어 실패하면 그날 멈춤 · PC 앞에서 최근 5분 안에 쓰는 중이면 미룸 · 할 때마다 사건(auto_done — 종류·결과만)
import fs from "node:fs";
import path from "node:path";
import { execFile } from "node:child_process";

export const AUTO_ACTS = ["codex_app", "codex_rc", "codex_checks", "claude_rc", "claude_login", "claude_sched", "claude_tidy", "claude_limit", "claude_power", "mem_close"]; // mem_close: 메모리가 모자라면 고른 종류 닫기(기본 끔) // claude_power: 다시 켜진 뒤 이어서(처음엔 정전 뒤만) 하기(2026-11-27 — 기본 끔) // claude_limit: 한도 풀리면 이어서 하기(2026-11-27 — 기본 끔) // claude_tidy: 끝난 세션 저절로 보관(2026-11-27, 기본 끔)
export const AUTO_LIMIT = { codex_app: 3, codex_rc: 2, codex_checks: 1, claude_rc: 3, claude_login: 2, claude_sched: 6, claude_tidy: 4, claude_limit: 3, claude_power: 2, mem_close: 3 }; // claude_sched: 작업마다 하루 1번은 따로 셈
export const AUTO_RES = ["ok", "fail", "stop", "limit"];
export const ACTIVE_MS = 5 * 60e3; // 이 안에 키보드·마우스를 썼으면 「사람이 PC 앞에 있음」 — 앱을 다시 켜지 않고 기다림

// config.auto: { on(기본 켬 — 맨 위 「저절로 살리기」, 끄면 Claude 앱 다시 켜기까지 모두 멈춤), codexApp·codexRc·codexChecks(기본 끔 — 켠 것만) }
export function autoPrefs(cfg) {
  const a = (cfg && cfg.auto) || {};
  const sch = Array.isArray(a.schedIds) ? a.schedIds.filter((x) => /^[\w.-]{1,40}$/.test(String(x))).slice(0, 30) : [];
  return { on: a.on !== false, codexApp: a.codexApp === true, codexRc: a.codexRc === true, codexChecks: a.codexChecks === true, claudeRc: a.claudeRc === true, claudeLogin: a.claudeLogin === true, claudeTidy: a.claudeTidy === true, claudeLimit: a.claudeLimit === true, claudePower: a.claudePower === true, schedIds: sch, asked: typeof a.codexApp === "boolean" || typeof a.codexRc === "boolean" || typeof a.claudeRc === "boolean" };
}
// 폰 서명 조치 → config.auto 바꾸기(알 수 없는 조치면 null)
export const AUTO_PREF_ACTIONS = ["pref_auto_on", "pref_auto_off", "pref_autocxapp_on", "pref_autocxapp_off", "pref_autocxrc_on", "pref_autocxrc_off", "pref_autocxck_on", "pref_autocxck_off", "pref_autoclrc_on", "pref_autoclrc_off", "pref_autocllg_on", "pref_autocllg_off", "pref_autocltd_on", "pref_autocltd_off", "pref_autocllm_on", "pref_autocllm_off", "pref_autoclpw_on", "pref_autoclpw_off", "pref_autorec"];
// 예약 작업마다 다시 돌리기(작업 id가 이름에 들어감 — 폰 서명은 이 이름 그대로에)
// Remote Control 다시 붙이기: 이번 끊김에 해 본 기록으로 또 해도 되나 — 처음 · 실패면 15분 뒤 한 번 더(두 번까지) · 되면 끝(전수조사 2026-11-27)
export const RC_RETRY_MS = 15 * 60e3;
export function rcRetryOk(t, now) { if (!t) return true; if (t.ok || t.n >= 2) return false; return now - (t.at || 0) >= RC_RETRY_MS; }
export const AUTO_SCH_RE = /^pref_autosch_(on|off)_([\w.-]{1,40})$/;
export const isAutoPref = (a) => AUTO_PREF_ACTIONS.includes(a) || AUTO_SCH_RE.test(String(a));
export function applyAutoPref(cfg, action) {
  const a = { ...((cfg && cfg.auto) || {}) };
  const on = action.endsWith("_on");
  if (action === "pref_autorec") { a.on = true; a.codexApp = true; a.codexRc = true; a.claudeRc = true; return { auto: a, msg: "저절로 살리기 — 권하는 것 켬(Remote Control 다시 붙이기 · ChatGPT 앱 다시 켜기 · ChatGPT 폰 연결)" }; }
  const sm = AUTO_SCH_RE.exec(String(action));
  if (sm) { const L = new Set(Array.isArray(a.schedIds) ? a.schedIds : []); if (sm[1] === "on") L.add(sm[2]); else L.delete(sm[2]); a.schedIds = [...L].slice(0, 30); return { auto: a, msg: "놓친 예약 작업 다시 돌리기 — " + sm[2] + (sm[1] === "on" ? " 켬" : " 끔") }; }
  if (action === "pref_auto_on" || action === "pref_auto_off") { a.on = on; return { auto: a, msg: on ? "저절로 살리기 — 켬" : "저절로 살리기 — 모두 끔(Claude 앱 다시 켜기 포함)" }; }
  const k = { autocxapp: "codexApp", autocxrc: "codexRc", autocxck: "codexChecks", autoclrc: "claudeRc", autocllg: "claudeLogin", autocltd: "claudeTidy", autocllm: "claudeLimit", autoclpw: "claudePower" }[action.replace(/^pref_|_(on|off)$/g, "")];
  if (!k) return null;
  a[k] = on;
  return { auto: a, msg: { codexApp: "ChatGPT 앱 다시 켜기", codexRc: "ChatGPT 폰 연결이 안 돌아오면 앱 다시 켜기", codexChecks: "ChatGPT 도우미에게 점검 부탁", claudeRc: "Remote Control이 끊긴 세션 다시 붙이기", claudeLogin: "로그인 풀린 세션 다시 시도", claudeTidy: "끝난 세션 저절로 보관", claudeLimit: "한도 풀리면 이어서 하기", claudePower: "다시 켜진 뒤 이어서 하기" }[k] + (on ? " — 켬" : " — 끔") };
}

const dayKey = (now) => { const d = new Date(now); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
// 오늘 해도 되나: { go, why } — why: off(꺼짐) · stop(오늘 두 번 실패해 멈춤) · limit(오늘 한도)
export function autoGate(mem, act, now, enabled) {
  if (!enabled) return { go: false, why: "off" };
  const d = (mem && mem.day === dayKey(now) && mem) || null;
  if (d && d.stop && d.stop[act]) return { go: false, why: "stop" };
  if (d && d.n && (d.n[act] || 0) >= (AUTO_LIMIT[act] || 1)) return { go: false, why: "limit" };
  return { go: true };
}
// 해 본 결과를 적고 보낼 사건을 돌려줌 — 두 번 이어 실패하면 그날 멈춤(r: stop), 한도를 넘는 일이 또 생기면 하루 한 번 알림(r: limit)
export function autoNote(mem, act, res, now, extra = null) {
  const day = dayKey(now);
  const m = mem && mem.day === day ? { day, n: { ...(mem.n || {}) }, fails: { ...(mem.fails || {}) }, stop: { ...(mem.stop || {}) }, told: { ...(mem.told || {}) } } : { day, n: {}, fails: {}, stop: {}, told: {} };
  const nums = (act === "claude_tidy" || act === "mem_close") && extra ? Object.fromEntries((act === "mem_close" ? ["n", "ramMb"] : ["ses", "ramMb"]).filter((k) => Number.isFinite(Number(extra[k]))).map((k) => [k, Math.max(0, Math.round(Number(extra[k])))])) : {}; // 끝난 세션 보관: 보관한 개수·되찾은 MB만
  const by = extra && extra.by === "phone" ? { by: "phone" } : {}; // 폰에서 눌러 PC 도우미가 바로 한 것(저절로 살리기와 같은 셈 · 표시 하나만)
  const ev = (r) => ({ src: "homebase", t: new Date(now).toISOString(), kind: "auto_done", id: "auto:" + act + "@" + new Date(now).toISOString().slice(0, 16) + ":" + r + (by.by ? ":p" : ""), detail: { a: act, r, ...(r === "ok" ? nums : {}), ...by } });
  const out = [];
  if (res === "limit") { if (!m.told[act]) { m.told[act] = true; out.push(ev("limit")); } return { mem: m, events: out }; }
  m.n[act] = (m.n[act] || 0) + 1;
  if (res === "ok") { m.fails[act] = 0; out.push(ev("ok")); }
  else {
    m.fails[act] = (m.fails[act] || 0) + 1;
    out.push(ev("fail"));
    if (m.fails[act] >= 2) { m.stop[act] = true; out.push(ev("stop")); }
  }
  return { mem: m, events: out };
}
export function loadAutoMem(dir) { try { return JSON.parse(fs.readFileSync(path.join(dir, "auto-mem.json"), "utf8")); } catch { return {}; } }
export function saveAutoMem(dir, mem) { try { fs.writeFileSync(path.join(dir, "auto-mem.json"), JSON.stringify(mem)); } catch {} }

// 마지막 키보드·마우스 입력 뒤 지난 밀리초(윈도 GetLastInputInfo — 이 PC 안에서만 쓰고 밖으로 안 보냄). 못 읽으면 null
const PS_IDLE = "Add-Type -Namespace NdPc -Name In -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool GetLastInputInfo(ref LII p); [DllImport(\"kernel32.dll\")] public static extern uint GetTickCount(); [StructLayout(LayoutKind.Sequential)] public struct LII { public uint cbSize; public uint dwTime; }'; $l = New-Object NdPc.In+LII; $l.cbSize = 8; if ([NdPc.In]::GetLastInputInfo([ref]$l)) { $d = [double][NdPc.In]::GetTickCount() - [double]$l.dwTime; if ($d -lt 0) { $d += 4294967296 }; [math]::Round($d) } else { -1 }";
export function idleMs(cb) {
  execFile("powershell.exe", ["-NoProfile", "-Command", PS_IDLE], { windowsHide: true, timeout: 20_000 }, (err, out) => {
    const v = Number(String(out || "").trim());
    cb(err || !Number.isFinite(v) || v < 0 ? null : v);
  });
}
// 사람이 PC 앞에서 쓰는 중이면 미룸 — 못 읽으면(null) 미루지 않음(앱 다시 켜기는 잃는 게 없어서)
export const userBusy = (ms) => ms != null && ms < ACTIVE_MS;
// 점검표에서 「꼭 할 것」이 새로 빨개졌나 — NeverDownPC가 지키는 데 필요한 것만(선택 항목은 안 봄)
export const NEED_KEYS = ["agent_task", "relay", "hooks", "phone_keys", "codex_remote"];
export function newlyBad(prevItems, items) {
  const bad = (L) => new Set((L || []).filter((i) => i && NEED_KEYS.includes(i.key) && i.status === "bad").map((i) => i.key));
  const p = bad(prevItems), n = bad(items);
  return [...n].filter((k) => !p.has(k));
}

// ── 살리기 바로 하기: 폰에서 서명해 누른 것만 · 정해 둔 6가지 · PC 도우미가 저절로 살리기와 같은 부탁(auto-pending)으로 함 · AI는 요청 못 함 ──
// now_limit 한도 풀림 이어서 · now_power 다시 켜진 뒤 이어서 · now_login 로그인 풀린 세션 다시 시도 · now_rc Remote Control 복구 · now_sched_<작업 id> 놓친 예약 작업 · now_rerun 한도로 헛돈 예약 작업
const NOW_MAP = { now_limit: ["claude_limit", "limit"], now_power: ["claude_power", "power"], now_login: ["claude_login", "login"], now_rc: ["claude_rc", "rc"], now_rerun: ["claude_sched", "rerun"] };
export const NOW_SCHED_RE = /^now_sched_([\w.-]{1,40})$/;
export function nowOf(action) {
  const a = String(action || "");
  if (Object.hasOwn(NOW_MAP, a)) return { act: NOW_MAP[a][0], kind: NOW_MAP[a][1] };
  const m = NOW_SCHED_RE.exec(a);
  return m ? { act: "claude_sched", kind: "sched", task: m[1] } : null;
}

// ── 도우미에게 바로 묻기: 폰은 질문 번호만 서명해 보냄(ask_<코드>) → PC가 정해 둔 글을 만들어 부탁 목록에 넣음 · 숫자는 도우미가 PC에서 hb로 직접 읽음 ──
const G_K = ["ram", "cpu", "power", "psu", "ssd", "net", "gpu", "any"], G_H = [1, 24, 168, 720];
export const ASK_CK = ["agent_task", "relay", "hooks", "phone_keys", "push", "codex_remote", "rc_awake", "rc_new_sessions", "rc_serve", "rc_server", "codex_awake", "codex_launch", "headless", "hibernate_ac", "screen_ac", "sleep_ac", "ssd_health", "wifi_power", "wired", "auto_logon", "bios", "bios_rtc", "claude_startup", "update_hours", "usage_login"];
export const ASK_CODES = [...G_K.flatMap((k) => G_H.map((h) => "g_" + k + "_" + h)), "pf_all", "pf_mem", "pf_parts", "hq_2", "hq_3", "hq_4", "cb", ...ASK_CK.map((k) => "ck_" + k)];
export const askCodeOf = (action) => { const m = /^ask_([\w]{2,40})$/.exec(String(action)); return m && ASK_CODES.includes(m[1]) ? m[1] : null; };
const PER = { ko: { 1: "1시간", 24: "24시간", 168: "7일", 720: "30일" }, en: { 1: "1 hour", 24: "24 hours", 168: "7 days", 720: "30 days" } };
const GK = {
  ko: { ram: "RAM이 많이 찼던 때가 괜찮은지", cpu: "CPU가 잠깐 튄 때가 괜찮은지", power: "CPU 전력이 설계 한계를 넘은 때가 괜찮은지", psu: "전원 여유가 줄어든 때가 괜찮은지", ssd: "SSD가 경고 온도를 넘은 때가 괜찮은지", net: "네트워크가 자주 끊긴 까닭", gpu: "그래픽(GPU)을 많이 쓴 때가 괜찮은지", any: "눈여겨볼 게 있는지" },
  en: { ram: "whether the times RAM filled up are OK", cpu: "whether the brief CPU spikes are OK", power: "whether CPU power going over its design limit is OK", psu: "whether the shrinking power headroom is OK", ssd: "whether the SSD going over its warning temperature is OK", net: "why the network keeps dropping", gpu: "whether the heavy graphics (GPU) use is OK", any: "whether anything stands out" },
};
const PF = { ko: { all: "전체 진단", mem: "메모리·그래픽(BIOS) 설정", parts: "살 부품 추천" }, en: { all: "a full diagnosis", mem: "memory and graphics (BIOS) settings", parts: "which parts to buy" } };
const HQ = {
  ko: { 2: "폰 알림이 안 와요. 원인을 확인해 줘.", 3: "Remote Control이 자꾸 끊겨요. 왜 그런지, 어떻게 하면 되는지 알려 줘.", 4: "정전이나 윈도 업데이트로 다시 켜지면 이 PC가 저절로 돌아오는지 점검해 줘." },
  en: { 2: "Phone notifications aren't arriving. Please find out why.", 3: "Remote Control keeps dropping. Tell me why and what to do.", 4: "Check whether this PC comes back on its own after a power cut or a Windows Update restart." },
};
// 질문 글(PC 말로) — 앞에 「[NeverDownPC 도우미]」(도우미 스킬이 받는 표시)
export function askText(code, lang = "ko") {
  const L = lang === "ko" ? "ko" : "en", tail = lang === "ja" ? " (日本語で答えてください)" : "";
  const g = /^g_([a-z]+)_(\d+)$/.exec(code);
  if (g) return L === "ko" ? `[NeverDownPC 도우미] 지난 ${PER.ko[g[2]]} 그래프에서 ${GK.ko[g[1]]} 봐 줘 — \`hb trend ${g[2]}\`로 숫자를 읽고, 그 시각 이 PC에서 하던 작업(세션·예약 작업 기록)과 맞춰서 괜찮은지, 할 일이 있는지 쉬운 말로 알려 줘.`
    : `[NeverDownPC helper] Look at the last ${PER.en[g[2]]} of graphs and tell me ${GK.en[g[1]]} — read the numbers with \`hb trend ${g[2]}\`, match them with what this PC was doing then (session and scheduled-task records), and explain in plain words whether it's OK and what to do.${tail}`;
  const p = /^pf_(all|mem|parts)$/.exec(code);
  if (p) return L === "ko" ? `[NeverDownPC 도우미] 성능·업그레이드 조언 해 줘 — ${PF.ko[p[1]]}. 지난 7일 기록(\`hb trend 168\`)과 이 PC 사양으로.` : `[NeverDownPC helper] Give me performance and upgrade advice — ${PF.en[p[1]]}. Use the last 7 days (\`hb trend 168\`) and this PC's specs.${tail}`;
  const h = /^hq_([234])$/.exec(code);
  if (h) return (L === "ko" ? "[NeverDownPC 도우미] " : "[NeverDownPC helper] ") + HQ[L][h[1]] + tail;
  if (code === "cb") return L === "ko" ? "NeverDownPC 점검: 「꺼진 뒤 스스로 돌아오기」 같이 하자. (`hb checks`로 남은 칸을 보고 NeverDownPC 도우미 스킬대로 차례로 안내해 줘)" : "NeverDownPC checklist: let's finish \"Coming back on its own after shutdown\" together. (Check the remaining steps with `hb checks` and guide me through them per the NeverDownPC helper skill)" + tail;
  const c = /^ck_([a-z_]+)$/.exec(code);
  if (c && ASK_CK.includes(c[1])) return L === "ko" ? `NeverDownPC 점검: 이 항목(${c[1]}) 같이 하자. (NeverDownPC 도우미 스킬대로 이 항목만 차례로 안내해 줘)` : `NeverDownPC checklist: let's do this item (${c[1]}) together. (Guide me through just this item per the NeverDownPC helper skill)${tail}`;
  return null;
}
