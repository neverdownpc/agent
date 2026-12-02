// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// PC 쪽 언어 — 윈도 표시 언어가 한국어면 한국어, 그 밖은 영어
// 점검 결과 글(에이전트가 한국어로 만들어 보냄)의 영어 표도 여기 하나 — 폰 앱 글자표(relay/tools/i18n/build.mjs)가 같은 표를 가져다 씀
import { JA, jaOf } from "./i18n-ja.mjs"; // 일본어 글자표(만들기 relay/tools/i18n/ja-build.mjs)
// 윈도 표시 언어가 한국어면 한국어, 일본어면 일본어, 그 밖은 영어
export const pcLang = (() => { try { const l = Intl.DateTimeFormat().resolvedOptions().locale; return /^ko/i.test(l) ? "ko" : /^ja/i.test(l) ? "ja" : "en"; } catch { return "en"; } })();
export const K = (ko, en) => (pcLang === "en" ? en : pcLang === "ja" ? JA(ko, en) : ko); // 일본어는 한국어 글(틀)로 찾고, 없으면 영어

// 점검 결과·조치 결과 글: 그대로 같은 글
export const VALUE_EN = {
  "PC Claude Code 로그인 필요": "Claude Code on the PC needs signing in", "로그인됨 · 숫자 받는 중": "Signed in · getting numbers",
  "모름": "Unknown", "안 함": "Never", "점검 스크립트가 실행되지 않음": "The check script didn't run", "시간 초과": "timed out", "PowerShell을 못 찾음": "PowerShell not found", "실행이 막힘": "blocked from running", "종료 코드 ": "exit code ", "결과를 못 읽음": "couldn't read the result", "결과 없음": "no output", "확인 실패": "Check failed",
  "관리자 권한이 있어야 읽혀요": "Needs admin rights to read", "장치를 끄지 않음": "Device stays on", "윈도가 장치를 끌 수 있음": "Windows can turn the device off",
  "연결됨": "Connected", "연결 안 됨(와이파이만)": "Not connected (Wi-Fi only)", "연결 안 됨": "Not connected", "켜짐": "On", "꺼짐": "Off",
  "꺼짐(NeverDownPC가 로그인 1분 뒤 대신 켬)": "Off (NeverDownPC starts it 1 min after sign-in)", "로그인 중엔 저절로 다시 시작 안 함": "Won't restart on its own while signed in",
  "로그인할 때": "At sign-in", "등록 안 됨": "Not registered",
  "꺼짐 — 작업 관리자 › 시작 앱에서 켜기": "Off — turn it on in Task Manager › Startup apps", "아직 안 켜짐 — 시작 메뉴에서 NeverDownPC를 한 번 열기": "Not on yet — open NeverDownPC once from the Start menu", // 스토어판(2026-11-27)
  "작업 중 잠들기 막기가 꺼져 있음 — 모니터를 끄면 잠들 수 있음": "Stay awake during work is off — the PC may sleep if the monitor is off",
  "안 쓰는 중 · 최근 7일 안에 ChatGPT를 썼어요 — 폰에서 이어 쓰려면 켜 두세요": "Not in use · you used ChatGPT in the last 7 days — turn it on to continue from your phone", // 둘 다 쓰는 PC(2026-11-26)
  "Claude를 안 써서 해당 없음": "Not applicable — Claude isn't used", "안 쓰는 중 — 폰에서 ChatGPT를 쓰려면 꼭 필요해요": "Not in use — needed to use ChatGPT from your phone", "권장 — 폰에서 ChatGPT를 쓰려면 필요해요": "Recommended — needed to use ChatGPT from your phone", // Codex만 쓰는 PC(2026-11-26)
  "켜짐(PC가 켜진 뒤 저절로 켜짐)": "On (started by itself after the PC started)", "확인 필요 — ChatGPT 앱 설정에서 확인": "Check needed — check in the ChatGPT app settings", "NeverDownPC가 ChatGPT 작업 중에도 잠들지 않게 붙잡아요": "NeverDownPC keeps the PC awake while ChatGPT works too", "「AI 작업 중 잠들지 않게」가 꺼져 있음": "“Keep awake during AI work” is off", "선택 · 안 쓰는 중": "Optional · not in use", "쓰는 중 · Keep this PC awake 켜짐": "In use · Keep this PC awake on", "쓰는 중 · Keep this PC awake 꺼짐": "In use · Keep this PC awake off", "쓰는 중 · Keep this PC awake 확인 필요": "In use · Keep this PC awake needs checking", // Codex 점검표(2026-11-26)
  "모니터를 끄거나 전원을 뽑아도 돼요": "You can turn off or unplug the monitor", "이 SSD는 못 읽어요(NVMe SSD만 읽어요)": "Can't read this SSD (NVMe SSDs only)",
  "기록이 멈춤(30분↑) — 다시 점검": "Readings stopped (30+ min) — re-check", "앱이 못 읽어요": "The app can't read this", "못 읽음": "Can't read",
  "없음 — 폰의 원격 조치가 실행되지 않아요": "None — remote actions from your phone won't run", "선택 기능 · 안 켰음": "Optional · not on", "시작 중": "Starting",
  "에이전트가 막 켜짐 — 1분 안에 보냄": "Agent just started — sending within 1 min", "아직 못 보냄": "Not sent yet", "받은 적 없음": "Never received",
  "PC에서 관리자 허락을 하지 않음": "Admin permission wasn't granted on the PC", "PC의 관리자 허락 창에 4분 동안 응답이 없음": "No answer to the admin prompt on the PC for 4 min",
  "결과를 받지 못함": "No result received", "와이파이 장치 절전을 윈도 기본값(켜짐)으로 되돌렸어요": "Restored Wi-Fi power saving to the Windows default (on)",
  "켠 폰이 없음": "No phone has notifications on",
  "예약 작업 전에 PC 깨우기 — 켬": "Wake PC before scheduled tasks — on", "예약 작업 전에 PC 깨우기 — 끔": "Wake PC before scheduled tasks — off",
  "깨우기 신호 보냄": "Wake signal sent", "세션·예약 작업 이름 보이기 — 켬": "Show session & task names — on", "세션·예약 작업 이름 보이기 — 끔": "Show session & task names — off", "깨울 PC가 서명과 달라 보내지 않았어요": "Not sent — the PC to wake didn't match the signature", "깨울 주소가 없어요": "No address to wake",
  "AI 작업 중 잠들지 않게 — 켬": "Stay awake during AI work — on", "AI 작업 중 잠들지 않게 — 끔": "Stay awake during AI work — off", "Claude 앱 다시 켜기 — 켬": "Restart Claude app — on", "Claude 앱 다시 켜기 — 끔": "Restart Claude app — off",
  "이미 기본값이에요": "Already the default", "와이파이 장치 절전을 껐어요": "Turned off Wi-Fi power saving", "이미 꺼져 있어요": "Already off", "확인했어요": "Checked",
};
// 숫자·이름이 든 글: [정규식, 바꿀 글, 깃발] — 차례로 모두 적용
export const VALUE_EN_RE = [
  ["^점검 스크립트가 실행되지 않음\\(시간 초과\\)$", "The check script didn't run (timed out)", ""],
  ["^점검 스크립트가 실행되지 않음\\(PowerShell을 못 찾음\\)$", "The check script didn't run (PowerShell not found)", ""],
  ["^점검 스크립트가 실행되지 않음\\(실행이 막힘\\)$", "The check script didn't run (blocked from running)", ""],
  ["^점검 스크립트가 실행되지 않음\\(결과를 못 읽음\\)$", "The check script didn't run (couldn't read the result)", ""],
  ["^점검 스크립트가 실행되지 않음\\(결과 없음\\)$", "The check script didn't run (no output)", ""],
  ["^점검 스크립트가 실행되지 않음\\(종료 코드 (-?\\d+)\\)$", "The check script didn't run (exit code $1)", ""],
  ["^(\\d+(?:\\.\\d+)?)시간 뒤$", "after $1 hr", ""],
  ["^(\\d+)분 뒤$", "after $1 min", ""],
  ["^사용 시간 (\\d+)~(\\d+)시 — 그 밖엔 저절로 다시 시작할 수 있음$", "Active hours $1:00–$2:00 — may restart on its own outside them", ""],
  ["온도 모름", "temp unknown", ""],
  [" · 수명 (\\d+)% 남음 · 경고 온도 넘은 시간 (\\d+)분$", " · $1% life left · $2 min above warning temp", ""],
  ["^1대$", "1 phone", ""],
  ["^(\\d+)대$", "$1 phones", ""],
  ["^마지막 ", "Last ", ""],
  ["^확인 중 오류: ", "Error while checking: ", ""],
  ["^폰 1대에 켜짐$", "On for 1 phone", ""],
  ["^폰 (\\d+)대에 켜짐$", "On for $1 phones", ""],
  ["^확인함 ", "Confirmed ", ""],
  [" 켜짐(?=,|$)", " on", "g"],
  [" 꺼짐(?=,|$)", " off", "g"],
];
export function valueEn(s) {
  if (s == null) return s;
  s = String(s);
  if (VALUE_EN[s] != null) return VALUE_EN[s];
  for (const [re, to, fl] of VALUE_EN_RE) s = s.replace(new RegExp(re, fl), to);
  return s;
}
export const pcValue = (s) => (pcLang === "ko" ? s : pcLang === "ja" ? (jaOf(s) ?? valueEn(s)) : valueEn(s));

// 점검 항목 이름(hb checks)
export const CHECK_NAME_EN = {
  sleep_ac: "Sleep when plugged in", screen_ac: "Turn off screen", hibernate_ac: "Hibernate", wifi_power: "Wi-Fi adapter power saving", wired: "Wired LAN", headless: "Running without a monitor", ssd_health: "SSD temperature & life",
  auto_logon: "Automatic sign-in", claude_startup: "Claude app at startup", update_hours: "Windows Update auto-restart", bios: "Power on after outage (BIOS)",
  rc_new_sessions: "Remote Control for new sessions", rc_awake: "Stay reachable for Remote Control", phone_keys: "Phones with a remote action key",
  usage_login: "Connect Claude usage", rc_serve: "Open new sessions on this PC from your phone", rc_server: "Claude remote server", agent_task: "Agent auto-start", relay: "Relay server connection", hooks: "Claude session status (hooks)", ps_failed: "Check script",
};
