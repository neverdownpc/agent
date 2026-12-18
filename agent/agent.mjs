// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// Homebase agent — PC에서 상시 도는 본체.
// 하는 일: ① 5초마다 상태 잼(collector.ps1) ② 1분마다 윈도 사건 모음(events.ps1)
// ③ 30초마다 AI 앱 상태(Claude 앱·Claude Code 세션·리모트 컨트롤) ④ Claude Code 훅 받기
// ⑤ 127.0.0.1 전용 API(커넥터·화면이 읽음) ⑥ 중계 서버가 설정돼 있으면 서버가 알려 준 간격(15초·60초)으로 보냄.
// 의존 패키지 없음(Node 내장만).
import { claudeDataRoot } from "./claude-paths.mjs";
import { readSchedules, schedEvents, readCrons } from "./sched.mjs";
import { enableMeter, disableMeter, meterInstalled, meterCommand, meterIsCommand, CLAUDE_SETTINGS, readUsage, noteUsage, etaOf, runsBetween, fetchCliUsage, readCliState, cliLogoutIfOurs, usageLoginCheck } from "./usage.mjs";
import { readWol, readWakeTimers, sendMagic, wakeTimes, registerWakeTask, removeWakeTask, wakeTaskExists, wokeAt } from "./wake.mjs";
import { pcLang, K } from "./i18n.mjs";
import http from "node:http";
import { spawn, execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { createRollup, addHeld } from "./rollup.mjs";
import { analyze as wasteAnalyze, cpuWattSlope, ramEpisodeStep, ssdStreakStep, tuneAfterNone, WASTE, codeProcIndex, procForSession, tidyPrefs, tidyDue, applyTidyPref, TIDY_PREF_RE, TIDY, browserMem, markSig, KIND_CODES } from "./waste.mjs";
import { MC, MC_PREF_RE, MC_MODES, mcPrefs, applyMcPref, lowStep as mcLowStep, mcPick, mcGate, mcRegret, kindTally } from "./memclose.mjs"; // 메모리가 모자라면 고른 종류 닫기
import { startRcServers } from "./rc-server.mjs";
import { runChecks, runWifiPowerFix } from "./checks.mjs";
import { readAppSessions, sessionMovedOn, sessionInfo, findInstallSession, helperInfo, sessionSig, helperAsks, projectDirs, finishedSessions, archivedCount, archivedSet, busySessionDirs, appCliIds } from "./sessions.mjs";
import { DPICK_LIST, DPICK_RE, parseDiskPick, buildDiskPick, checkDiskPick, dpickGate, dpickDone, dpickResult, projectsFrom, inWorker } from "./diskpick.mjs"; // 폰 앱에서 디스크 골라 정리하기
import { readAppLife, relaunchStep, readRcYield, yieldedSince } from "./app-life.mjs";
import { loginStage, loginBackBy, LOGIN_GRACE_MS, memStep, topGroup } from "./login-mem.mjs";
import { diskStep, diskKeep } from "./disk.mjs";
import { notePing, pingsForRelay } from "./progs.mjs";
import { laTick, laForRelay, laLoad, laSave } from "./localai.mjs";
import { claudeLimitUntil, limitHold } from "./limitwait.mjs";
import { codexInstalled, readCodexRaw, codexSessions, codexSched, codexLimit, codexEvents, codexRemote, CODEX_ASK, codexQueueArgs, CODEX_APP_ID, CODEX_EXE_RE } from "./codex.mjs"; // Codex(윈도) 지켜보기(2026-11-26)
import { createPhoneKeys, SIGNED_ACTIONS, SAFE_WHEN_REMOTE_OFF } from "./phonekeys.mjs";
import { createChain } from "./chain.mjs";
import { createRelayLoop, withTimeout, relayStale, restartAllowed, busyFlag } from "./relayloop.mjs";
import { createDataKey, isTag } from "./datakey.mjs";
import { createHealDays, evStableId } from "./healdays.mjs"; // 「살린 것」 날짜별 숫자 · 사건 고정 번호
import { sealBody } from "./seal.mjs";
import { winsecStep, loadWinsec, saveWinsec, WS_STOP_MSG } from "./winsec.mjs"; // 윈도 보안 확인과 멈춤(2026-11-26)
import { wuStep, readWu, loadWu, saveWu, WU_EVERY_MS } from "./wurestart.mjs"; // 윈도 업데이트 다시 시작 기다림(읽기만)
import { markPowerStops, powerBoot } from "./powerstop.mjs"; // PC·앱이 다시 켜진 뒤 멈춘 세션(처음엔 정전만 — 2026-11-27 넓힘)
import { autoPrefs, applyAutoPref, isAutoPref, AUTO_SCH_RE, rcRetryOk, autoGate, autoNote, loadAutoMem, saveAutoMem, idleMs, userBusy, newlyBad, askCodeOf, askText, nowOf } from "./auto.mjs"; // 저절로 살리기
import { findClaudeExe, liveSessionName, sessionLive, asleepStep, isAsleep, helperGate, helperLiveFor, WAKE, sendToSession, addPending, markPending, takeDone, saveTidyLeft } from "./peer.mjs"; // 도우미 세션에 부탁 넣기
import { checkUpdate, missingImports } from "./updater.mjs";
import { qrLines } from "./qr.mjs";
import { createPasskeys, passkeyChallengeText, PK_ACTIONS } from "./passkeys.mjs";
import { dpUnprotect, sealRelay } from "./dpapi.mjs";
import { holdPort } from "./single.mjs"; // 한 PC에 에이전트 하나만 — 보내기 전에 포트부터
import { detectStore, migrateFromWeb, writeHbCmd, syncFile, storeMeterCommand, registerWatchdog, aliasPath, newLinkNonce, linkPageUrl, openUrl, readStartupState, LINK_RELAYS } from "./store.mjs"; // Microsoft Store판(2026-11-27)
import { agyInstalled, readAgyRaw, agySessions, agySched, agyEvents, agyDownEvent, AGY_EXE_RE } from "./antigravity.mjs"; // Antigravity CLI(agy) 지켜보기 — 보기만
import { readClaudePlan, codexUsageOf } from "./plans.mjs"; // AI 플랜·Codex 사용량(2026-11-26)
import { makeLine as appLine, appendLine as appAppend, APPHIST, readLines as appRead, summarize as appSum, appsReport } from "./apphist.mjs"; // 프로그램별 사용 기록(이 PC 안에만 30일 — hb apps)
import { listWork, workReport } from "./worktimes.mjs"; // 세션·대화 시각(hb sessions · base_sessions)
import { runChat, convStore, dayCounter, chatDir, chatAad, cleanQuestion } from "./chat.mjs"; // 앱 안에서 PC와 이야기하기(기본 끔)
import { createSentStore, localAuthOk, sentView } from "./sent.mjs";
import { readRcLog, rcServeNow, rcOfflineEvents, markPcWaits, pcWaitEvents } from "./rc-log.mjs"; // 폰 연결 끊김 · PC 확인 창 멈춤(Remote Control 기록의 상태 줄만)
import { WPICK_LIST, WPICK_RE, parsePick, buildPick, checkPick, pickGate, pickDone, pickMsg, pickProgress, aiBlock } from "./wpick.mjs"; // 폰 앱에서 골라 정리하기 // 방금 보낸 것 보기(hb sent — 2026-11-27)

const HERE = path.dirname(fileURLToPath(import.meta.url));
// 설정·기록은 사용자 폴더의 .homebase에 둡니다(AppData 아님). Claude 데스크톱 앱은 스토어(MSIX) 앱이라
// 그 안에서 실행된 커넥터·훅이 AppData에 쓰고 읽는 것은 패키지 전용 사본으로 옮겨져, 밖에서 도는
// 에이전트와 서로 다른 파일(토큰)을 보게 됩니다(2026-11-21 401로 확인).
const DATA = process.env.HOMEBASE_DATA || path.join(os.homedir(), ".homebase");
fs.mkdirSync(DATA, { recursive: true });
const CONFIG_PATH = path.join(DATA, "config.json");
const EVENTS_PATH = path.join(DATA, "events.jsonl");
const LOG_PATH = path.join(DATA, "agent.log");
// Microsoft Store판(MSIX): 실행기(neverdownpc.exe)가 NDPC_STORE=1을 넣음. 업데이트는 스토어로만(정책 10.2.2),
// 밖에 적는 명령은 별칭으로, 웹 설치판이 있던 PC면 옛 작업·옛 프로그램만 치움(연결·기록 그대로) — 옛 판이 47800을 비우게 listen 전에
const STORE = detectStore(HERE);
if (STORE.store) { try { migrateFromWeb(DATA, { log }); } catch (e) { log("store: move from the web install failed", String(e).slice(0, 160)); } }
const VERSION = "0.11.67"; // 0.11.67: 서버가 열쇠 복제로 멈춘 동안 1분마다 다시 물음(폰에서 다시 이으면 1분 안에 소식 — 전엔 10분) · 0.11.66: 에이전트는 한 PC에 하나만 — 포트를 잡은 뒤에만 시계·세션 보기·서버 보내기를 시작(못 잡으면 아무것도 안 보내고 끝남 — 두 에이전트가 같은 이어 가는 값을 써서 서버가 열쇠 복제로 멈추던 일) · 지킴이는 에이전트 프로세스가 살아 있으면 두 번째를 띄우지 않고, PC가 막 깨어났으면 더 기다림 · 세 번 연속 먹통이면 그 에이전트를 끝내고 새로 · 0.11.65: 윈도 보안이 행동 감지를 이미 지웠는데(처리 성공) 실행 중 표시가 남아 계속 「위협」으로 보던 것 고침 · 0.11.64: 다시 점검을 점검이 도는 중에 눌러도 그 뒤 새로 읽은 값을 보냄 · 0.11.63: 폰 연결 끊김 알림 두 개 — PC 전체 Remote Control이 10분 넘게 끊김(rc_offline·rc_online) · PC 화면 확인 창을 5분 넘게 기다리는 세션(pcWait · pc_prompt_wait) · 0.11.62: 새 판이 부르는 같은 폴더 파일이 빠졌으면 자동 업데이트를 적용하지 않고, 코드가 바뀌어도 다시 켜지 않음(지금 것이 계속 돎) · 0.11.61: 0.11.61: Antigravity CLI(agy) 지켜보기 — 켜짐·대화(파일 이름·시각만)·예약 작업(자동화) 놓침 · 사건 ag_app_down · sched_missed(app antigravity) · 0.11.60: 0.11.60: ChatGPT 한도(걸린·풀리는 시각)를 서버로 보내는 소식에도 실음 · 0.11.59: ChatGPT 한도를 7일 창 밖에서도 기억(걸린·풀리는 시각) · ChatGPT 예약 작업은 대화에 새 차례가 있어야 「돌았음」(아니면 한도로 못 함·돌았는지 모름) · 바로 하기 「이미 하는 중」은 진행으로 · 도우미가 Claude의 허락을 기다리면 실패로 안 셈(perm) · 0.11.58: 바로 묻기 질문 표 넓힘 — 앱 카드 질문(주간 요약 wk_<월요일 날짜> · 메모리·디스크 · 내 프로그램 · 정리 다시 묻기·보관 되돌리기)도 폰 서명 번호만 받아 PC가 글을 만들어 도우미 세션에 넣음 · 0.11.57: 살리기 바로 하기 — 폰에서 서명해 누른 6가지(now_limit·now_power·now_login·now_rc·now_sched_<작업 id>·now_rerun)를 저절로 살리기와 같은 부탁으로 도우미에게(Claude 앱을 열지 않음 · 같은 하루 한도·멈춤 · 결과 사건에 by phone) · 0.11.56: 0.11.56: PC 연결 QR 화면에 아이폰 한 줄(홈 화면 앱 안에서 한 번 더 찍기) · 0.11.55: 골라서 정리하기에서 보관하지 못한 세션을 PC 안 tidy-left.json에(24시간) · hb tidy-left(제목·폴더·지금 보관됐는지) — 도우미가 한 번 묻고 보관 · Claude가 보관을 막으면 돌아가는 길 없이 직접 보관 안내 · 0.11.54: 0.11.54: 잠든 도우미 — 저절로 살리기가 기다리는 사건을 실패 대신 「기다림」(auto_done wait)으로 · 폰에서 새 도우미를 막 연 1분 사이엔 보내지 않고 기다렸다가 깨어나면 다시 · 도우미 스킬이 「도우미 깨우기」 한 줄엔 정해 둔 답만 · 0.11.53: 다시 켜진 뒤 도우미 세션이 꺼져 있으면 저절로 살리기(Remote Control 복구·이어서 하기·예약 작업·로그인)를 실패로 세지 않고 기다림 · 폰엔 조치마다 한 번 알림 · 도우미가 깨어나면 그날 셈을 비우고 바로 다시 · 0.11.52: 골라서 정리하기 2판 — 줄마다 결과(목록 번호 ok·no·sk)·정리 전·후 남은 메모리 · 하는 동안 진행(실제 보관된 세션 3초마다) · 정리 결과에 2분 뒤 다시 잰 남은 메모리(availLater) · 0.11.51: 골라서 정리하기 — 도우미 세션이 꺼져 세션 보관을 못 맡긴 것은 「연속 실패」로 안 셈(전엔 두 번이면 그날 정리가 통째로 멈췄음) · 옛 판이 남긴 실패 셈은 비움 · 0.11.50: 잠든 도우미 — 꺼진 도우미 세션엔 보내지 않고 바로 실패(번호로 깨우는 헛길 없앰) · 두 번 연달아 꺼져 있으면 지금 상태 「잠듦」 · 골라서 정리하기는 도우미에게 넣은 결과를 기다린 뒤 보고(못 넣었으면 s=0 h=0) · 도우미 전달 연속 실패를 셈(hb status) · 0.11.49: 디스크 천천히 참(512GB 이하 · 14일 추세로 30일 안) · 외장 드라이브는 알림 없음 · 하루 기록 · 폰 앱에서 디스크 골라 정리하기(disk_pick_list · disk_pick — 폰 서명 · 목록은 자료 열쇠로 잠가 보냄 · 오래된 대화 기록 압축 보관 · 다시 생기는 것만 지우기 · 하루 5번) · hb disk-restore · 0.11.48: 윈도 업데이트 다시 시작 기다림 읽기(예·켜진 시각·사용 시간만) · 0.11.47: 디스크 꽉 참 알림(빠르게 참 · 곧 멈춤 — 드라이브 문자·숫자만) · hb disk · 0.11.46: 0.11.46: ChatGPT 도우미 부탁 문구 「메모리 부족 확인해 줘」(옛 「AI 작업 자리 확인해 줘」도 알아들음) · 도우미 스킬 같은 말 · 0.11.45: 골라 정리하기 — 목록에 「다른 프로그램」(홈 카드와 같은 셈 · 안내만) · 목록을 바로 만듦(30초 기다림 없앰) · 0.11.44: 폰 앱에서 골라 정리하기(waste_pick_list · waste_pick — 폰 서명 · 목록은 자료 열쇠로 잠가 보냄 · 고른 번호만 정중히 닫기·세션 보관 · 하루 10번 · 연속 두 번 못 하면 그날 멈춤) · 0.11.43: 주기 일 깃발(사용량·앱 안 대화·윈도 보안·도우미 넣기·Codex 읽기·메모리 닫기·ramtop·깨우기)이 끝 소식 없이 걸려도 스스로 풀림 · 점검도 5분 넘으면 다시 · hb restart(강제 종료 없이 정리하고 다시 켜짐) · 0.11.42: 서버로 소식 보내기가 조용히 멈추던 일 — 보내는 차례를 relayloop.mjs가 지킴(준비 중 예외·끝나지 않는 차례에도 다음 차례 · 2분 넘게 걸리면 풀고 새로 · 폰 열쇠 확인에 시간 한도) · 지킴이가 「대답은 하는데 서버 대답이 6분 넘게 없음」이면 인터넷 확인 뒤 에이전트를 다시 켬(하루 3번) · 0.11.41: 「살린 것」 — PC 사건 기록으로 날짜별 종류별 개수를 보내 서버 합계를 맞춤 · 사건마다 고정 번호(같은 사건을 두 번 세지 않게) · 0.11.40: 앱 안 대화 — PC의 Claude 로그인이 풀리면 오류 종류 login으로 알림 · 0.11.39: 앱 안 대화 — 질문마다 Claude를 새로 띄우고 같은 대화의 최근 몇 차례 글만 넘김(이 PC 안 chat/log에 7일) · 0.11.38: 앱 안 대화 — 긴 대화에서도 지금 고른 기간·답 모양을 차례마다 다시 알림 · 사건 기록 도구에 끝 시각·실제 종류 이름·잦은 기록 빼기·없는 종류면 있는 종류 안내 · 상태에 NeverDownPC 판 · 0.11.37: 앱 안 대화 — 폰이 이 PC를 보는 동안 2초마다 가벼운 확인으로 보낸 말을 바로 가져감 · 0.11.36: 앱 안 대화 — 목록 줄을 「주제: …」로 시작하고 줄마다 핵심 하나를 굵게 · 0.11.35: 앱 안 대화를 도우미 세션에서 이어 하기 — hb chat-log(이 PC가 만든 대화의 사람 말·답 글만 · 7일) · 조치 부탁은 「도우미에게 넘길 일」 표시 · 도구 한도로 덜 끝난 답 표시 · 0.11.34: 앱 안 대화 — 다음 질문을 그 답에 맞춘 2개(한 줄에 맞게)로 · 0.11.33: 앱 안 대화 — 다음 질문을 15자 안팎 짧은 물음 2~3개로 · 0.11.32: 앱 안 대화 — 웹 검색만 열기(페이지 열기 없음 · 검색어에 기록 속 이름 안 넣게 · 답 하나에 2번 · 몇 번 했는지와 사이트 이름을 답과 함께) · 0.11.31: 앱 안 대화 — 다음 질문을 그 답에 맞춘 3개로(빼먹지 않게) · 0.11.30: 앱 안 대화로 점검표 안내 — 설명서 도구가 항목별 하는 법 표도 읽음(항목 이름을 먼저 찾음) · 0.11.28: 앱 안 대화 — NeverDownPC 자신의 기록(업데이트·패스키·설정 바꿈)은 수상하다고 하지 않게 · 0.11.27: 앱 안 대화 — 읽는 기록 진행 알림(도구 이름만) · 설명서 찾기 도구(base_manual) · 답 모양 틀(결론·근거·할 수 있는 것·다음 질문) · 주제 필터 · 0.11.26:앱 안에서 PC와 이야기하기(기본 끔 — 읽기만 하는 Claude Code · 잠근 말·답) · hb sessions(세션·대화 시각) · 0.11.25: hb apps — 겹침 줄에서 같은 이름 프로그램(Claude 앱·Claude Code의 claude.exe)에 묶음 이름 · 0.11.24: 프로그램별 사용 기록(apphist.jsonl — 이 PC 안에만 30일 · 5분마다 묶음별 합계·많이 쓴 프로그램 · hb apps · 서버로 안 보냄) · 0.11.23: ChatGPT 대화 승인 방식이 일부만 보이던 것 — 긴 경로 모양(\?\C:)으로 적힌 기록 · 보관한 대화 · 아주 긴 차례도 읽음 · 0.11.22: 도우미 세션(지금 것·바뀌기 전 옛 것 — 첫 말이 도우미 표시)은 Remote Control 끊김(앱 다시 켜짐·메모리로 재움)으로 안 셈 · 0.11.21: 메모리가 모자라면 고른 종류 닫기(mem_close — 기본 끔 · 폰 서명 · 서버 스위치 shadow·live·off · 잘못 닫으면 그 종류 멈춤) · ChatGPT 대화가 남긴 프로그램 찾기(어느 AI 꼬리표 · 대화 작업 폴더) · 정리 목록 종류별 숫자 · 0.11.20: 주석·설명서 정리 · 파일 머리말 Apache-2.0(PC 프로그램 공개 — 코드 동작은 0.11.19와 같음) · 0.11.19: PC 다시 시작도 PC가 고정한 패스키로 직접 확인(직접 보낼 때·AI 요청 승인 때 · 모르는 패스키면 바로 한 번 다시 맞춤) · 0.11.18: 한도 뒤 세션 살리기(3일 넘은 한도 세션 · 한도 중 도우미 조치 기다림 · 풀리면 셈 비움 · 다시 켜짐 24시간 · 풀리기 ±30분 잠들지 않게 · attached면 끊김 아님) · Codex 승인 훅은 도구 종류만 · 사건에 대화 번호 없음 · 0.11.17: 기록이 조용한 미완료 차례를 멈춤 경고 대신 진행 중 안내로 표시 · 0.11.16: Codex PermissionRequest 즉시 감지·승인 알림·승인 대기 세션 표시 // 0.11.15: ChatGPT만 쓰는 PC 짝 맞추기 1단계 — 예약 작업 전에 깨우기가 ChatGPT 예약 작업도 · Claude 없는 PC엔 사용량 보기(Claude 설정 파일)를 켜지 않음 · 점검표 rc_server도 「해당 없음」 · 0.11.14: Claude 앱이 없는 PC는 claudeApp을 안 보내고 다시 켜지 않음 · 0.11.13: 「QR 한 번」 설치·연결 — 토큰 없이 설치한 PC는 화면에 연결 QR(127.0.0.1/adopt) · hb adopt · 0.11.12: 질문 단추(wrap_up ask)로 끝난 차례도 「대답 기다림」(앱이 completed로 적어도) · 0.11.11: Microsoft Store판 준비(스토어판이면 자체 업데이트 끔 · 별칭 · 웹 설치판에서 옮기기 · 지킴이 작업 · 첫 연결 — 웹 설치판엔 깨우기 작업이 NeverDownPC가 없으면 스스로 지워지는 것만) · 0.11.10: 강제로 닫기는 한 번 더 묻고(정중한 닫기 실패한 「남은 것」만 · --force · 닫기 직전 다시 확인) · 0.11.9: 메모리 정리 2단계(그림자 판단 · 보호 12가지 · hb waste-keep/skip · 정중한 닫기만 · 후회 · 안전 신호 개수) · 0.11.8: 알림 고치기(D1 대화 기록에만 적힌 줄 건너뛰기 · resumedBy · hb limit-stalled · claude_limit) · 0.11.7: 메모리 정리 · 수시 정리 · 끝난 세션 저절로 보관(claude_tidy — 기본 끔) · 정리 결과 tidy · 0.11.6: hb sent — 폴더 없는 프로그램 이름(codex.exe 등)은 경로 모양으로 세지 않고 따로 한 줄(2026-11-27 이 PC에서 확인) · 0.11.5: 방금 보낸 것 보기(hb sent — 마지막 소식 본문을 메모리에만, 127.0.0.1 /api/sent, 보안 값 가림 · 2026-11-27) · 0.11.4: VBScript 없이 띄우기 — 예약 작업 3개(에이전트·지킴이·깨우기)를 wscript + .vbs 대신 conhost --headless로, 옛 설치는 켤 때 install.ps1 -Migrate로 옮김(2026-11-27) · 0.11.3: 잠금 켠 PC — 예약 작업으로 돈 Claude 세션의 작업 id(sessions[].task)도 표식으로(2026-11-26 실제 저장소 확인) · 0.11.2: 윈도 보안 확인과 멈춤(winsec.ps1·winsec.mjs — 위협이면 원격 조치·새 폰 연결·저절로 살리기·도우미 넣기 멈춤, 2026-11-26) · 0.11.1: 서버도 못 읽게 2단계 — 이름 잠그기(seal.mjs · pref_seal_on/off · 표식 비밀도 감싸 넘김, 2026-11-26) · 0.11.0: 서버도 못 읽게 1단계 — 자료 열쇠(datakey.json · 자격 있는 폰에 감싸 넘기기 · 폰 지우면 새 판, 2026-11-26) · 0.10.27: 열쇠 복제 알아채기(이어 가는 값 chain.json — 2026-11-26) · 0.10.26: 도우미 스킬 머리글 model·effort · /homebase 직접 부름 알아채기(2026-11-26)n

function log(...a) {
  const line = `${new Date().toISOString()} ${a.map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join(" ")}\n`;
  try {
    if (fs.existsSync(LOG_PATH) && fs.statSync(LOG_PATH).size > 2_000_000) fs.renameSync(LOG_PATH, LOG_PATH + ".1");
    fs.appendFileSync(LOG_PATH, line);
  } catch {}
}

// ── 설정 ─────────────────────────────────────────
function loadConfig() {
  let c = {}, unreadable = false;
  // BOM(PowerShell이 쓴 파일)도 읽음 · 있는데 못 읽으면 덮어쓰지 않음(중계 연결 정보를 잃지 않게)
  if (fs.existsSync(CONFIG_PATH)) { try { c = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8").replace(/^﻿/, "")); } catch (e) { unreadable = true; console.error("config.json을 읽지 못함 — 기본값으로 돌고 파일은 그대로 둠:", String(e.message || e).slice(0, 120)); } }
  const def = {
    port: 47800,
    token: crypto.randomBytes(24).toString("base64url"),
    deviceName: os.hostname(),
    sampleSeconds: 5,
    heal: { relaunchClaudeApp: true, claudeAppId: "Claude_pzs8sxrjxfjjc!Claude" },
    relay: { url: "", deviceToken: "" },
    // Claude 원격 서버(폰에서 이 PC에 새 세션 열기) — 로그인·처음 한 번 실행 뒤 enabled를 true로
    rcServer: { enabled: false, permissionMode: "", folders: [] }, // 폴더는 사람마다 다름 — 설정 파일에서
  };
  const merged = { ...def, ...c, heal: { ...def.heal, ...(c.heal || {}) }, relay: { ...def.relay, ...(c.relay || {}) }, rcServer: { ...def.rcServer, ...(c.rcServer || {}) } };
  if (!unreadable && JSON.stringify(merged) !== JSON.stringify(c)) fs.writeFileSync(CONFIG_PATH, JSON.stringify(merged, null, 2));
  return merged;
}
const config = loadConfig();
const meterCmd = () => (STORE.store ? storeMeterCommand() : meterCommand(process.execPath, HERE)); // 스토어판은 판이 안 바뀌는 별칭
// 중계 연결 열쇠(DPAPI, 보안 점검 2026-11-23): 파일엔 이 윈도 사용자만 풀 수 있게 감싼 값(deviceTokenDp)만 — 메모리에서만 풂
const dpCache = {};
if (config.relay?.deviceTokenDp && !config.relay.deviceToken) {
  const t = dpUnprotect(config.relay.deviceTokenDp);
  if (t) { config.relay.deviceToken = t; dpCache.tok = t; dpCache.w = config.relay.deviceTokenDp; }
  else log("relay token unwrap failed (DPAPI) — re-link this PC from the phone app if it stays disconnected");
} else if (config.relay?.deviceToken && !config.relay.deviceTokenDp) {
  saveConfig(); // 옛 원문 → 감싼 값으로 옮김(감싸기에 실패하면 그대로 둠)
  log(dpCache.w ? "relay token wrapped (DPAPI)" : "relay token kept as is (DPAPI not available)");
}
// ── 한 PC에 에이전트 하나만: 중계 서버로 무엇이든 보내기 전에 127.0.0.1 포트부터 잡음 ──
// 같은 연결 열쇠·이어 가는 값으로 두 에이전트가 소식을 보내면 서버가 「열쇠 복제」로 PC를 멈춤. 지킴이·다시 켜기가 띄운 새 판이
// 옛 판이 자리를 비우기를 기다리는 동안에도 아무것도 하지 않게, 이 아래 모든 일(시계·세션 보기·보내기)은 포트를 잡은 뒤에만 시작해요.
// 못 잡으면(다른 에이전트가 돎) 아무것도 보내지 않고 끝남 — 다른 판이 대답하면 0(할 일 없음), 대답이 없으면 1(실행기·예약 작업이 나중에 다시)
const linkedNow = () => !!(config.relay?.url && config.relay?.deviceToken);
// 연결 화면(아직 연결 안 됨) 또는 폰 앱(연결됨)을 PC 브라우저로 — 시작 메뉴에서 다시 눌렀을 때(force) 또는 연결 안 된 채 켜졌을 때(12시간에 한 번)
function storeOpenPage(force = false) {
  const mark = path.join(DATA, "link-page-at.txt");
  let last = 0; try { last = Number(fs.readFileSync(mark, "utf8")) || 0; } catch {}
  const relay = LINK_RELAYS.includes(String(config.relay?.url || "").replace(/\/$/, "")) ? config.relay.url.replace(/\/$/, "") : LINK_RELAYS[0];
  if (linkedNow()) { if (force) openUrl(relay + "/app/"); return; }
  if (!force && Date.now() - last < 12 * 3600e3) return;
  try { fs.writeFileSync(mark, String(Date.now())); } catch {}
  openUrl(linkPageUrl(relay, newLinkNonce(DATA)));
}
const server = http.createServer();
const held = await holdPort(server, config.port, {
  tries: Math.max(1, Math.min(60, Number(process.env.HOMEBASE_LISTEN_TRIES) || 30)),
  quickIfOther: STORE.store,
  otherAnswers: () => fetch(`http://127.0.0.1:${config.port}/health`, { signal: AbortSignal.timeout(3000) }).then((r) => r.ok, () => false),
});
if (!held.ok) {
  if (held.why === "busy" && held.other && STORE.store) { storeOpenPage(true); log("store: another copy already runs — opened the app page"); process.exit(0); }
  log(held.why === "busy" ? `another copy holds 127.0.0.1:${config.port} (${held.other ? "it answers" : "it does not answer"}) — exiting without sending anything` : "server error " + held.code);
  process.exit(held.why === "busy" && held.other ? 0 : 1);
}
server.on("error", (e) => log("server error", String(e.message || e)));
log(`homebase agent ${VERSION} on 127.0.0.1:${config.port}${STORE.store ? " (store " + STORE.version + ")" : ""}`);
const startedAt = new Date().toISOString();
const rollup = createRollup(DATA);

// ── 상태 잼 ──────────────────────────────────────
const samples = []; // 최근 1시간
let sysInfo = null;
let lastSampleAt = 0;
function startCollector() {
  const ps = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "collector.ps1"), "-Interval", String(config.sampleSeconds)], { windowsHide: true });
  let buf = "";
  ps.stdout.setEncoding("utf8");
  ps.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        const o = JSON.parse(line);
        if (o.hello) { sysInfo = o; continue; }
        if (o.error) { log("collector error", o.error); continue; }
        if (isPaused()) { lastSampleAt = Date.now(); continue; } // 폰에서 「측정 잠시 멈춤」
        if (o.nvme) { try { noteNvme(o.nvme); } catch (e) { log("nvme", String(e).slice(0, 80)); } delete o.nvme; } // SSD 건강 기록(1분마다, 관리자 권한 없이) — o.ssdTemp는 수집기가 넣음
        samples.push(o);
        rollup.add(o);
        maybeRamTop(o);
        try { noteMem(o); } catch {}
        try { noteDisk(o); } catch (e) { log("disk", String(e).slice(0, 80)); }
        try { noteWasteSample(o); } catch {}
        lastSampleAt = Date.now();
        const keep = Math.ceil(3600 / config.sampleSeconds);
        while (samples.length > keep) samples.shift();
      } catch {}
    }
  });
  ps.on("exit", (code) => {
    log("collector exited", code);
    setTimeout(startCollector, 10_000);
  });
}

// ── 사건 ─────────────────────────────────────────
let events = [];
const seen = new Set();
const healDays = createHealDays(); let healDirty = true, healRetry = 0; // 켤 때 한 번 + 살린 일이 생길 때마다 날짜별 숫자를 보냄
function evKey(e) { return `${e.t}|${e.kind}|${e.id}`; }
function classify(e) {
  if (e.kind === "net_adapter" && /^e2f|^e1|^rt640/i.test(e.detail?.provider || "") && e.id === 27) return { ...e, kind: "ethernet_unplugged" };
  return e;
}
function addEvent(e, persist = true) {
  const k = evKey(e);
  if (seen.has(k)) return false;
  seen.add(k);
  events.push(e);
  if (events.length > 2000) events = events.slice(-1500);
  if (persist) { try { fs.appendFileSync(EVENTS_PATH, JSON.stringify(e) + "\n"); } catch {} if (healDays.add(e)) healDirty = true; }
  return true;
}
function loadEvents() {
  try {
    const lines = fs.readFileSync(EVENTS_PATH, "utf8").trim().split("\n").slice(-1500);
    for (const l of lines) {
      try {
        const e = JSON.parse(l); addEvent(e, false);
        // 다시 켜질 때 이어서 읽을 자리: 이미 받은 마지막 윈도 사건(없으면 아래에서 7일 전부터)
        if (e && e.src === "windows" && typeof e.t === "string" && (!lastWinEventAt || e.t > lastWinEventAt)) lastWinEventAt = e.t;
      } catch {}
    }
  } catch {}
}
let lastWinEventAt = null;
const newSinceRelay = [];
// 윈도 사건을 읽는 범위: 처음 설치하면 지난 7일(첫 진단의 「지난 7일, 이 PC에서 있었던 일」), 그 뒤엔 마지막으로 받은 사건부터 — 오래 꺼져 있었어도 7일까지만
const EV_LOOKBACK_MS = 7 * 24 * 3600e3;
function pollEvents() {
  const floor = new Date(Date.now() - EV_LOOKBACK_MS).toISOString();
  const since = lastWinEventAt && lastWinEventAt > floor ? lastWinEventAt : floor;
  execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "events.ps1"), "-Since", since], { windowsHide: true, maxBuffer: 8 << 20, timeout: 60_000 }, (err, out) => {
    if (err) { log("events error", String(err.message || err).slice(0, 200)); return; }
    try {
      const arr = JSON.parse(out.trim() || "[]");
      for (const raw of Array.isArray(arr) ? arr : [arr]) {
        if (!raw || !raw.t) continue;
        const e = classify({ src: "windows", ...raw });
        if (addEvent(e)) newSinceRelay.push(e);
        if (!lastWinEventAt || e.t > lastWinEventAt) lastWinEventAt = e.t;
      }
    } catch (e) { log("events parse", String(e).slice(0, 200)); }
  });
}

// ── AI 앱 상태 ───────────────────────────────────
let nowSessions = []; // 살리기 바로 하기가 PC 안에서 세션을 찾는 마지막 목록
let agentsState = { checkedAt: null, claudeApp: { running: false, count: 0 }, claudeCode: { processes: 0 }, others: [], remoteControl: null };
let appMissingStreak = 0, appMissingSince = null, appRelaunchFailedAt = null;
const hookSessions = new Map(); // session_id -> 마지막 훅
const PS_PROCS = "$ErrorActionPreference='SilentlyContinue'; [Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-CimInstance Win32_Process -Filter \"Name='claude.exe' or Name='codex.exe' or Name='Cursor.exe' or Name='Code.exe' or Name='ChatGPT.exe' or Name='agy.exe'\" | Select-Object Name,ExecutablePath,ProcessId,@{n='Start';e={[int64]($_.CreationDate.ToUniversalTime() - [datetime]'1970-01-01').TotalMilliseconds}} | ConvertTo-Json -Compress";
function tailFile(p, bytes) {
  try {
    const st = fs.statSync(p);
    const fd = fs.openSync(p, "r");
    const len = Math.min(bytes, st.size);
    const b = Buffer.alloc(len);
    fs.readSync(fd, b, 0, len, st.size - len);
    fs.closeSync(fd);
    return b.toString("utf8");
  } catch { return ""; }
}
function readRemoteControl() {
  const dir = path.join(process.env.LOCALAPPDATA || "", "Claude", "logs");
  const main = tailFile(path.join(dir, "main.log"), 400_000);
  const rc = tailFile(path.join(dir, "remote-control.log"), 100_000);
  const ts = (line) => (line.match(/^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})/) || [])[1] || null;
  let bridge = null, suspend = null, resume = null;
  for (const l of main.split("\n")) { const m = l.match(/\[remote-control\] bridge_state: "(\w+)"/); if (m) bridge = { state: m[1], at: ts(l) }; }
  for (const l of rc.split("\n")) {
    if (/suspend: polling stopped/.test(l)) suspend = ts(l);
    if (/resume|state \w+ → (on|serving)/.test(l)) resume = ts(l);
  }
  if (!bridge && !suspend) return null;
  return { lastBridge: bridge, lastSuspendAt: suspend, lastResumeAt: resume, note: "Claude 앱 기록에서 읽은 값 — 앱 업데이트로 형식이 바뀌면 비어 보일 수 있음" };
}
// 승인을 2분 넘게 기다리는 세션 → 사건 하나(폰 알림 재료)
// ① 훅: Notification(승인 필요) 뒤 다음 훅이 없음 ② Claude 앱 기록: 「Emitted tool permission request <id>」 뒤에 그 id의 응답 줄이 없음
//    (②는 PC 화면에만 뜨는 승인 창도 잡음 — 11/20 폰에서 안 보이는 승인 창에 세션이 몇 시간 멈췄음)
const WAIT_ALERT_MS = 120_000;
const alertedReqs = new Set();
function checkWaits() {
  const now = Date.now();
  const emit = (detail) => { const e = { src: "homebase", t: new Date(now).toISOString(), kind: "claude_permission_wait", id: 0, detail }; if (addEvent(e)) newSinceRelay.push(e); };
  const main = tailFile(path.join(process.env.LOCALAPPDATA || "", "Claude", "logs", "main.log"), 600_000);
  // 앱 기록이 있으면 그쪽만 씀(승인 뒤 긴 도구 실행 중엔 다음 훅이 없어 훅만으로는 「아직 기다림」으로 잘못 봄)
  if (!main) {
    for (const rec of hookSessions.values()) {
      if (rec.state !== "waiting_permission" || !rec.since || rec.alertedFor === rec.since) continue;
      const ms = now - Date.parse(rec.since);
      if (ms < WAIT_ALERT_MS || ms > 30 * 60e3) continue;
      rec.alertedFor = rec.since;
      emit({ via: "hook", project: rec.project, minutes: Math.round(ms / 60000) });
    }
      return;
  }
  const open = new Map();
  for (const l of main.split("\n")) {
    let m = l.match(/^(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2}:\d{2}) .*Emitted tool permission request ([0-9a-f-]{36}) for (\S+)(?: in session (local_[\w-]+))?/);
    if (m) { open.set(m[3], { at: Date.parse(`${m[1]}T${m[2]}`), tool: m[4], session: m[5] || null }); continue; } // 앱 기록 시각은 이 PC의 지역 시간
    m = l.match(/(?:requestId=|permission response for )([0-9a-f-]{36})/);
    if (m) open.delete(m[1]);
  }
  // 세션별로 아직 열려 있는 승인 요청(세션 목록의 「승인 대기」에 씀) — 그 뒤 세션이 다른 일을 했거나 보관됐으면 처리된 것으로 봄
  openReqBySession = new Map();
  for (const [, r] of open) {
    if (!r.session || now - r.at > 6 * 3600e3) continue;
    if (sessionMovedOn(r.session, r.at)) { r.movedOn = true; continue; }
    if (!openReqBySession.has(r.session) || openReqBySession.get(r.session) > r.at) openReqBySession.set(r.session, r.at);
  }
  for (const [id, r] of open) {
    if (alertedReqs.has(id) || r.movedOn) continue;
    const ms = now - r.at;
    if (!(ms >= WAIT_ALERT_MS && ms <= 30 * 60e3)) continue;
    alertedReqs.add(id);
    const si = r.session ? sessionInfo(r.session) : null;
    emit({ via: "app", tool: relayTool(r.tool), minutes: Math.round(ms / 60000), ...(si?.project ? { project: si.project } : {}), ...(si?.link ? { link: si.link } : {}) });
  }
  if (alertedReqs.size > 500) alertedReqs.clear();
}
let openReqBySession = new Map();
// 「Claude와 점검 끝내기」가 이어질 세션: 설치를 진행한 그 세션(한 번 찾으면 설정에 기억)
// NeverDownPC 도우미 세션: 기억한 세션을 보관(지움)했으면 잊고, 앱이 새로 연 도우미 세션(첫 말 표시)이 더 새것이면 그걸로 바꿈
// PC에서 지워 2분 연달아 안 보이면 잊음(helperGone) · 메모리 부족으로 재워져 폰 연결이 안 돌아왔으면 「잠듦」(helperState asleep)
let helperCheckedAt = 0, helperCache = null, helperMiss = 0, helperLocal = null, helperStateNow = null, helperOffN = 0; // helperOffN: 도우미 세션이 꺼져 있던 연속 횟수(1분마다)
function helperLink() {
  if (helperCheckedAt && Date.now() - helperCheckedAt < 60e3) return helperCache; // 1분마다 다시 봄
  helperCheckedAt = Date.now();
  const prev = config.helperLink || null;
  let l = prev, cur = null;
  try {
    const h = helperInfo(l);
    cur = h.cur;
    if (l && h.cur && h.cur.archived) { log("helper session archived — forget"); l = null; config.helperGone = new Date().toISOString(); }
    if (l && !h.cur) { if (++helperMiss >= 2) { log("helper session gone — forget"); l = null; config.helperGone = new Date().toISOString(); } } else helperMiss = 0;
    if (h.marked && (!l || !h.cur || h.marked.createdAt > h.cur.createdAt) && h.marked.link !== l) { log("helper session →", h.marked.link.slice(-6)); l = h.marked.link; }
  } catch (e) { log("helper", String(e).slice(0, 120)); }
  if (!l) {
    const at = Date.parse(config.relay?.claimedAt || "");
    if (at && Date.now() - at <= 3 * 86400e3) l = findInstallSession(at);
  }
  if (l && l !== config.helperLink) delete config.helperGone; // 새 도우미가 생기면 「없어졌어요」를 지움
  if ((l || null) !== (config.helperLink || null)) { if (l) config.helperLink = l; else delete config.helperLink; saveConfig(); }
  helperCache = l;
  // 잠듦: 기억한 세션이 그대로일 때만(새 세션으로 바뀌었으면 그 세션 기준으로 다음 확인 때)
  if (!l || l !== prev) { helperLocal = null; cur = null; } else if (cur && cur.localId) helperLocal = cur.localId;
  let ry = null; try { ry = rcYield(); } catch {}
  helperOffN = helperLocal ? asleepStep(helperOffN, sessionLive(helperLocal)) : 0; // 꺼진 도우미는 화면 없는 Claude Code로 못 깨움 → 「잠듦」으로 알려 폰이 새 도우미를 열게
  helperStateNow = !l ? (config.helperGone ? "gone" : null) : cur && (yieldedSince(ry, cur.localId, cur.links) || isAsleep(helperOffN)) ? "asleep" : null;
  try { noteHelperAsks(); } catch (e) { log("helper asks", String(e).slice(0, 120)); }
  return l;
}
// 도우미에게 질문이 도착하면 사건 「helper_asked」 하나(종류·시각만) → 운영 통계 「도우미 열기 n → 도착 m」
function noteHelperAsks() {
  const since = Date.parse(config.helperAskAt || "") || Date.now() - 10 * 60e3;
  const ts = helperAsks(since);
  if (!ts.length) { if (!config.helperAskAt) { config.helperAskAt = new Date(since).toISOString(); saveConfig(); } return; }
  for (const t of ts) { const e = { src: "homebase", t: new Date(t).toISOString(), kind: "helper_asked", id: 0 }; if (addEvent(e)) newSinceRelay.push(e); }
  config.helperAskAt = new Date(ts[ts.length - 1]).toISOString(); saveConfig();
}
function rcYield() { const L = path.join(process.env.LOCALAPPDATA || "", "Claude", "logs"); return readRcYield(path.join(L, "main.log"), path.join(L, "remote-control.log")); }
// ── AI 작업 중엔 잠들지 않게: 세션이 일하거나 승인을 기다리는 동안 윈도에 「깨어 있어야 함」을 걸어 둠(awake.ps1, 관리자 권한 없음)
// 끝난 뒤 10분은 더 유지(잠깐 쉬는 사이 잠들지 않게) · 에이전트가 꺼지면 awake.ps1도 스스로 끝남
let awakeProc = null, awakeSince = null, awakeLastNeed = 0;
// 「잠들지 않게 붙잡은 시간」 세기(날짜별 분, 최근 40일 · 숫자만) — 홈 「NeverDownPC가 지킨 것」 · 주간 요약
// 한 번에 2분까지만 더함: PC가 덮개 닫기 등으로 그래도 잠들었다 깨면 잠든 시간은 안 셈
const AWAKE_DAYS_PATH = path.join(DATA, "awake-days.json");
let awakeDays = (() => { try { const j = JSON.parse(fs.readFileSync(AWAKE_DAYS_PATH, "utf8")); return j && typeof j === "object" ? j : {}; } catch { return {}; } })();
let awakeAcc = null, awakeSavedAt = 0;
function accountAwake(stop = false) {
  const now = Date.now();
  if (awakeProc && awakeAcc) addHeld(awakeDays, Math.max(awakeAcc, now - 120e3), now);
  awakeAcc = awakeProc && !stop ? now : null;
  if (stop || now - awakeSavedAt > 5 * 60e3) { awakeSavedAt = now; try { fs.writeFileSync(AWAKE_DAYS_PATH, JSON.stringify(awakeDays)); } catch {} }
}
const heldDays = () => Object.fromEntries(Object.keys(awakeDays).sort().slice(-35).map((k) => [k, Math.round(Number(awakeDays[k]) || 0)]));
// ── 예약 작업 전에 PC 깨우기(기본 끔) ──
// 켜면 「Homebase Wake」 작업 하나(사용자 범위)에 다음 예정 2분 전 시각들을 걸어 둠 · 끄면 지움 · 깨운 뒤엔 예정 시각 + 10분까지 잠들지 않게
let lastSched = [], wakeSched = [], wakePlan = [], wakeKey = null, wakeBusy = busyFlag("wakeBusy", 3 * 60e3, log), wakeTimersState = null, wolState = null;
const wokeFor = new Map(); // 작업 id → 깨운 시각
function schedHold(now = Date.now()) {
  if (config.wakeForSched !== true) return false;
  return wakeSched.some((s) => s.on && ((s.next && Date.parse(s.next) - now < 6 * 60e3 && Date.parse(s.next) > now - 60e3) || (s.last?.result === "due" && now - Date.parse(s.last.for) < 15 * 60e3)));
}
function syncWake(sched, force) {
  if (wakeBusy.on) return;
  const on = config.wakeForSched === true;
  const plan = on ? wakeTimes(sched) : [];
  const key = on ? JSON.stringify(plan.map((p) => p.at)) : "off";
  if (key === wakeKey && !force) return;
  wakeBusy.on = true;
  (on && plan.length ? registerWakeTask(plan, DATA, HERE, STORE.store ? aliasPath() : undefined) : removeWakeTask()).then((r) => {
    wakeBusy.on = false;
    if (on && plan.length && !r.ok) { log("wake task failed", r.out.slice(0, 160)); wakeKey = null; return; }
    wakePlan = on ? plan : []; wakeKey = key;
    if (on) log("wake task", plan.length ? plan.map((p) => p.at.slice(11, 16)).join(",") : "none");
  }).catch(() => { wakeBusy.on = false; });
  if (on && wakeTimersState == null) readWakeTimers().then((v) => { wakeTimersState = v; });
}
// 깨울 시각이 지나면: 그때 대기 모드가 끝났는지(윈도 기록) 보고 「깨움」 사건 · 작업에 깨운 시각 붙이기
const wakeChecked = new Set();
function noteWoke(sched) {
  const now = Date.now();
  for (const p of wakePlan) {
    const t = Date.parse(p.at);
    if (wakeChecked.has(p.at) || now - t < 4 * 60e3 || now - t > 3 * 3600e3) continue;
    wakeChecked.add(p.at);
    if (!wokeAt(p, events)) continue;
    for (const id of p.ids) wokeFor.set(id, p.at);
    const e = { src: "homebase", t: p.at, kind: "sched_woke", id: "wake@" + p.at.slice(0, 16), detail: { tasks: p.ids.slice(0, 5) } };
    if (addEvent(e)) newSinceRelay.push(e);
  }
  for (const s of sched) { const w = wokeFor.get(s.id); if (w && s.last?.for && Date.parse(s.last.for) - Date.parse(w) >= 0 && Date.parse(s.last.for) - Date.parse(w) <= 10 * 60e3) s.last.woke = w; }
}
// 다른 PC가 깨우기 준비(유선 랜카드·매직 패킷·공유기 해시) — 10분마다
// ⑧-2는 보류 — config.wol이 true일 때만 모아 보냄(기본: 모으지도 보내지도 않음)
async function refreshWol() { if (config.wol !== true) { wolState = null; return; } try { const w = await readWol(); if (w) wolState = w; } catch {} }
async function refreshWakeTimers() { try { wakeTimersState = await readWakeTimers(); } catch {} }
function updateAwake(sessions) {
  if (config.keepAwake === false) { if (awakeProc) { accountAwake(true); try { awakeProc.kill(); } catch {} awakeProc = null; } return; }
  const need = sessions.some((s) => s.state === "running" || s.state === "waiting_permission") || codexWorking() || schedHold() || limitHold(sessions); // Codex 대화가 작업 중·승인 대기일 때도 · 한도가 곧 풀려 이어서 할 세션이 있을 때도
  if (need) awakeLastNeed = Date.now();
  const want = need || Date.now() - awakeLastNeed < 10 * 60e3;
  if (want && !awakeProc) {
    const p = spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(HERE, "awake.ps1"), "-ParentPid", String(process.pid)], { windowsHide: true, stdio: "ignore" });
    awakeProc = p; awakeAcc = Date.now();
    awakeSince = new Date().toISOString();
    p.on("exit", () => { if (awakeProc === p) { accountAwake(true); awakeProc = null; } });
    log("awake: on");
  } else if (!want && awakeProc) {
    accountAwake(true);
    try { awakeProc.kill(); } catch {}
    awakeProc = null;
    log("awake: off");
  } else accountAwake();
}
// ── Claude 사용량: 터미널 Claude Code의 /usage
// 「Claude 사용량 보기」를 켰을 때만 · Claude가 일하는 동안(끝나고 10분까지) 10분마다, 쉬는 동안 1시간마다 — 쉴 땐 숫자가 안 바뀜.
// AI가 불렸으면(ai) 하루 멈춤. 로그인 안 됨(login)이면 1시간마다만 다시 봄(그 사이 로그인하면 hb usage-login이 바로 부름).
let lastClaudeWork = 0, cliUsageAt = 0, cliUsageBusy = busyFlag("cliUsageBusy", 5 * 60e3, log);
async function pollCliUsage(force = false) {
  if (config.usageMeter !== true || cliUsageBusy.on) return;
  const now = Date.now(), st = readCliState(DATA);
  const gap = st && st.why === "ai" ? 24 * 3600e3 : now - lastClaudeWork < 10 * 60e3 && !(st && st.why && st.why !== "run") ? 10 * 60e3 : 60 * 60e3;
  if (!force && now - cliUsageAt < gap) return;
  cliUsageBusy.on = true; cliUsageAt = now;
  try {
    const r = await fetchCliUsage({ dataDir: DATA });
    if (r.why && r.why !== (st && st.why)) log("usage cli: " + r.why);
    if (force) setTimeout(() => { try { pushRelay(); } catch {} }, 500);
  } catch (e) { log("usage cli error", String(e).slice(0, 120)); }
  cliUsageBusy.on = false;
}
// ── 「PC는 살았는데 세션은 죽음」: 내 세션(예약 실행 아님)이 하던 중 20분 넘게 조용하면 사건 하나(같은 멈춤엔 한 번)
function noteStopped(sessions) {
  const now = Date.now();
  for (const s of sessions) {
    if (s.scheduled || s.state !== "stopped" || !s.at || s.pcWait) continue; // PC 화면 확인 창을 기다리는 세션은 따로 알림(pc_prompt_wait)
    const at0 = s.since || s.at, quiet = now - Date.parse(at0); // D1: 진짜 마지막 활동부터
    if (quiet < 20 * 60e3 || quiet > 6 * 3600e3) continue;
    const e = { src: "homebase", t: at0, kind: "claude_session_stopped", id: String(s.session).slice(-8), detail: { ...(s.project ? { project: s.project } : {}), ...(s.link ? { link: s.link } : {}) } };
    if (addEvent(e)) newSinceRelay.push(e);
  }
}
// ── 대답 기다림: Claude가 질문하고 차례를 끝낸 뒤 30분 넘게 답이 없으면 사건 하나(같은 질문엔 한 번)
function noteAnswerWait(sessions) {
  const now = Date.now();
  for (const s of sessions) {
    if (s.scheduled || s.state !== "waiting_answer" || !s.since) continue;
    const ms = now - Date.parse(s.since);
    if (ms < 30 * 60e3 || ms > 12 * 3600e3) continue;
    const e = { src: "homebase", t: s.since, kind: "claude_answer_wait", id: String(s.session).slice(-8), detail: { minutes: Math.round(ms / 60000), ...(s.project ? { project: s.project } : {}), ...(s.link ? { link: s.link } : {}) } };
    if (addEvent(e)) newSinceRelay.push(e);
  }
}
// ── Claude 사용 한도: 한도에 걸린 세션이 생기면 한도 하나(종류+풀리는 시각)에 사건 한 번 — 「풀렸어요」 알림은 서버가 그 시각에
function noteLimit(sessions) {
  const now = Date.now(), by = new Map();
  for (const s of sessions) {
    if (s.state !== "limited" || !s.limit || !s.limit.until) continue;
    if (Date.parse(s.limit.until) < now - 12 * 3600e3) continue; // 오래전에 풀린 한도는 다시 알리지 않음
    const k = s.limit.kind + "@" + s.limit.until.slice(0, 16);
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(s);
  }
  for (const [k, list] of by) {
    const first = list.reduce((a, b) => (a.since < b.since ? a : b));
    const e = { src: "homebase", t: first.since, kind: "claude_limit", id: k, detail: { limit: list[0].limit.kind, until: list[0].limit.until, count: list.length, sched: list.filter((s) => s.scheduled).length, ...(first.project ? { project: first.project } : {}) } };
    if (addEvent(e)) { newSinceRelay.push(e); setTimeout(() => pollCliUsage(true), 2000); } // D4: 한도를 보면 /usage를 바로 다시 읽음
  }
}
// ── Claude 앱이 다시 켜짐(스스로 업데이트 포함) · 다시 켜진 뒤 5분 지나도 폰 연결이 다시 안 붙은 세션 → 사건(앱이 켜질 때마다 한 번)
function noteAppLife(life, sessions) {
  if (!life || Date.now() - life.startAt > 3 * 86400e3) return;
  const t = new Date(life.startAt).toISOString();
  const add = (e) => { if (addEvent(e)) newSinceRelay.push(e); };
  add({ src: "homebase", t, kind: "claude_app_restarted", id: 0, detail: { update: life.update ? 1 : 0, stopped: life.stoppedOnQuit.size } });
  for (const s of sessions) if (s.rcBackBy) add({ src: "homebase", t: new Date(life.startAt + 1000).toISOString(), kind: "claude_rc_back", id: String(s.session).slice(-8), detail: { by: s.rcBackBy, ...(s.project ? { project: s.project } : {}) } });
  const lost = sessions.filter((s) => s.rcLost);
  if (!lost.length || Date.now() - life.startAt < 5 * 60e3) return;
  const first = lost.find((s) => s.link) || lost[0];
  add({ src: "homebase", t, kind: "claude_rc_lost", id: 0, detail: { count: lost.length, update: life.update ? 1 : 0, ...(first.project ? { project: first.project } : {}), ...(first.link ? { link: first.link } : {}) } });
}
// 메모리가 빠듯해 Claude 앱이 폰에서 시작한 세션을 재워 폰 연결이 끊김 → 사건 claude_rc_lost(detail.mem 1) — 재운 시각마다 한 번
function noteMemLost(sessions) {
  const lost = sessions.filter((s) => s.rcLost && s.rcLostBy === "mem");
  if (!lost.length) return;
  const t = lost.map((s) => s.rcLostSince).sort().pop(), first = lost.find((s) => s.link) || lost[0];
  const e = { src: "homebase", t, kind: "claude_rc_lost", id: 0, detail: { count: lost.length, mem: 1, ...(first.project ? { project: first.project } : {}), ...(first.link ? { link: first.link } : {}) } };
  if (addEvent(e)) newSinceRelay.push(e);
}
let appLife = null;
let lastSessSig = null, watchAt = 0;
// 가벼운 세션 감시(10초): Claude 앱 세션 기록만 읽어 상태가 바뀌었으면 전체 확인(→ 바로 보냄). 전엔 확인 30초·보내기 30초가 따로라 폰에 최대 1분 늦게 보였음
function watchSessions() {
  if (lastSessSig === null || Date.now() - watchAt < 8_000) return;
  let sig; try { sig = sessionSig(sessionList()); } catch { return; }
  if (sig === lastSessSig) return;
  watchAt = Date.now(); checkAgents();
}
// 세션 목록: Claude 앱 기록에서(정확), 앱이 없으면 훅으로 받은 것
function sessionList() {
  let app = [];
  try { appLife = readAppLife(path.join(process.env.LOCALAPPDATA || "", "Claude", "logs", "main.log")); } catch { appLife = null; }
  let ry = null; try { ry = rcYield(); } catch {}
  if (!helperLocal && config.helperLink) try { const c = helperInfo(config.helperLink).cur; if (c && c.localId) helperLocal = c.localId; } catch {} // 처음 한 번 — 도우미 세션은 「Remote Control 복구」에 안 셈
  try { app = readAppSessions(openReqBySession, appLife, ry, helperLocal); } catch (e) { log("sessions", String(e).slice(0, 120)); }
  try { markPowerStops(app, events, Date.now()); } catch (e) { log("powerstop", String(e).slice(0, 120)); }
  try { markPcWaits(app, readRcLog(), Date.now()); } catch (e) { log("pcwait", String(e).slice(0, 120)); }
  if (app.length) return app;
  return [...hookSessions.values()].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 20);
}
// Claude 데스크톱 앱이 이 PC에 깔려 있나(2026-11-28 — 없는 PC를 「Claude 앱 꺼짐」으로 보고 다시 켜려 하고 「PC 다시 시작」까지 권하던 일)
// 스토어판 패키지 폴더(%LOCALAPPDATA%\Packages\<heal.claudeAppId의 앞 — Claude_pzs8sxrjxfjjc>) · 일반 설치판(%LOCALAPPDATA%\AnthropicClaude) · 앱 프로세스가 보이면 깔린 것
// 지운 뒤 남는 데이터 폴더(AppData\Roaming\Claude)는 안 봄 · 10분 기억 · 없으면 claudeApp을 안 보냄(새 값 없음 — ChatGPT가 없는 PC에서 codex를 안 보내듯)
let clInstCache = { at: 0, v: true };
function claudeAppInstalled(seen) {
  if (seen) { clInstCache = { at: Date.now(), v: true }; return true; }
  if (Date.now() - clInstCache.at < 10 * 60e3) return clInstCache.v;
  const la = process.env.LOCALAPPDATA || path.join(os.homedir(), "AppData", "Local"), fam = String(config.heal?.claudeAppId || "Claude_pzs8sxrjxfjjc!Claude").split("!")[0];
  let v = false;
  try { v = (/^[\w.-]+$/.test(fam) && fs.existsSync(path.join(la, "Packages", fam))) || fs.existsSync(path.join(la, "AnthropicClaude")); } catch { v = true; } // 모르면 깔린 것으로(지금까지처럼)
  clInstCache = { at: Date.now(), v };
  return v;
}
function checkAgents() {
  try { checkWaits(); } catch (e) { log("waits", String(e).slice(0, 120)); }
  execFile("powershell.exe", ["-NoProfile", "-Command", PS_PROCS], { windowsHide: true, timeout: 30_000 }, (err, out) => {
    let list = [];
    try { const j = JSON.parse(out.trim() || "[]"); list = Array.isArray(j) ? j : [j]; } catch {}
    const desk = list.filter((p) => /claude\.exe$/i.test(p.Name || "") && /\\WindowsApps\\Claude_|\\AnthropicClaude\\|\\app\\Claude\.exe$/i.test(p.ExecutablePath || ""));
    const code = list.filter((p) => /claude\.exe$/i.test(p.Name || "") && /\\claude-code\\/i.test(p.ExecutablePath || ""));
    const clIn = err ? true : claudeAppInstalled(desk.length > 0); // 프로세스 목록을 못 읽었으면 판단 안 함(지금까지처럼)
    const others = [];
    const cxWatched = codexInstalled(); // ChatGPT(Codex)를 지켜보는 PC면 codex.exe는 「다른 AI 도구」에서 뺌(전수조사 U5)
    for (const n of ["codex.exe", "Cursor.exe", "Code.exe"]) { if (n === "codex.exe" && cxWatched) continue; const c = list.filter((p) => (p.Name || "").toLowerCase() === n.toLowerCase()).length; if (c) others.push({ name: n, count: c }); }
    try { noteCodexApp(list, !!err); } catch (e) { log("codex", String(e).slice(0, 120)); }
    try { noteAgy(list, !!err); } catch (e) { log("agy", String(e).slice(0, 120)); }
    const sessions = sessionList();
    if (sessions.some((s) => s.state === "running" || s.state === "waiting_permission")) lastClaudeWork = Date.now();
    updateAwake(sessions);
    noteStopped(sessions);
    try { noteAnswerWait(sessions); noteAppLife(appLife, sessions); noteMemLost(sessions); noteLimit(sessions); } catch (e) { log("life", String(e).slice(0, 120)); }
    // 폰 연결 끊김: PC 전체 Remote Control 상태 · PC 화면 확인 창 멈춤 — 앱이 켜져 있을 때만 · PC 잠듦·앱이 막 다시 켜짐이면 판단 안 함
    let rcServeS = null;
    try {
      const rcP = readRcLog(), dStart = desk.length ? Math.min(...desk.map((p) => Number(p.Start) || Infinity)) : null;
      rcServeS = clIn && !err ? rcServeNow(rcP, { appRunning: desk.length > 0, appStartAt: Math.max(Number.isFinite(dStart) ? dStart : 0, appLife ? appLife.startAt : 0) || null }) : null;
      const relayOk = !!lastRelayOkAt && Date.now() - Date.parse(lastRelayOkAt) < 3 * 60e3;
      for (const e of rcOfflineEvents(rcP, rcServeS, { relayOk, had: (id) => events.some((x) => x.kind === "rc_offline" && x.id === id) }).concat(pcWaitEvents(sessions))) if (addEvent(e)) newSinceRelay.push(e);
    } catch (e) { log("rclog", String(e).slice(0, 120)); }
    // 예약 작업 감시: 작업마다 마지막 예정 시각의 결과·다음 예정(작업 id·시각·결과 종류만 — 표시 이름·내용·폴더는 안 보냄)
    let sched = [];
    try { sched = readSchedules(claudeDataRoot(), sessions, events, Date.now(), { names: config.showNames === true }); for (const e of schedEvents(sched)) if (addEvent(e)) newSinceRelay.push(e); } catch (e) { log("sched", String(e).slice(0, 120)); }
    try { const ws = codexNow && Array.isArray(codexNow.sched) ? sched.concat(codexNow.sched) : sched; noteWoke(ws); lastSched = sched; wakeSched = ws; syncWake(ws); } /* ChatGPT 예약 작업도 깨움(2026-11-28) */ catch (e) { log("wake", String(e).slice(0, 120)); }
    agentsState = {
      checkedAt: new Date().toISOString(),
      // startedAt: 데스크톱 앱 프로세스 중 가장 먼저 뜬 것 = 앱이 마지막으로 켜진 시각(앱 다시 켜기·재부팅 뒤 복구 점검이 씀)
      ...(clIn ? { claudeApp: { ...(function () { const p = readClaudePlan(); return p ? { plan: p } : {}; })(), running: desk.length > 0, count: desk.length, startedAt: desk.length ? new Date(Math.min(...desk.map((p) => Number(p.Start) || Infinity).filter(Number.isFinite).concat([Date.now()]))).toISOString() : null } } : {}), // Claude 앱이 없는 PC면 claudeApp 자체를 안 보냄(꺼짐이 아님)
      claudeCode: { processes: code.length, sessions: sessions.map((s0) => relaySession(s0, config.showNames === true)), helper: helperLink(), ...(helperStateNow ? { helperState: helperStateNow } : {}) }, // 세션 제목은 「이름 보이기」를 켰을 때만 · 모델 이름·알림 글 빼고(A-12)
      others,
      remoteControl: readRemoteControl(),
      ...(rcServeS ? { rcServe: rcServeS } : {}), // PC 전체 폰 연결 — 종류·시각·까닭 종류만
      rcServer: rcServers ? rcServers.status() : null,
      awake: awakeProc ? { on: true, since: awakeSince, days: heldDays() } : { on: false, days: heldDays() },
      sched: codexNow ? sched.concat(codexNow.sched) : sched, // Codex 예약 작업도 한 목록에(app: "codex")
      ...(agNow ? { antigravity: { running: agNow.running, ...(agNow.startedAt ? { startedAt: agNow.startedAt } : {}), ...(agNow.offSince ? { offSince: agNow.offSince } : {}), sessions: agNow.sessions, sched: agNow.sched } } : {}), // Antigravity CLI가 깔린 PC만 — 예약 작업은 이 칸 안에만(Claude·ChatGPT 목록과 안 섞음)
      ...(codexNow ? { codex: { running: codexNow.running, ...(codexNow.startedAt ? { startedAt: codexNow.startedAt } : {}), ...(codexNow.offSince ? { offSince: codexNow.offSince } : {}), ...(codexNow.rc ? { rc: codexNow.rc } : {}), ...(codexNow.helper ? { helper: true } : {}), ...(codexNow.plan ? { plan: codexNow.plan } : {}), ...(codexNow.usage ? { usage: codexNow.usage } : {}), ...(codexNow.limit ? { limit: codexNow.limit } : {}), sessions: codexNow.sessions } } : {}),
      ...(laNow ? { localai: laNow } : {}), // 로컬 AI 서버 — 한 번이라도 대답한 적 있는 PC만
    };
    // 세션 상태가 바뀌었으면 30초를 기다리지 않고 바로 보냄
    const sig = sessionSig(sessions);
    if (lastSessSig !== null && sig !== lastSessSig) { log("sessions changed — sending now"); pushSoon(); }
    lastSessSig = sig;
    const st0 = agentsState.claudeApp ? agentsState.claudeApp.startedAt : null;
    if (st0 && lastAppStart && st0 !== lastAppStart) setTimeout(() => doChecks(), 90_000);
    if (st0) lastAppStart = st0;
    // 스스로 고침: Claude 앱이 두 번 이어 안 보이면 다시 켬 · 5분 뒤 한 번 더 · 그래도 안 켜지면 「2번 실패」 사건(폰에 「PC 다시 시작할까요?」, AI가 혼자 다시 시작하지 않음)
    if (!desk.length && clIn && config.heal.relaunchClaudeApp && autoPrefs(config).on && !err) { // 깔려 있을 때만 다시 켬(없는 앱을 켜려다 「2번 실패 → PC 다시 시작」을 권하던 일)
      appMissingStreak++;
      if (appMissingStreak === 1) appMissingSince = Date.now() - 30_000;
      const step = relaunchStep(appMissingStreak);
      if (step === "relaunch") {
        log("heal: relaunch Claude app" + (appMissingStreak > 2 ? " (again)" : ""));
        spawn("explorer.exe", [`shell:AppsFolder\\${config.heal.claudeAppId}`], { detached: true, stdio: "ignore", windowsHide: true }).unref();
        if (appMissingStreak === 2) { const e = { src: "homebase", t: new Date().toISOString(), kind: "heal_relaunch_claude", id: 0, detail: null }; if (addEvent(e)) newSinceRelay.push(e); } // 「살린 것」은 첫 번째만 셈
      } else if (step === "fail") {
        log("heal: Claude app still not running after 2 relaunches");
        appRelaunchFailedAt = Date.now();
        const e = { src: "homebase", t: new Date(appRelaunchFailedAt).toISOString(), kind: "heal_relaunch_failed", id: 0, detail: { tries: 2, since: new Date(appMissingSince).toISOString() } };
        if (addEvent(e)) newSinceRelay.push(e);
        pushSoon();
      }
    } else { appMissingStreak = 0; if (desk.length || !clIn) { appMissingSince = null; appRelaunchFailedAt = null; } }
    const ca = agentsState.claudeApp;
    if (ca && appMissingSince && !desk.length) ca.downSince = new Date(appMissingSince).toISOString(); // 꺼진 시각 · 다시 켜기 2번 실패 시각(폰 홈 카드용 — 시각만)
    if (ca && appRelaunchFailedAt && !desk.length) ca.relaunchFailedAt = new Date(appRelaunchFailedAt).toISOString();
    try { const lg = noteLogin(sessions, ca ? ca.startedAt : null); if (lg && ca) ca.login = lg; } catch (e) { log("login", String(e).slice(0, 120)); }
    nowSessions = sessions;
    try { pollPending(); autoClaude(sessions, ca ? ca.login : null); watchAsk(sessions); } catch (e) { log("auto", String(e).slice(0, 120)); } // 저절로 살리기 2판 · 바로 묻기
    if (memLowNow) agentsState.memLow = memLowNow;
    if (diskNow.length) agentsState.disk = diskNow;
    if (config.myProgs === true) agentsState.progs = { pings: pingsForRelay(DATA) }; // 내 프로그램 — 켰을 때만 이름·마지막 신호 시각
  });
}

// ── 로그인 풀림 ──
// 세션 기록의 「로그인 만료(401)」로 멈춘 세션을 모아 10분 기다린 뒤 알림 → 단계(retry·trying·relaunch·retry2·login)를 폰 홈 카드에 · 살아나면 누가 살렸는지
// NeverDownPC는 로그인 열쇠·코드를 건드리지 않음 — 「다시 시도」(도우미가 그 세션에 말 보내기)·「Claude 앱 다시 켜기」는 Claude 앱이 저장된 로그인으로 스스로 다시 받게 하는 것뿐
let loginSt = null;
function noteLogin(sessions, appStartIso) {
  const now = Date.now(), appStart = Date.parse(appStartIso || "") || 0;
  const auth = sessions.filter((x) => x.auth && now - Date.parse(x.auth) < 24 * 3600e3);
  const retryAt = Math.max(0, ...sessions.map((x) => Date.parse(x._retryAt || "") || 0));
  if (!auth.length) {
    if (loginSt && loginSt.alerted && sessions.some((x) => Date.parse(x.at || "") > loginSt.lastFail)) {
      const e = { src: "homebase", t: new Date(now).toISOString(), kind: "claude_login_back", id: 0, detail: { count: loginSt.count, by: loginBackBy({ since: loginSt.since, retryAt, appStart }) } };
      if (addEvent(e)) newSinceRelay.push(e);
      log("login back by " + e.detail.by);
    }
    loginSt = null;
    return null;
  }
  const fails = auth.map((x) => Date.parse(x.auth)), lastFail = Math.max(...fails);
  if (!loginSt) loginSt = { since: Math.min(...fails), alerted: false, needSent: false };
  loginSt.count = auth.length; loginSt.lastFail = lastFail;
  const stage = loginStage({ since: loginSt.since, lastFail, retryAt, appStart });
  if (!loginSt.alerted && now - loginSt.since >= LOGIN_GRACE_MS) {
    loginSt.alerted = true;
    const e = { src: "homebase", t: new Date(now).toISOString(), kind: "claude_login_expired", id: 0, detail: { count: auth.length, since: new Date(loginSt.since).toISOString() } };
    if (addEvent(e)) newSinceRelay.push(e);
    log("login expired — sessions " + auth.length); pushSoon();
  }
  if (loginSt.alerted && stage === "login" && !loginSt.needSent) {
    loginSt.needSent = true;
    const e = { src: "homebase", t: new Date(now).toISOString(), kind: "claude_login_needed", id: 0, detail: { count: auth.length } };
    if (addEvent(e)) newSinceRelay.push(e);
    log("login needed at PC"); pushSoon();
  }
  return loginSt.alerted ? { since: new Date(loginSt.since).toISOString(), count: auth.length, stage } : null; // 시각·수·단계만
}
// ── 메모리 폭주: 남은 RAM이 10% 아래로 10분 넘게 → 사건 mem_low 한 번(6시간에 한 번까지) · 15% 넘게 돌아오면 끝 ──
let memSt = null, memLowNow = null, lastRamSnap = null;
function noteMem(o) {
  const now = Date.now(), r = memStep(memSt, o, now);
  memSt = r.st;
  const tot = Number(o.memTotalMb), av = Number(o.memAvailMb);
  const snap = lastRamSnap && now - Date.parse(lastRamSnap.t) < 20 * 60e3 ? lastRamSnap : null;
  if (memSt.alerted && memSt.lowSince) memLowNow = { since: new Date(memSt.lowSince).toISOString(), availMb: Math.round(av), totalMb: Math.round(tot), ...topGroup(snap) }; // 숫자·묶음 이름만
  else memLowNow = null;
  if (r.fire) {
    const e = { src: "homebase", t: new Date(now).toISOString(), kind: "mem_low", id: 0, detail: { availMb: Math.round(av), usedPct: Math.round((1 - av / tot) * 100), minutes: Math.round((now - memSt.lowSince) / 60000), ...topGroup(snap) } };
    if (addEvent(e)) newSinceRelay.push(e);
    log("memory low — avail " + Math.round(av) + " MB"); pushSoon();
  }
  if (agentsState) { if (memLowNow) agentsState.memLow = memLowNow; else delete agentsState.memLow; }
}

// ── 디스크 꽉 참: 빠르게 참(1시간에 5GB↑ · 12시간 안에 참 · 같은 디스크 하루 2번) · 곧 멈춤(5GB 아래) — 드라이브 문자·숫자만 밖으로 ──
const DISK_FILE = path.join(DATA, "disk-state.json");
let diskSt = (() => { try { return JSON.parse(fs.readFileSync(DISK_FILE, "utf8")); } catch { return null; } })(), diskNow = [], diskRates = [], diskSaved = Date.now();
function noteDisk(o) {
  if (!Array.isArray(o.disks)) return;
  const now = Date.now(), r = diskStep(diskSt, o.disks, now, localDay(), path.parse(os.homedir()).root.slice(0, 2).toUpperCase());
  diskSt = r.st; diskNow = r.alerts; diskRates = r.rates;
  for (const x of r.events) {
    const e = { src: "homebase", t: new Date(now).toISOString(), kind: x.kind, id: 0, detail: x.detail };
    if (addEvent(e)) newSinceRelay.push(e);
    log(x.kind + " " + x.detail.d + " free " + x.detail.freeGb + " GB");
  }
  if (r.events.length || r.dayAdded || now - diskSaved > 3600e3) { diskSaved = now; try { fs.writeFileSync(DISK_FILE, JSON.stringify(diskKeep(diskSt))); } catch {} } // 하루 기록은 날이 바뀔 때와 한 시간마다
  if (r.events.length) pushSoon();
  if (agentsState) { if (diskNow.length) agentsState.disk = diskNow; else delete agentsState.disk; }
}

// ── 요약 ─────────────────────────────────────────
// Claude 자체 「사용 한도에서 자동으로 이어서」(autoContinueAtUsageLimit — 기본 켬) — 사용자 설정이 false면 꺼짐
function claudeAutoContinue() { try { return JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude", "settings.json"), "utf8").replace(/^\uFEFF/, "")).autoContinueAtUsageLimit !== false; } catch { return true; } }
// Claude 사용량: 상태 줄이 적어 둔 5시간·주간 % → 이 속도면 다 쓰는 때 · 그 사이 예약 작업 실행 수(숫자만)
// + 터미널 Claude Code /usage: cli = 마지막으로 물은 결과(ok · pending(아직 안 물음) · login · noplan · noexe · run · ai) · login:false = PC Claude Code 로그인 필요
function usageSummary() {
  const now = Date.now(), u = readUsage(DATA, now), st = readCliState(DATA);
  const cli = st ? st.why || "ok" : "pending", lg = st && st.why === "login" ? { login: false } : {};
  if (!u) return { wait: true, installed: meterInstalled(), cli, ...lg }; // 켰지만 아직 숫자가 없음
  const h = noteUsage(DATA, u, now), out = { at: u.at, src: u.src, cli, ...lg };
  let crons = null;
  for (const k of ["five", "week"]) {
    const w = u[k]; if (!w) continue;
    const o = { pct: w.pct, reset: w.reset };
    if (w.over) o.over = true;
    else if (w.pct >= 50) { const eta = etaOf(h, k, now); if (eta) { o.eta = eta; try { crons = crons || readCrons(claudeDataRoot()); o.atRisk = runsBetween(crons, eta, w.reset); } catch {} } }
    out[k] = o;
  }
  return out;
}
function summary() {
  const s = samples[samples.length - 1] || null;
  const now = Date.now();
  const last10 = samples.slice(-Math.ceil(600 / config.sampleSeconds));
  const avg = (k) => { const v = last10.map((x) => x[k]).filter((x) => typeof x === "number"); return v.length ? Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 10) / 10 : null; };
  const max = (k) => { const v = last10.map((x) => x[k]).filter((x) => typeof x === "number"); return v.length ? Math.max(...v) : null; };
  const lastBoot = [...events].reverse().find((e) => e.kind === "boot");
  return {
    device: config.deviceName,
    agentVersion: VERSION,
    e2e: { v: 1, e: dataKey.epoch() },
    ...(wuNow ? { wu: wuNow } : {}), // 윈도 업데이트 다시 시작 기다림: 예 · 켜진 시각 · 사용 시간(업데이트 이름·KB 없음)
    ...(winsecNow ? { winsec: { s: winsecNow.s, at: winsecNow.at } } : {}), // 윈도 보안 상태 종류와 그 상태가 된 시각만 // 서버도 못 읽게 — 자료 열쇠 판 번호(폰이 「받았나」를 맞춰 봄 · 값 자체는 안 나감)
    prefs: { codexHelper: codexInstalled() ? config.codexHelper !== false : undefined, keepAwake: config.keepAwake !== false, relaunch: config.heal.relaunchClaudeApp !== false, auto: autoPrefs(config), remoteActions: config.remoteActions !== false, rcServer: !!config.rcServer.enabled, pausedUntil: isPaused() ? config.pausedUntil : null, wakeForSched: config.wakeForSched === true, showNames: config.showNames === true, seal: config.seal === true, chat: config.chat === true, usageMeter: config.usageMeter === true, myProgs: config.myProgs === true, tidy: tidyPrefs(config), memClose: (() => { const m = mcPrefs(config); return { on: m.on, kinds: m.kinds, stopped: Object.keys(m.stopped), mode: memCloseMode, today: autoMem && autoMem.n ? autoMem.n.mem_close || 0 : 0 }; })(), claudeAutoContinue: claudeAutoContinue() }, // myProgs: 내 프로그램 지켜보기(기본 끔)
    ...(config.usageMeter === true ? { usage: usageSummary() } : {}), // Claude 사용량(켰을 때만)
    wake: { timers: wakeTimersState, planned: wakePlan.length, next: wakePlan[0]?.at || null },
    agentStartedAt: startedAt,
    osUptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
    lastBootAt: lastBoot?.t || null,
    sampling: { ok: now - lastSampleAt < config.sampleSeconds * 4000, lastAt: s?.t || null, everySeconds: config.sampleSeconds },
    cpuName: sysInfo?.cpuName || null,
    now: s,
    // 모두 사용량 기준(「남은 양」은 헷갈림)
    memUsedMb: s && s.memTotalMb != null && s.memAvailMb != null ? s.memTotalMb - s.memAvailMb : null,
    last10min: { cpuAvg: avg("cpu"), cpuMax: max("cpu"), powerAvgW: avg("powerW"), powerMaxW: max("powerW"), memUsedMaxMb: last10.length ? Math.max(...last10.map((x) => (x.memTotalMb ?? 0) - (x.memAvailMb ?? Infinity))) : null },
    limits: "온도·팬·PC 전체 전력은 드라이버 없이는 못 읽음. powerW는 CPU 묶음(패키지) 전력.",
  };
}

// ── 로컬 API ─────────────────────────────────────
function send(res, code, obj) { res.writeHead(code, { "content-type": "application/json; charset=utf-8" }); res.end(JSON.stringify(obj)); }
function authed(req) { return localAuthOk(req.headers.authorization, config.token); } // sent.mjs — 시험(relay/hbsenttest.mjs)도 같은 함수
function readBody(req, limit = 64_000) {
  return new Promise((ok, no) => {
    let b = ""; req.setEncoding("utf8");
    req.on("data", (d) => { b += d; if (b.length > limit) { no(new Error("too_big")); req.destroy(); } });
    req.on("end", () => ok(b)); req.on("error", no);
  });
}
function onHook(body) {
  const sid = String(body.session_id || "").slice(0, 80);
  if (!sid) return;
  try { if (path.resolve(String(body.cwd || "")).toLowerCase() === path.join(DATA, "peer").toLowerCase()) return; } catch {} // 도우미에게 부탁을 넣으려고 잠깐 띄운 Claude Code
  const ev = String(body.hook_event_name || body.event || "").slice(0, 40);
  const prev = hookSessions.get(sid) || {};
  let state = prev.state || "running";
  if (ev === "Notification") state = /permission|승인|허용/i.test(body.message || "") ? "waiting_permission" : "waiting_input";
  else if (ev === "Stop") state = "idle";
  else if (ev === "UserPromptSubmit" || ev === "SessionStart") state = "running";
  else if (ev === "SessionEnd") state = "ended";
  const rec = { session: sid, state, lastEvent: ev, message: String(body.message || "").slice(0, 200), project: path.basename(String(body.cwd || "")) || null, at: new Date().toISOString(), since: state !== prev.state ? new Date().toISOString() : prev.since };
  hookSessions.set(sid, rec);
  lastHookAt = rec.at;
  if (hookSessions.size > 100) hookSessions.delete(hookSessions.keys().next().value);
  if (ev === "Notification" || ev === "Stop" || ev === "SessionEnd") {
    const e = { src: "claude_code", t: rec.at, kind: ev === "Notification" ? `claude_${state}` : ev === "Stop" ? "claude_turn_done" : "claude_session_end", id: 0, detail: { project: rec.project } }; // 훅 알림 글(message)은 PC 안에서만(보안 점검)
    if (addEvent(e)) newSinceRelay.push(e);
  }
}
// ── QR 한 번 연결 ──
// 연결 안 된 PC(토큰 없이 설치 — 웹 설치판만, 스토어판은 다음 단계)는 비밀 S를 만들어 PC 화면 페이지(127.0.0.1:포트/adopt)에 QR로 보여 줌
// QR = <중계>/app/#adopt=<S>&n=<PC 이름> — # 뒤라 서버로 안 감. 폰이 S를 설치 토큰처럼 맡기면(서버엔 해시만) PC가 /v1/adopt/ready로 알아채고 claim.mjs로 연결
// S·증명값은 로그·화면 글자에 안 찍음(QR 그림에만) · 10분마다 새 S · 보는 사람이 있을 때(페이지·hb adopt·처음 켤 때 30분)만 묻기 · 윈도 보안 위협이면 멈춤
const ADOPT_TTL = 10 * 60e3, ADOPT_WATCH = 30 * 60e3;
const adopt = { s: null, at: 0, until: 0, state: "idle", gen: 0, busy: false };
const adoptRelay = () => String(config.relay?.url || "https://neverdownpc.com").replace(/\/$/, "");
const adoptOn = () => !STORE.store && !(config.relay?.url && config.relay?.deviceToken) && !winsecThreat();
function adoptFresh() { adopt.s = crypto.randomBytes(24).toString("base64url"); adopt.at = Date.now(); adopt.gen++; adopt.state = "wait"; }
function adoptWatch() { adopt.until = Date.now() + ADOPT_WATCH; if (!adopt.s || Date.now() - adopt.at > ADOPT_TTL) adoptFresh(); }
const adoptUrl = () => adoptRelay() + "/app/#adopt=" + adopt.s + "&n=" + encodeURIComponent(String(config.deviceName || os.hostname()).slice(0, 40));
function adoptOpenPage() { if (Date.now() - (adopt.openedAt || 0) < 60e3) return true; adopt.openedAt = Date.now(); const url = "http://127.0.0.1:" + config.port + "/adopt"; try { spawnSync("rundll32.exe", ["url.dll,FileProtocolHandler", url], { windowsHide: true, timeout: 15_000 }); return true; } catch { return false; } }
async function adoptTick() {
  if (!adoptOn()) { if (adopt.state === "wait" && config.relay?.deviceToken) adopt.state = "linked"; return; }
  if (Date.now() > adopt.until || adopt.busy) return;
  if (!adopt.s || Date.now() - adopt.at > ADOPT_TTL) adoptFresh();
  adopt.busy = true;
  try {
    const proof = crypto.createHash("sha256").update("claim|" + adopt.s).digest("hex");
    const r = await fetch(adoptRelay() + "/v1/adopt/ready", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ proof }), signal: AbortSignal.timeout(10_000) });
    const j = await r.json().catch(() => ({}));
    if (j.ready === true) adoptClaim();
  } catch {} finally { adopt.busy = false; }
}
function adoptClaim() {
  const sec = adopt.s;
  const r = spawnSync(process.execPath, [path.join(HERE, "claim.mjs"), adoptRelay()], { env: { ...process.env, HOMEBASE_INSTALL_TOKEN: sec, HOMEBASE_DATA: DATA }, encoding: "utf8", windowsHide: true, timeout: 60_000 });
  const last = String(r.stdout || "").trim().split(/\r?\n/).pop().replace(/[A-Za-z0-9_-]{30,}/g, "…").slice(0, 120);
  if (r.status !== 0) { log("adopt: claim failed — " + last); adoptFresh(); return; }
  let c = null; try { c = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8").replace(/^\uFEFF/, "")); } catch {}
  if (!c?.relay?.deviceToken) { log("adopt: linked but config.json could not be read back"); return; }
  config.relay = { ...config.relay, ...c.relay }; saveConfig(); phoneKeys.rememberCode(sec);
  adopt.state = "linked"; adopt.s = null; adopt.gen++;
  log("adopt: linked by QR — " + last); scheduleRelay(3);
}
const ADOPT_T = {
  ko: { t: "폰으로 찍으면 끝이에요", sub: "폰 카메라를 이 QR에 대 주세요 · 처음이면 폰에서 가입까지 한 번에", note: "10분 동안 쓸 수 있어요 — 지나면 저절로 새 QR로 바뀌어요", check: "폰에 이 PC 이름이 보이는지 확인해 주세요", ios: "아이폰은 앱을 홈 화면에 추가한 뒤 앱 안에서 한 번 더 찍어요 — 이 QR은 그동안 그대로 있어요", here: "폰이 없어요 — 이 PC에서 이어서 하기 ›", ok: "연결됐어요", okSub: "이 창은 닫아도 돼요 · 폰의 NeverDownPC 앱에 이 PC가 보여요", idle: "QR이 쉬고 있어요", again: "새 QR 받기", stop: "윈도 보안이 위협을 찾아 새 연결을 멈췄어요 — 윈도 보안에서 먼저 처리해 주세요.", store: "Microsoft Store판은 앱이 연 연결 화면을 써 주세요." },
  en: { t: "Scan with your phone to finish", sub: "Point your phone camera at this QR · new here? You sign up on the phone in the same step", note: "Works for 10 minutes — then a new QR appears by itself", check: "Check that your phone shows this PC's name", ios: "On iPhone, add the app to your Home Screen, then scan once more inside the app — this QR stays here meanwhile", here: "No phone? Continue on this PC ›", ok: "Linked", okSub: "You can close this window · this PC now shows in the NeverDownPC app on your phone", idle: "The QR is resting", again: "Get a new QR", stop: "Windows Security found a threat, so new links are paused — please handle it in Windows Security first.", store: "For the Microsoft Store version, use the link page the app opened." },
  ja: { t: "スマホで読み取れば完了です", sub: "スマホのカメラをこのQRに向けてください · はじめてならスマホで登録まで一度に", note: "10分間使えます — 過ぎると自動で新しいQRになります", check: "スマホにこのPCの名前が出ているか確認してください", ios: "iPhone はアプリをホーム画面に追加してから、アプリの中でもう一度読み取ります — その間このQRはそのまま表示されます", here: "スマホがない — このPCで続ける ›", ok: "接続しました", okSub: "このウィンドウは閉じて大丈夫です · スマホの NeverDownPC アプリにこのPCが表示されます", idle: "QRは休んでいます", again: "新しいQRを受け取る", stop: "Windows セキュリティが脅威を見つけたため、新しい接続を止めました — 先に Windows セキュリティで対処してください。", store: "Microsoft Store 版は、アプリが開いた接続画面を使ってください。" },
};
function adoptSvg(text) { let lines; try { lines = qrLines(text); } catch { return ""; } const n = lines.length, q = 4, size = n + q * 2; let d = ""; lines.forEach((row, y) => { for (let x = 0; x < row.length; x++) if (row[x] === "1") d += "M" + (x + q) + " " + (y + q) + "h1v1h-1z"; }); return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + " " + size + '" width="260" height="260" shape-rendering="crispEdges" role="img" aria-label="QR"><rect width="100%" height="100%" fill="#fff"/><path d="' + d + '" fill="#000"/></svg>'; }
function adoptPage() {
  const esc = (x) => String(x).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const st = STORE.store ? "store" : winsecThreat() ? "stop" : config.relay?.deviceToken ? "linked" : Date.now() > adopt.until || !adopt.s ? "idle" : "wait";
  const name = esc(String(config.deviceName || os.hostname()).slice(0, 40));
  const body = st === "wait" ? '<div class="qr">' + adoptSvg(adoptUrl()) + '</div><p class="pc">' + name + '</p><p class="m" data-t="ios"></p><p class="m" data-t="note"></p><p class="m" data-t="check"></p><p><a class="here" href="' + esc(adoptUrl()) + '" data-t="here"></a></p>'
    : st === "linked" ? '<p class="ok">✓ <span data-t="ok"></span> — ' + name + '</p><p class="m" data-t="okSub"></p>'
    : st === "idle" ? '<p class="m" data-t="idle"></p><p><button id="again" data-t="again"></button></p>'
    : '<p class="m" data-t="' + st + '"></p>';
  return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>NeverDownPC</title><style>body{margin:0;font:16px/1.55 "Malgun Gothic","Apple SD Gothic Neo","Yu Gothic UI",system-ui,sans-serif;background:#F2F2F7;color:#1C1C1E;display:flex;min-height:100vh;align-items:center;justify-content:center;word-break:keep-all}main{background:#fff;border-radius:20px;padding:28px 30px;max-width:440px;text-align:center;box-shadow:0 2px 16px rgba(0,0,0,.06)}h1{font-size:1.45rem;margin:0 0 6px}.m{color:#6E6E73;font-size:.92rem;margin:6px 0}.qr svg{width:260px;height:260px;margin:14px auto 4px;display:block}.pc{font-weight:700;margin:2px 0 8px}.ok{font-size:1.2rem;font-weight:800;color:#1F8A4C}.here{color:#0E6B50;font-size:.88rem}button{font:inherit;font-weight:700;background:#0E6B50;color:#fff;border:0;border-radius:12px;padding:11px 18px;cursor:pointer}.brand{font-weight:800;color:#0E6B50;margin-bottom:10px}</style></head><body><main><div class="brand">NeverDownPC</div>' + (st === "wait" ? '<h1 data-t="t"></h1><p class="m" data-t="sub"></p>' : "") + body + '</main><script>var T=' + JSON.stringify(ADOPT_T) + ',L=(navigator.language||"ko").slice(0,2),D=T[L]||T.en;if(L==="ko")D=T.ko;document.querySelectorAll("[data-t]").forEach(function(e){e.textContent=D[e.getAttribute("data-t")]||""});document.title=(D.t||"NeverDownPC")+" · NeverDownPC";var g=' + adopt.gen + ',s="' + st + '";var b=document.getElementById("again");if(b)b.onclick=function(){fetch("/adopt/renew",{method:"POST",headers:{"x-ndpc":"1"}}).then(function(){location.reload()})};setInterval(function(){fetch("/adopt/state",{cache:"no-store"}).then(function(r){return r.json()}).then(function(j){if(j.gen!==g||j.state!==s)location.reload()}).catch(function(){})},3000);</script></body></html>';
}
server.on("request", async (req, res) => {
  try {
    const u = new URL(req.url, "http://localhost");
    if (u.pathname === "/health") return send(res, 200, { ok: true, version: VERSION, winsec: winsecNow ? winsecNow.s : null });
    if (req.method === "GET" && u.pathname === "/adopt") { if (adoptOn()) adoptWatch(); res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-frame-options": "DENY", "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'", "referrer-policy": "no-referrer" }); return res.end(adoptPage()); }
    if (req.method === "GET" && u.pathname === "/adopt/state") return send(res, 200, { state: STORE.store ? "store" : winsecThreat() ? "stop" : config.relay?.deviceToken ? "linked" : Date.now() > adopt.until || !adopt.s ? "idle" : "wait", gen: adopt.gen });
    if (req.method === "POST" && u.pathname === "/adopt/renew") { if (req.headers["x-ndpc"] !== "1") return send(res, 403, { error: "forbidden" }); if (adoptOn()) { adoptFresh(); adoptWatch(); } return send(res, 200, { ok: true }); } // 다른 사이트의 양식으로는 못 부름(머리글 필요)
    if (!authed(req)) return send(res, 401, { error: "unauthorized" });
    if (req.method === "GET" && u.pathname === "/api/relay-stale") return send(res, 200, { stale: relayStale(relaySnap()) }); // 지킴이가 물음 — 에이전트는 대답하는데 서버 대답이 오래 없는지
    if (req.method === "POST" && u.pathname === "/api/relay-restart") return send(res, 200, relayRestart());
    if (req.method === "POST" && u.pathname === "/api/restart") return send(res, 200, manualRestart()); // hb restart // 지킴이가 인터넷이 되는 걸 확인한 뒤 — 에이전트가 다시 한 번 따져 보고 하루 3번까지
    if (req.method === "POST" && u.pathname === "/api/adopt") { if (!adoptOn()) return send(res, 200, { error: STORE.store ? "store" : winsecThreat() ? "winsec_threat" : "linked" }); adoptFresh(); adoptWatch(); return send(res, 200, { ok: true, opened: adoptOpenPage() }); } // hb adopt — QR 페이지 다시 열기
    if (req.method === "GET" && u.pathname === "/api/status") return send(res, 200, summary());
    if (req.method === "POST" && u.pathname === "/api/pref") {
      let body = ""; req.on("data", (d) => { body += d; if (body.length > 2000) req.destroy(); });
      req.on("end", () => {
        let b = {}; try { b = JSON.parse(body || "{}"); } catch {}
        if (typeof b.remoteActions === "boolean") config.remoteActions = b.remoteActions;
        if (typeof b.keepAwake === "boolean") config.keepAwake = b.keepAwake;
        if (typeof b.relaunch === "boolean") config.heal.relaunchClaudeApp = b.relaunch;
        if (typeof b.showNames === "boolean") { config.showNames = b.showNames; setTimeout(checkAgents, 500); }
        if (typeof b.usageMeter === "boolean" && !(b.usageMeter && !claudeAppInstalled() && !fs.existsSync(path.dirname(CLAUDE_SETTINGS)))) { try { const r = b.usageMeter ? enableMeter({ dataDir: DATA, command: meterCmd() }) : disableMeter({ dataDir: DATA }); if (r.ok) config.usageMeter = b.usageMeter; } catch {} if (config.usageMeter) setTimeout(() => pollCliUsage(true), 2000); else cliLogoutIfOurs({ dataDir: DATA }).catch(() => {}); } // PC에서 바로(hb·도우미)
        if (b.pause === "off") config.pausedUntil = null;
        saveConfig(); send(res, 200, { ok: true, prefs: summary().prefs });
      });
      return;
    }
    // 디스크 꽉 참 — 도우미(hb disk)가 씀: 디스크마다 남은 자리·1시간에 준 양·지금 알림(숫자만)
    if (req.method === "GET" && u.pathname === "/api/disk") return send(res, 200, { at: new Date().toISOString(), disks: diskRates, alerts: diskNow });
    // 쓸모없이 잡아먹는 프로그램 — 도우미(hb waste · hb waste-close · hb waste-result)만 씀 · 이름은 이 PC 안에서만
    if (req.method === "GET" && u.pathname === "/api/waste") {
      // 처음이면 두 번 읽어야 CPU %가 나옴(30초 간격) · fresh=1이면 지금 한 번 더
      if (!wasteLast) { await scanWaste(); await new Promise((ok) => setTimeout(ok, 30_000)); await scanWaste(); }
      else if (u.searchParams.get("fresh") === "1") await scanWaste();
      return send(res, 200, wasteListing());
    }
    if (req.method === "POST" && (u.pathname === "/api/waste-close" || u.pathname === "/api/waste-result" || u.pathname === "/api/waste-mark")) {
      readBody(req, 2000).then((b) => {
        let j = {}; try { j = JSON.parse(b || "{}"); } catch {}
        if (u.pathname === "/api/waste-mark") { const mk = j.mark === "keep" ? "keep" : "skip"; return send(res, 200, wasteMark(String(j.kind), (Array.isArray(j.idx) ? j.idx : []).map(Number).filter((x) => x > 0).slice(0, 20), mk, typeof j.list === "string" ? j.list.slice(0, 16) : null)); }
    if (u.pathname === "/api/waste-result") { if (String(j.kind) === "tidy") return tidyFinish(String(j.result), Number(j.ses)).then((r) => send(res, r.error ? 400 : 200, r)); return send(res, 200, wasteResult(String(j.kind), String(j.result))); }
        const kind = j.kind === "room" ? "room" : "ai", idx = (Array.isArray(j.idx) ? j.idx : []).map(Number).filter((x) => x > 0).slice(0, 20);
        (j.force === true ? wasteCloseForce(kind, idx, typeof j.list === "string" ? j.list.slice(0, 16) : null) : wasteClose(kind, idx, typeof j.list === "string" ? j.list.slice(0, 16) : null)).then((r) => send(res, r.error ? 409 : 200, r));
      }).catch(() => send(res, 400, { error: "body" }));
      return;
    }
    if (req.method === "GET" && u.pathname === "/api/limit-stalled") { // D8-b: 한도로 멈춘 세션(풀린 것 · 예약 작업 빼고) — 번호 전체는 PC 안에서만(hb limit-stalled → 도우미)
      return send(res, 200, { sessions: sessionList().filter((x) => x.state === "limited" && !x.scheduled && x._localIdLim && x.limit && (!x.limit.until || Date.parse(x.limit.until) <= Date.now() + 60e3)).slice(0, 10).map((x) => ({ localId: x._localIdLim, project: x.project || null, until: x.limit.until || null })) });
    }
    if (req.method === "GET" && u.pathname === "/api/power-stalled") { // PC·앱이 다시 켜진 뒤 멈춘 세션(다시 켜진 뒤 사람이 말을 안 보낸 것 · 예약 작업 빼고) — 번호 전체는 PC 안에서만(hb power-stalled → 도우미) · why: pc(PC가 다시 켜짐)·app(Claude 앱만)
      return send(res, 200, { sessions: sessionList().filter((x) => x.powerStop && x._lidPw).slice(0, 10).map((x) => ({ localId: x._lidPw, project: x.project || null, since: x.since || null, boot: x.powerStop, why: x.powerWhy === "app" ? "app" : "pc" })) });
    }
    if (req.method === "GET" && u.pathname === "/api/login-stalled") {
      return send(res, 200, { sessions: sessionList().filter((x) => x.auth && x._localId && Date.now() - Date.parse(x.auth) < 24 * 3600e3).slice(0, 10).map((x) => ({ localId: x._localId, project: x.project || null, auth: x.auth })) });
    }
    if (req.method === "GET" && u.pathname === "/api/sent") { // hb sent — 마지막으로 서버에 보낸 본문 그대로(메모리에만 · 보안 값 가리기는 hb가) · 연결 열쇠가 혹시 본문에 있으면 그 자리만 가림
      return send(res, 200, sentView(lastSent.get(), [config.relay?.deviceToken, config.token]));
    }
    if (req.method === "GET" && u.pathname === "/api/agents") {
      return send(res, 200, { ...agentsState, claudeCode: { ...agentsState.claudeCode, sessions: sessionList() } });
    }
    if (req.method === "GET" && (u.pathname === "/api/apps" || u.pathname === "/api/sessions")) { // 프로그램별 기록 · 세션·대화 시각 — 글로(MCP base_apps · base_sessions)
      const hours = Math.max(1, Math.min(720, Number(u.searchParams.get("hours")) || 24)), e = Date.parse(u.searchParams.get("end") || ""), end = Number.isFinite(e) ? e : Date.now();
      const text = u.pathname === "/api/apps" ? appsReport(appSum(appRead(fs, path.join(DATA, APPHIST.file), { hours, end })), { K, hours, endMs: end, untilSet: Number.isFinite(e) }).join("\n") : workReport(listWork({ hours, end }), { K, hours, end }).join("\n");
      return send(res, 200, { hours, text });
    }
    if (req.method === "GET" && u.pathname === "/api/events") {
      const hours = Math.min(24 * 30, Number(u.searchParams.get("hours") || 24));
      const endQ = Date.parse(u.searchParams.get("end") || ""), endMs = Number.isFinite(endQ) ? Math.min(endQ, Date.now()) : Date.now(); // end: 그 기간 끝(기본 지금)
      const since = new Date(endMs - hours * 3600e3).toISOString(), until = new Date(endMs).toISOString();
      const kinds = (u.searchParams.get("kinds") || "").split(",").filter(Boolean), skip = (u.searchParams.get("skip") || "").split(",").filter(Boolean);
      let inRange = events.filter((e) => e.t >= since && e.t <= until);
      if (u.searchParams.get("noise") !== "1") inRange = inRange.filter((e) => e.kind !== "ethernet_unplugged");
      const byKind = {}; for (const e of inRange) byKind[e.kind] = (byKind[e.kind] || 0) + 1;
      const list = inRange.filter((e) => (kinds.length ? kinds.includes(e.kind) : !skip.includes(e.kind)));
      const limit = Math.min(500, Number(u.searchParams.get("limit") || 200));
      return send(res, 200, { hours, end: until, count: list.length, byKind, events: list.slice(-limit) });
    }
    if (req.method === "GET" && u.pathname === "/api/history") {
      const minutes = Math.min(60, Number(u.searchParams.get("minutes") || 30));
      const since = new Date(Date.now() - minutes * 60e3).toISOString();
      const pick = samples.filter((s) => s.t >= since).map(({ t, cpu, powerW, memAvailMb, gpu, netMbps, diskBusy }) => ({ t, cpu, powerW, memAvailMb, gpu, netMbps, diskBusy }));
      return send(res, 200, { minutes, everySeconds: config.sampleSeconds, samples: pick });
    }
    if (req.method === "GET" && u.pathname === "/api/trend") {
      // 기록 화면용: hours(기본 24, 최대 2160=90일) 동안을 step분 묶음으로, 평균·피크·피크 시각 요약
      const hours = Math.max(1, Math.min(2160, Number(u.searchParams.get("hours") || 24)));
      const dflt = hours <= 2 ? 1 : hours <= 24 ? 5 : hours <= 24 * 7 ? 30 : 180;
      const step = Math.max(1, Math.min(1440, Number(u.searchParams.get("step") || dflt)));
      const end = Date.parse(u.searchParams.get("end") || "");
      return send(res, 200, rollup.query(hours, step, Number.isFinite(end) ? end : undefined));
    }
    if (req.method === "GET" && u.pathname === "/api/specs") {
      if (!lastSpecs || u.searchParams.get("fresh") === "1") await readSpecs();
      return send(res, 200, lastSpecs || {});
    }
    if (req.method === "GET" && u.pathname === "/api/checks") {
      if (u.searchParams.get("fresh") === "1") await doChecks(true);
      const ul = usageLoginCheck(config.usageMeter === true, readCliState(DATA)); // Claude 사용량 연결(켰을 때만) — 도우미 점검 세션이 차례에 넣게
      const lc = lastChecks || { at: null, items: [] };
      return send(res, 200, ul && lc.at ? { ...lc, items: [...(lc.items || []), ul] } : lc);
    }
    if (req.method === "POST" && u.pathname === "/api/ping") { // 내 프로그램 지켜보기: 회원 프로그램 끝의 「hb ping 이름」
      readBody(req, 2000).then((b) => {
        let j = {}; try { j = JSON.parse(b || "{}"); } catch {}
        const n = notePing(DATA, j.name);
        if (!n) return send(res, 400, { error: "name" });
        log("ping " + n.length + " chars");
        if (config.myProgs === true) { agentsState.progs = { pings: pingsForRelay(DATA) }; pushSoon(); }
        send(res, 200, { ok: true, name: n, on: config.myProgs === true });
      }).catch(() => send(res, 400, { error: "body" }));
      return;
    }
    if (req.method === "POST" && u.pathname === "/api/usage-refresh") { // hb usage-login이 로그인 뒤 부름 — 바로 한 번 물어 폰에 숫자를 보냄
      const on = config.usageMeter === true;
      if (on) pollCliUsage(true);
      return send(res, 200, { ok: true, on });
    }
    if (req.method === "POST" && u.pathname === "/api/phone-code") { // 숫자는 PC 화면 창에만 — 이 길로는 돌려주지 않음(보안 점검: AI·다른 프로그램이 받아 가지 못하게)
      if (winsecThreat()) return send(res, 200, { error: "winsec_threat", message: WS_STOP_MSG }); // 윈도 보안이 찾은 위협이 있으면 새 폰 연결을 멈춤
      const j = await issuePhoneCode();
      if (!j.code) return send(res, 200, { error: j.error || "no_code" });
      return send(res, 200, { shown: showCodeWindow(j.code, j.qr), qr: !!j.qr, expiresAt: j.expiresAt, url: j.url }); // QR 주소(비밀 포함)도 돌려주지 않음 — 창에만
    }
    if (req.method === "GET" && u.pathname === "/api/phones") return send(res, 200, { phones: phoneKeys.list() });
    if (req.method === "POST" && u.pathname === "/api/request-action") {
      const body = JSON.parse((await readBody(req)) || "{}");
      if (!["restart_app", "restart_pc"].includes(body.action)) return send(res, 400, { error: "bad_action" });
      return send(res, 200, await requestAction(body.action, String(body.reason || "").slice(0, 120)));
    }
    if (req.method === "POST" && u.pathname === "/api/hook") {
      const body = JSON.parse((await readBody(req)) || "{}");
      onHook(body);
      return send(res, 200, { ok: true });
    }
    return send(res, 404, { error: "not_found" });
  } catch (e) {
    return send(res, 500, { error: String(e.message || e).slice(0, 200) });
  }
});

// ── 원격 조치(중계 서버가 넘겨준 것) — 허용 목록 셋만. 그 밖은 실행하지 않고 「허용되지 않은 조치」로 돌려보냄 ──
// 폰에서 길게 눌러 보냈거나, AI 요청을 폰에서 승인한 것만 중계 서버가 넘겨줌. 여기서도 한 번 더 거름(오래된 요청·같은 요청 두 번).
const executedCmds = new Set();
const cmdResults = [];
let pendingRestartId = null;
const PS_KILL_APP = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\" | Where-Object { $_.ExecutablePath -match '\\\\WindowsApps\\\\Claude_|\\\\AnthropicClaude\\\\|\\\\app\\\\Claude\\.exe$' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }";
function cmdReport(id, state, message) {
  cmdResults.push({ id, state, at: new Date().toISOString(), message: message || null });
  const e = { src: "homebase", t: new Date().toISOString(), kind: "remote_action_pc", id: `${id}:${state}`, detail: { state, message: message || null } };
  addEvent(e);
  setTimeout(pushRelay, 2000); // 결과는 30초를 기다리지 않고 바로
}
// ── 앱 안에서 PC와 이야기하기: 잠긴 말 하나 → 확인·풀기 → 읽기만 하는 Claude Code → 잠근 답 ──
let chatBusy = busyFlag("chatBusy", 6 * 60e3, log);
const chatConvs = convStore(chatDir(DATA)), chatDay = dayCounter(chatDir(DATA));
async function chatAnswer(cid, body, what = "answer") {
  if (!config.relay?.url || !config.relay.deviceToken) return;
  try { await fetch(config.relay.url.replace(/\/$/, "") + "/v1/chat/" + what, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.relay.deviceToken}` }, body: JSON.stringify({ cid, ...body }), signal: AbortSignal.timeout(20_000) }); }
  catch (e) { if (what === "answer") log("chat answer not sent", String(e.message || e).slice(0, 80)); }
}
// 읽는 도중 진행(폰 단계 표시): 지금까지 쓴 도구 이름만(정해 둔 목록 · 글·숫자 없음) · 2초에 한 번까지
function chatProgress(cid) {
  let last = 0, timer = null, pend = null;
  const send = () => { timer = null; last = Date.now(); chatAnswer(cid, { rd: pend }, "progress"); };
  return (rd) => { pend = rd; if (timer) return; timer = setTimeout(send, Math.max(0, 2000 - (Date.now() - last))); };
}
const chatSeen = new Set(); // 소식과 빠른 확인이 같은 말을 둘 다 받아도 한 번만
async function handleChat(m) {
  const cid = String(m?.cid || ""), dev = config.relay?.deviceId;
  if (!/^[\w-]{8,40}$/.test(cid) || !dev) return;
  if (chatSeen.has(cid)) return;
  chatSeen.add(cid); if (chatSeen.size > 100) chatSeen.delete(chatSeen.values().next().value);
  if (config.chat !== true) return chatAnswer(cid, { err: "off" });
  if (winsecThreat()) return chatAnswer(cid, { err: "winsec" });
  if (chatBusy.on) return chatAnswer(cid, { err: "busy" });
  const v = await phoneKeys.verifyChat(dev, m);
  if (!v.ok) { log("chat refused", v.why); return chatAnswer(cid, { err: "sig" }); }
  let q = null;
  try { q = cleanQuestion(JSON.parse(dataKey.openText(m.box, chatAad(dev, cid, "q")) || "null")); } catch {}
  if (!q) { log("chat refused", "box"); return chatAnswer(cid, { err: "sig" }); }
  const exe = findClaudeExe();
  if (!exe) return chatAnswer(cid, { err: "noclaude" });
  if (!chatDay.take()) return chatAnswer(cid, { err: "day" });
  chatBusy.on = true;
  log("chat start", v.phone, q.deep ? "opus" : "sonnet"); // 말 글자는 기록에 안 남김
  runChat({ exe, dataDir: DATA, nodeExe: process.execPath, mcpScript: path.join(HERE, "chat-mcp.mjs"), q, convs: chatConvs, onRead: chatProgress(cid) }, (r) => {
    chatBusy.on = false;
    log("chat done", r.err || "ok", r.ms ? Math.round(r.ms / 1000) + "s" : "");
    if (r.err) return chatAnswer(cid, { err: r.err, ...(r.resetAt ? { resetAt: r.resetAt } : {}) });
    const box = dataKey.sealText(chatAad(dev, cid, "a"), JSON.stringify({ t: r.answer, conv: q.conv, read: r.read, ms: r.ms, web: r.web || 0, src: r.src || [], cut: !!r.cut }));
    chatAnswer(cid, box ? { box } : { err: "fail" });
  });
}
// 폰이 이 PC를 보는 동안(서버가 소식 답에 chatWatch) 2초마다 가벼운 확인 — 보낸 말을 15초 소식까지 기다리지 않게
// 읽기만 하는 확인(GET) · 서버가 watch:false면 멈춤 · 실패가 이어지면 멈췄다가 다음 소식에서 다시
let chatWatchOn = false;
function chatWatch() {
  if (chatWatchOn || config.chat !== true) return;
  chatWatchOn = true;
  let fails = 0;
  const stop = () => { chatWatchOn = false; };
  const tick = async () => {
    if (config.chat !== true || relayCloned || !config.relay?.url || !config.relay.deviceToken) return stop();
    if (!chatBusy.on) {
      try {
        const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/chat/next", { headers: { authorization: `Bearer ${config.relay.deviceToken}` }, signal: AbortSignal.timeout(10_000) });
        if (!r.ok) throw new Error("http " + r.status);
        const j = await r.json(); fails = 0;
        if (j.chat && typeof j.chat === "object") handleChat(j.chat);
        if (j.watch !== true) return stop();
      } catch { if (++fails >= 3) return stop(); }
    }
    setTimeout(tick, fails ? 6000 : 2000);
  };
  setTimeout(tick, 2000);
}
async function runCommand(c) {
  if (!c?.id || executedCmds.has(c.id)) return;
  executedCmds.add(c.id);
  if (executedCmds.size > 200) executedCmds.delete(executedCmds.values().next().value);
  if (!c.createdAt || Date.now() - Date.parse(c.createdAt) > 15 * 60e3) return cmdReport(c.id, "failed", "너무 오래된 요청이라 실행하지 않음");
  if (winsecThreat() && !SAFE_WHEN_REMOTE_OFF.includes(c.action)) { log("remote action paused (windows security threat)", c.action, c.id); return cmdReport(c.id, "failed", WS_STOP_MSG); } // 끄기·멈춤·취소·다시 점검은 그대로
  if (config.remoteActions === false && !SAFE_WHEN_REMOTE_OFF.includes(c.action)) return cmdReport(c.id, "failed", "이 PC는 「폰에서 원격 조치 받기」가 꺼져 있어요(다시 켜기는 PC 앞에서 hb remote on)");
  // 위험한 조치는 이 PC가 믿는 폰의 서명이 있어야 실행(중계 서버가 털려도 가짜 명령은 거절)
  if (SIGNED_ACTIONS.includes(c.action) || AUTO_SCH_RE.test(c.action) || askCodeOf(c.action) || nowOf(c.action) || MC_PREF_RE.test(c.action) || c.action === WPICK_LIST || WPICK_RE.test(c.action) || c.action === DPICK_LIST || DPICK_RE.test(c.action)) {
    const v = await phoneKeys.verify(config.relay.deviceId, c);
    if (!v.ok) { log("remote action refused", c.action, c.id, v.why); return cmdReport(c.id, "failed", "서명이 맞지 않아 실행하지 않았어요 — " + v.why); }
    log("remote action signed by", v.phone);
  }
  // 원격 지우기 · PC 다시 시작은 지문·얼굴(패스키)까지 — 이 PC가 고정한 패스키로 직접 확인(고정한 게 없으면 옛 방식처럼 폰 서명만)
  // PC 다시 시작은 직접 보낼 때도, AI 요청을 승인할 때도(승인 서명의 ref = 요청 번호) — 2026-12-03 A1
  if (PK_ACTIONS.includes(c.action) && passkeys.count()) {
    let hosts = ["neverdownpc.com", "www.neverdownpc.com"]; try { const h = new URL(config.relay.url).hostname; hosts.push(h, "www." + h.replace(/^www\./, "")); } catch {} // 앱 주소는 한 주소(neverdownpc.com)로 모음(보안 점검)
    const text = passkeyChallengeText(config.relay.deviceId, c.auth?.ref, c.auth?.ts, c.action);
    let pv = passkeys.verify(c.pk, text, hosts);
    if (!pv.ok && pv.unknown) { await syncPasskeys(); pv = passkeys.verify(c.pk, text, hosts); } // 방금 이 폰에 만든 패스키 — 6시간 맞춤을 기다리지 않고 한 번 더(처음 본 것만 고정 · 「새 패스키를 믿기 시작했어요」 알림 그대로)
    if (!pv.ok) { log("remote " + c.action + " refused (passkey)", c.id, pv.why); return cmdReport(c.id, "failed", (c.action === "restart_pc" ? "지문·얼굴 확인이 맞지 않아 다시 시작하지 않았어요 — " : "지문·얼굴 확인이 맞지 않아 지우지 않았어요 — ") + pv.why); }
  }
  log("remote action", c.action, c.id);
  if (c.action === "restart_app" && !claudeAppInstalled()) return cmdReport(c.id, "failed", "이 PC엔 Claude 앱이 없어요 — 다시 켤 것이 없어요"); // 2026-11-28 Claude 없는 PC
  if (c.action === "restart_app") {
    cmdReport(c.id, "running");
    execFile("powershell.exe", ["-NoProfile", "-Command", PS_KILL_APP], { windowsHide: true, timeout: 30_000 }, () => {
      setTimeout(() => {
        spawn("explorer.exe", [`shell:AppsFolder\\${config.heal.claudeAppId}`], { detached: true, stdio: "ignore", windowsHide: true }).unref();
        setTimeout(() => execFile("powershell.exe", ["-NoProfile", "-Command", PS_PROCS], { windowsHide: true, timeout: 30_000 }, (err, out) => {
          let up = false;
          try { const j = JSON.parse(out.trim() || "[]"); up = (Array.isArray(j) ? j : [j]).some((p) => /\\WindowsApps\\Claude_|\\AnthropicClaude\\|\\app\\Claude\.exe$/i.test(p.ExecutablePath || "")); } catch {}
          cmdReport(c.id, up ? "done" : "failed", up ? "Claude 앱을 다시 켬" : "앱을 닫았지만 다시 켜진 것을 확인하지 못함");
        }), 20_000);
      }, 4000);
    });
    return;
  }
  if (c.action === WPICK_LIST) return wpickList(c); // 폰 앱에서 골라 정리하기 — 목록(잠가서)
  if (WPICK_RE.test(c.action)) return wpickRun(c); // 고른 번호만 정중히 닫기·세션 보관
  if (c.action === DPICK_LIST) return dpickList(c); // 폰 앱에서 디스크 골라 정리하기 — 목록(잠가서)
  if (DPICK_RE.test(c.action)) return dpickRun(c); // 고른 종류만 압축 보관·지우기
  if (Object.hasOwn(CODEX_ASK, c.action)) { // 폰에서 Codex 도우미에게 부탁 — 정해 둔 말만, 도우미 대화에
    if (!codexCli || codexRunning !== true) return cmdReport(c.id, "failed", "ChatGPT 앱이 꺼져 있어요 — 먼저 「ChatGPT 앱 다시 켜기」");
    if (!codexHelperThread) return cmdReport(c.id, "failed", "ChatGPT 도우미 대화가 없어요 — ChatGPT에 「NeverDownPC: 상태 알려 줘」를 한 번 보내 주세요");
    const m = CODEX_ASK[c.action], text = m[pcLang] || m.en;
    cmdReport(c.id, "running");
    execFile(codexCli, codexQueueArgs(codexHelperThread, text), { cwd: os.homedir(), windowsHide: true, timeout: 30_000 }, (err) => {
      if (err) log("codex queue", String(err.message || err).slice(0, 120));
      cmdReport(c.id, err ? "failed" : "done", err ? "ChatGPT에 보내지 못함" : "ChatGPT 도우미 대화에 보냄");
    });
    return;
  }
  { const askC = askCodeOf(c.action); if (askC) { // 도우미에게 바로 묻기: PC가 정해 둔 질문 글을 만들어 부탁 목록에 넣고 도우미를 깨움
    const text = askText(askC, pcLang);
    if (!text) return cmdReport(c.id, "failed", "모르는 질문");
    cmdReport(c.id, "running", "도우미에게 넣는 중");
    const it = addPending(DATA, { kind: "ask", q: askC, text });
    helperDeliver((ok, why) => {
      if (!ok) { markPending(DATA, it.id, "fail"); return cmdReport(c.id, "failed", why || "도우미에게 넣지 못했어요"); }
      askWatch = { q: askC, at: Date.now(), seen: false };
      cmdReport(c.id, "done", "도우미 세션에 넣었어요 — 답이 끝나면 알려 드려요");
    });
    return;
  } }
  { const nw = nowOf(c.action); if (nw) return nowRun(c, nw); } // 살리기 바로 하기(폰에서 서명해 누름) — 저절로 살리기와 같은 부탁을 지금 한 번
  if (c.action === "restart_codex") { // Codex 앱 다시 켜기(2026-11-26) — 켜져 있으면 Codex 앱(ChatGPT.exe, OpenAI.Codex 패키지)만 닫고 다시 켬
    cmdReport(c.id, "running");
    codexRelaunch(true, (up) => cmdReport(c.id, up ? "done" : "failed", up ? "ChatGPT 앱을 다시 켬" : "ChatGPT 앱을 켜 봤지만 켜진 것을 확인하지 못함"));
    return;
  }
  if (c.action === "restart_pc") {
    execFile("shutdown.exe", ["/r", "/t", "60", "/c", "Homebase: restart requested from phone (cancel from the phone within 1 minute)"], { windowsHide: true, timeout: 20_000 }, (err) => {
      if (err) return cmdReport(c.id, "failed", "다시 시작 명령이 거절됨: " + String(err.message || err).slice(0, 80));
      pendingRestartId = c.id;
      cmdReport(c.id, "running", "1분 뒤 다시 시작");
    });
    return;
  }
  if (c.action === "wake_peer") {
    // 서명의 대상(ref)이 중계가 넘긴 깨울 PC와 같아야 — 주소는 중계가 그 PC의 소식에서 채움
    if (!c.auth || c.auth.ref !== c.target) return cmdReport(c.id, "failed", "깨울 PC가 서명과 달라 보내지 않았어요");
    const macs = (Array.isArray(c.macs) ? c.macs : []).filter((m) => /^[0-9A-F]{2}([:-][0-9A-F]{2}){5}$/i.test(String(m))).slice(0, 4);
    if (!macs.length) return cmdReport(c.id, "failed", "깨울 주소가 없어요");
    sendMagic(macs).then(() => cmdReport(c.id, "done", "깨우기 신호 보냄"), (e) => cmdReport(c.id, "failed", "깨우기 신호를 보내지 못했어요: " + String(e.message || e).slice(0, 60)));
    return;
  }
  if (c.action === "recheck") {
    cmdReport(c.id, "running");
    readWinsec(); // 「다시 점검」 때 윈도 보안도 다시 봄
    doChecks(true).then(() => cmdReport(c.id, "done", "다시 점검함"));
    return;
  }
  if (c.action === "fix_wifi_power") {
    cmdReport(c.id, "running", "PC 화면에 관리자 허락 창을 띄움 — PC 앞에서 「예」를 눌러야 실행돼요");
    runWifiPowerFix(DATA, true, (state, msg) => { cmdReport(c.id, state, msg); doChecks(); });
    return;
  }
  // ── 끄기·멈춤(폰의 「NeverDownPC가 하는 일」) ──
  const prefDone = (msg) => { saveConfig(); cmdReport(c.id, "done", msg); try { pushRelay(); } catch {} };
  if (c.action === "pref_keepawake_on" || c.action === "pref_keepawake_off") { config.keepAwake = c.action.endsWith("_on"); updateAwake([]); return prefDone(config.keepAwake ? "AI 작업 중 잠들지 않게 — 켬" : "AI 작업 중 잠들지 않게 — 끔"); }
  if (c.action === "pref_codexhelper_on" || c.action === "pref_codexhelper_off") { config.codexHelper = c.action.endsWith("_on"); syncCodexSkill(true); return prefDone(config.codexHelper ? "ChatGPT에도 도우미 넣기 — 켬" : "ChatGPT에도 도우미 넣기 — 끔(ChatGPT(Codex) 스킬 폴더에서 지움)"); }
  if (c.action === "pref_progs_on" || c.action === "pref_progs_off") { config.myProgs = c.action.endsWith("_on"); setTimeout(checkAgents, 500); return prefDone(config.myProgs ? "내 프로그램 지켜보기 — 켬" : "내 프로그램 지켜보기 — 끔(서버의 이름·시각은 다음 소식에서 지워져요)"); }
  // 서버도 못 읽게 잠그기(2단계, 2026-11-26): 켜면 이름을 표식+상자로만 보냄 — 끄면 다시 글자 그대로(회원 선택)
  if (c.action === "pref_seal_on" || c.action === "pref_seal_off") {
    const on = c.action === "pref_seal_on";
    if (on && !dataKey.ready()) return cmdReport(c.id, "failed", "이 PC의 자료 열쇠를 만들지 못했어요");
    config.seal = on; dataKey.resetSent(); setTimeout(checkAgents, 500);
    return prefDone(on ? "서버도 못 읽게 잠그기 — 켬" : "서버도 못 읽게 잠그기 — 끔");
  }
  if (MC_PREF_RE.test(c.action)) { const r = applyMcPref(config, c.action); config.memClose = r.memClose; mcLow.since = null; return prefDone(r.msg); } // 메모리가 모자라면 고른 종류 닫기
  if (TIDY_PREF_RE.test(c.action)) { const r = applyTidyPref(config, c.action); config.tidy = r.tidy; if (c.action === "pref_tidy_off") wstat("off"); return prefDone(r.msg); } // 수시 정리(2026-11-27)
  if (c.action === "pref_chat_on" || c.action === "pref_chat_off") { // 앱 안에서 PC와 이야기하기(기본 끔)
    const on = c.action === "pref_chat_on";
    if (on && !dataKey.ready()) return cmdReport(c.id, "failed", "이 PC의 자료 열쇠를 만들지 못했어요");
    if (on && !findClaudeExe()) return cmdReport(c.id, "failed", "이 PC에서 Claude Code를 찾지 못했어요 — Claude 데스크톱 앱이 깔려 있어야 해요");
    config.chat = on;
    return prefDone(on ? "앱 안에서 PC와 이야기하기 — 켬" : "앱 안에서 PC와 이야기하기 — 끔");
  }
  if (c.action === "pref_names_on" || c.action === "pref_names_off") { config.showNames = c.action.endsWith("_on"); setTimeout(checkAgents, 500); return prefDone(config.showNames ? "세션·예약 작업 이름 보이기 — 켬" : "세션·예약 작업 이름 보이기 — 끔"); }
  if (c.action === "pref_usage_on" || c.action === "pref_usage_off") { // Claude 사용량 보기 — Claude 설정의 상태 줄을 걸거나 원래대로
    const on = c.action.endsWith("_on");
    if (on && !claudeAppInstalled() && !fs.existsSync(path.dirname(CLAUDE_SETTINGS))) { cmdReport(c.id, "failed", "이 PC엔 Claude가 없어 켜지 않았어요"); return; } // Claude 없는 PC에 Claude 설정 파일을 새로 만들지 않음(2026-11-28)
    let r; try { r = on ? enableMeter({ dataDir: DATA, command: meterCmd() }) : disableMeter({ dataDir: DATA }); } catch (e) { r = { ok: false, reason: String(e.message || e).slice(0, 60) }; }
    if (!r.ok) { cmdReport(c.id, "failed", "Claude 설정 파일을 읽을 수 없어 바꾸지 않았어요"); return; }
    config.usageMeter = on;
    if (on) setTimeout(() => pollCliUsage(true), 3000); else cliLogoutIfOurs({ dataDir: DATA }).catch(() => {}); // 끌 때: NeverDownPC가 열어 준 로그인이면 로그아웃
    return prefDone(on ? "Claude 사용량 보기 — 켬(PC의 Claude Code에 로그인돼 있으면 곧 숫자가 와요)" : "Claude 사용량 보기 — 끔(Claude 상태 줄을 원래대로)");
  }
  if (c.action === "pref_wake_on" || c.action === "pref_wake_off") { config.wakeForSched = c.action.endsWith("_on"); syncWake(wakeSched, true); return prefDone(config.wakeForSched ? "예약 작업 전에 PC 깨우기 — 켬" : "예약 작업 전에 PC 깨우기 — 끔"); }
  if (isAutoPref(c.action)) {
    // 잠금을 켠 PC: 폰은 예약 작업 id 대신 표식을 보냄 — 이 PC가 아는 작업 id 중 표식이 같은 것으로 바꿔 적고, 결과 글엔 표식만
    let act = c.action, tagArg = null, plain = null;
    const sm = AUTO_SCH_RE.exec(String(act));
    if (sm && isTag(sm[2])) {
      const cands = (Array.isArray(agentsState?.sched) ? agentsState.sched : lastSched || []).map((x) => x && x.id).concat(Array.isArray(config.auto?.schedIds) ? config.auto.schedIds : []);
      plain = dataKey.plainOf(sm[2], cands);
      if (!plain) return cmdReport(c.id, "failed", "이 PC가 모르는 예약 작업이에요");
      tagArg = sm[2]; act = act.slice(0, act.length - sm[2].length) + plain;
    }
    const r = applyAutoPref(config, act); if (!r) return cmdReport(c.id, "failed", "모르는 스위치"); config.auto = r.auto;
    return prefDone(tagArg ? String(r.msg).split(plain).join(tagArg) : r.msg);
  }
  if (c.action === "pref_relaunch_on" || c.action === "pref_relaunch_off") { config.heal.relaunchClaudeApp = c.action.endsWith("_on"); return prefDone(config.heal.relaunchClaudeApp ? "Claude 앱 다시 켜기 — 켬" : "Claude 앱 다시 켜기 — 끔"); }
  if (c.action === "pref_remote_off") { config.remoteActions = false; return prefDone("폰에서 원격 조치 받기 — 끔(다시 켜기는 PC 앞에서)"); }
  if (c.action === "rc_server_off") { config.rcServer.enabled = false; try { if (rcServers) { rcServers.stop?.(); rcServers = null; } } catch {} return prefDone("Claude 원격 서버 — 끔"); }
  if (c.action === "pause_1h" || c.action === "pause_night" || c.action === "pause_off") {
    if (c.action === "pause_off") config.pausedUntil = null;
    else { const d = new Date(); if (c.action === "pause_1h") d.setTime(d.getTime() + 3600e3); else { d.setHours(23, 59, 0, 0); } config.pausedUntil = d.toISOString(); }
    return prefDone(config.pausedUntil ? "측정 멈춤 — " + new Date(config.pausedUntil).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" }) + "까지" : "측정 다시 시작");
  }
  if (c.action === "wifi_power_restore") {
    cmdReport(c.id, "running", "PC 화면에 관리자 허락 창을 띄움 — PC 앞에서 「예」를 눌러야 실행돼요");
    runWifiPowerFix(DATA, "restore", (state, msg) => { cmdReport(c.id, state, msg); doChecks(); });
    return;
  }
  if (c.action === "uninstall") {
    try { if (config.usageMeter || meterInstalled()) disableMeter({ dataDir: DATA }); } catch {} // Claude 상태 줄을 원래대로(지우기 전에)
    cmdReport(c.id, "done", "이 PC에서 NeverDownPC를 지우는 중 — 예약 작업·파일·도우미 스킬");
    setTimeout(() => { try { pushRelay(); } catch {} }, 500);
    setTimeout(() => { spawn("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-File", path.join(HERE, "uninstall.ps1"), "-Quiet", ...(STORE.store ? ["-StorePackage", STORE.name] : [])], { detached: true, stdio: "ignore", windowsHide: true }).unref(); }, 4000);
    return;
  }
  if (c.action === "setup_ssd_health") {
    // 없앤 기능(11/22): 예전엔 관리자 예약 작업이 필요했음 — 이제 수집기가 관리자 권한 없이 1분마다 읽음
    cmdReport(c.id, "done", "이제 설정 없이 저절로 읽어요");
    return;
  }
  if (c.action === "cancel_restart") {
    execFile("shutdown.exe", ["/a"], { windowsHide: true, timeout: 20_000 }, (err) => {
      if (err) return cmdReport(c.id, "failed", "취소할 다시 시작이 없거나 이미 시작됨");
      if (pendingRestartId) { cmdReport(pendingRestartId, "canceled", "폰에서 취소함"); pendingRestartId = null; }
      cmdReport(c.id, "done", "다시 시작을 취소함");
    });
    return;
  }
  cmdReport(c.id, "failed", "허용되지 않은 조치");
}

// ── 계정 패스키 고정(원격 지우기 확인용) — 켜고 1분 뒤, 그다음 6시간마다 ──
const passkeys = createPasskeys(DATA, log);
async function syncPasskeys() {
  if (!config.relay?.url || !config.relay?.deviceToken) return;
  try {
    const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/device/passkeys", { headers: { authorization: `Bearer ${config.relay.deviceToken}` }, signal: AbortSignal.timeout(15_000) });
    if (!r.ok) return;
    const before = passkeys.count(), j = await r.json(), res = passkeys.pin(j.keys);
    const now = new Date().toISOString();
    if (res.added.length && before > 0) { const e = { src: "homebase", t: now, kind: "passkey_trusted", id: res.added.length, detail: { count: res.added.length } }; if (addEvent(e)) newSinceRelay.push(e); }
    if (res.mismatched.length) { const e = { src: "homebase", t: now, kind: "passkey_mismatch", id: res.mismatched.length, detail: { count: res.mismatched.length } }; if (addEvent(e)) newSinceRelay.push(e); }
    if (res.added.length) log("passkeys pinned", res.added.length);
  } catch (e) { log("passkey sync failed", String(e.message || e).slice(0, 80)); }
}
setTimeout(syncPasskeys, 60_000);
setInterval(syncPasskeys, 6 * 3600e3);
// ── 중계 서버(설정됐을 때만) ──────────────────────
// 보안 점검(2026-11): 서버로 보내는 값은 개인정보 처리방침 목록 안으로만 — PC 안 기록(events.jsonl)은 그대로
const WIN_PROGS = /^(trustedinstaller|svchost|musnotification|musnotifyicon|mousocoreworker|usoclient|wuauclt|winlogon|wininit|logonui|explorer|shutdown|csrss|services|lsass|runtimebroker|systemsettings|startmenuexperiencehost|shellexperiencehost|sihost|powershell|cmd|node)\.exe$/i;
function relayTool(t) { const s = String(t || ""); return /^mcp__/i.test(s) ? "MCP" : s.replace(/[^\w.-]/g, "").slice(0, 40); }
function relayEvent(e) {
  const u = e && config.evSalt ? evStableId(config.evSalt, e) : null; // 이름 잠금 표식이 바뀌어도 같은 사건은 같은 번호(잠그기 전 글자로 만듦)
  if (u) e = { ...e, u };
  if (!e || !e.detail || typeof e.detail !== "object") return e;
  const d = { ...e.detail };
  if (/^claude_/.test(e.kind || "")) delete d.message;
  if (typeof d.tool === "string") d.tool = relayTool(d.tool);
  if (e.kind === "restart_request" && typeof d.by === "string" && d.by && !WIN_PROGS.test(d.by)) d.by = "other"; // 윈도 자체 프로그램 이름만, 그 밖은 「기타」
  return { ...e, detail: d };
}
function relaySession(s0, names) {
  const { title, model, message, ...s } = s0 || {};
  for (const k of Object.keys(s)) if (k.startsWith("_")) delete s[k]; // _localId·_retryAt 등 — PC 안에서만
  if (s.src !== "app" && typeof s.session === "string") s.session = s.session.slice(-8); // 훅으로 받은 세션도 뒤 8자만
  return names && title ? { ...s, title } : s;
}
let lastRollPush = 0;
let relayCloned = false; // relayCloned: 서버가 「이 연결 열쇠가 다른 곳에서도 쓰였다」고 멈춘 상태(1분마다 다시 물어봄 — 폰에서 다시 이으면 1분 안에 소식)
// 소식 간격(⑤ 비용 줄이기 2026-11-23): 서버가 알려 준 초를 따름 — 폰 앱이 이 PC를 보고 있거나 주고받을 일이 있으면 15초, 아니면 60초. 옛 서버·실패면 30초
let relayNextS = 30, relayHeardAt = null; // relayHeardAt: 서버가 마지막으로 대답한 시각(오류 대답 포함) — 지킴이가 「대답이 아예 없음」을 가를 때
// 보내는 차례는 relayloop.mjs가 지킴 — 준비 중 예외·끝나지 않는 차례에도 다음 차례를 잡고, 2분 넘게 걸려 있으면 풀고 새로
const relayLoop = createRelayLoop({ run: runRelay, log });
function pushRelay() { return relayLoop.push(); }
function scheduleRelay(sec) { relayLoop.schedule(sec); } // 3~120초 — 서버가 명령을 넘긴 소식에만 3초라고 함
// 곧바로 한 번 보내기 — 보내는 중이면 끝난 뒤 한 번 더
function pushSoon() { relayLoop.soon(); }
// 잠금을 켠 PC는 이름을 표식으로 바꾸고 처음 보내는 표식만 상자를 같이(seal.mjs) — 꺼져 있으면 그대로
let namesResetAt = 0, sealSent = null;
function sealedJson(obj, onSent) {
  onSent(null);
  if (config.seal !== true || !config.relay?.deviceId || !dataKey.ready()) return JSON.stringify(obj);
  const r = sealBody(obj, dataKey, config.relay.deviceId), tags = Object.keys(r.names);
  if (tags.length) { r.body.names = Object.fromEntries(tags.slice(0, 200).map((t) => [t, r.names[t]])); onSent(tags.slice(0, 200)); }
  return JSON.stringify(r.body);
}
// 방금 보낸 것 보기(hb sent): 실제로 나가는 글자를 그대로 메모리에만(파일·기록에 안 씀) — 127.0.0.1 /api/sent
const lastSent = createSentStore();
function sentBody(s) { lastSent.record(s); return s; }
// 한 번 보내기 — 다음 차례까지의 초를 돌려줌(차례 잡기는 relayLoop가). 준비도 try 안에서 — 어디서 예외가 나도 꺼낸 것을 되돌려 놓음
async function runRelay() {
  if (!config.relay.url || !config.relay.deviceToken) return 30;
  let batch = [], results = [], keyRes = [], sentRamTop = [], roll = [], dkRes = [], dkWraps = [];
  let sentChecks = false, sentSpecs = false, sentHeal = false, sendRoll = false, chainPair = null;
  try {
    batch = newSinceRelay.splice(0, 200);
    results = cmdResults.splice(0, 20);
    keyRes = keyResults.splice(0, 20);
    sentChecks = checksDirty;
    sentSpecs = specsDirty;
    sentHeal = healDirty;
    sentRamTop = ramTopNew.splice(0, 20);
    // 1분 묶음은 5분에 한 번만 실어 보냄(중계 서버 쓰기 횟수 아끼기)
    sendRoll = Date.now() - lastRollPush >= 300_000;
    roll = sendRoll ? rollup.takeForRelay() : [];
    chainPair = chain.forBeat(); // 열쇠 복제 알아채기 — 이어 가는 값(먼저 파일에 적고 나서 보냄)
    dkRes = dkeyResults.splice(0, 20); dkWraps = dkeyWrapsDue();
    if (Date.now() - namesResetAt > 6 * 3600e3) { namesResetAt = Date.now(); dataKey.resetSent(); } // 이름 상자는 6시간마다 다시 올림(서버가 오래된 것부터 지웠을 수 있어서)
    const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/heartbeat", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${config.relay.deviceToken}` },
      body: sentBody(sealedJson({ ...(wolState ? { wol: wolState } : {}), ...(chainPair ? { chain: chainPair } : {}), status: summary(), agents: agentsState, events: batch.map(relayEvent), ...(sentHeal ? { heal: healDays.forRelay() } : {}), rollup: roll, cmdResults: results, keyResults: keyRes.length ? keyRes : undefined, ...(dkRes.length ? { dkeyResults: dkRes } : {}), ...(dkWraps.length ? { dkeyWraps: dkWraps } : {}), phoneKeys: phoneKeys.list().map((p) => p.id), phoneKeyFps: phoneKeys.fps(), checks: checksDirty ? lastChecks : undefined, specs: sentSpecs ? lastSpecs : undefined, ramTop: sentRamTop.length ? sentRamTop : undefined }, (n) => { sealSent = n; })),
      signal: AbortSignal.timeout(15_000),
    });
    relayHeardAt = new Date().toISOString(); // 대답은 왔음(오류여도) — 인터넷·서버 길은 살아 있음
    if (r.status === 409) { const jx = await r.json().catch(() => ({})); if (jx.error === "device_cloned") { if (!relayCloned) log("relay: this PC's connection key was used somewhere else - the relay paused this PC (remove it in the app and install again)"); relayCloned = true; throw new Error("device_cloned"); } }
    if (!r.ok) throw new Error("http " + r.status);
    relayCloned = false;
    if (sendRoll) lastRollPush = Date.now();
    lastRelayOkAt = new Date().toISOString();
    if (sentChecks) checksDirty = false;
    if (sentSpecs) specsDirty = false;
    const j = await r.json().catch(() => ({}));
    if (j.chain === "ok") chain.commit(chainPair);
    if (sentHeal && j.heal === "ok") { healDirty = false; healRetry = 0; } else if (sentHeal && ++healRetry > 20) { healDirty = false; healRetry = 0; } // 받지 못하는 서버면 20번 뒤 멈춤(다음 살린 일 때 다시)
    if (MC_MODES.includes(j.memClose) && j.memClose !== memCloseMode) { memCloseMode = j.memClose; config.memCloseMode = j.memClose; saveConfig(); log("memclose mode " + j.memClose); } // 메모리 닫기 서버 스위치(shadow · live · off)
    relayNextS = Number.isFinite(j.next) ? j.next : 30;
    if (j.dkey === "ok") for (const w of dkWraps) dataKey.markWrapped(w);
    if (sealSent && j.names === "ok") dataKey.markSent(sealSent); // 서버가 맡은 이름 상자는 다음부터 안 실음 // 서버가 맡았다고 한 것만 「감싸 줌」으로
    const regs = winsecThreat() ? [] : Array.isArray(j.keyRegs) ? j.keyRegs.slice(0, 10) : []; // 위협이 있으면 새 폰 열쇠를 받지 않음(서버가 15분 동안 들고 있음)
    for (const reg of regs) keyResults.push({ id: reg.id, ok: await withTimeout(phoneKeys.register(reg, config.relay?.deviceId), 10_000, "key check slow").catch((e) => { log("relay: phone key check", String(e.message || e).slice(0, 80)); return false; }) });
    if (Array.isArray(j.keyRevokes) && j.keyRevokes.length) { const gone = j.keyRevokes.map(String); if (phoneKeys.revoke(gone) > 0) { dataKey.forget(gone); dataKey.rotate(); } } // 폰을 지우면 자료 열쇠 새 판 — 남은 폰에만 다시 감쌈
    for (const r of winsecThreat() ? [] : Array.isArray(j.dkeyRegs) ? j.dkeyRegs.slice(0, 10) : []) { const v = await withTimeout(phoneKeys.dataReg(config.relay?.deviceId, r), 10_000, "data key check slow").catch((e) => { log("relay: data key check", String(e.message || e).slice(0, 80)); return null; }); if (!v) continue; dkeyResults.push({ id: String(r?.id || "").slice(0, 12), ok: !!v.ok, ...(v.why ? { why: v.why } : {}) }); }
    if (dkeyResults.length || (j.dkey === "ok" && dkeyWrapsDue(true))) setTimeout(pushRelay, 2000); // 옛 서버(dkey 모름)면 다시 보내지 않음
    if (regs.length || (Array.isArray(j.keyRevokes) && j.keyRevokes.length)) doChecks();
    for (const c of Array.isArray(j.commands) ? j.commands : []) runCommand(c);
    if (j.chat && typeof j.chat === "object") handleChat(j.chat); // 앱 안 대화 — 잠긴 말 하나
    if (j.chatWatch === true) chatWatch(); // 폰이 보는 중 — 2초마다 가벼운 확인
    if (keyResults.length) setTimeout(pushRelay, 2000);
    maybeRotate();
    return relayNextS;
  } catch (e) {
    if (roll.length) rollup.putBackForRelay(roll);
    cmdResults.unshift(...results);
    keyResults.unshift(...keyRes);
    dkeyResults.unshift(...dkRes);
    ramTopNew.unshift(...sentRamTop);
    newSinceRelay.unshift(...batch);
    if (newSinceRelay.length > 1000) newSinceRelay.splice(0, newSinceRelay.length - 1000);
    if (!relayCloned) log("relay push failed", String(e.message || e).slice(0, 120));
    relayNextS = relayCloned ? 60 : 30;
    return relayNextS;
  }
}
// ── 폰 열쇠·연결 코드·기기 토큰 교체 ──
const phoneKeys = createPhoneKeys(DATA, log);
const chain = createChain(DATA, log); // 열쇠 복제 알아채기(2026-11-26)
const keyResults = [];
// 서버도 못 읽게 — 자료 열쇠(2026-11-26): 자격 있는 폰마다 감싸서 서버에 맡김
const dataKey = createDataKey(DATA, log);
const dkeyResults = [];
function dkeyWrapsDue(peek = false) {
  const dev = config.relay?.deviceId; if (!dev || !dataKey.ready()) return peek ? false : [];
  const due = phoneKeys.dataPhones().filter((p) => dataKey.needsWrap(p.id, p.dpub));
  if (peek) return due.length > 0;
  return due.slice(0, 10).map((p) => dataKey.wrapFor(dev, p.id, p.dpub)).filter(Boolean);
}
// ── 윈도 보안 확인(2026-11-26): winsec.ps1(숫자·참거짓·시각만) → 상태 하나 · 바뀔 때만 사건 ──
let winsecNow = loadWinsec(DATA), winsecBusy = busyFlag("winsecBusy", 3 * 60e3, log);
function winsecThreat() { return !!winsecNow && winsecNow.s === "threat"; }
function readWinsec() {
  if (winsecBusy.on || process.platform !== "win32") return;
  winsecBusy.on = true;
  execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "winsec.ps1")], { windowsHide: true, timeout: 60_000 }, (err, out) => {
    winsecBusy.on = false;
    let raw = null; try { raw = JSON.parse(String(out || "").trim()); } catch {}
    const prev = winsecNow, r = winsecStep(prev, err ? null : raw);
    winsecNow = r.state; saveWinsec(DATA, winsecNow);
    let n = 0; for (const e of r.events) if (addEvent(e)) { newSinceRelay.push(e); n++; }
    if (!prev || prev.s !== winsecNow.s) log("windows security: " + winsecNow.s);
    if (n || !prev || prev.s !== winsecNow.s) pushSoon();
  });
}
// 윈도 업데이트 「다시 시작 기다림」 — 15분마다 레지스트리 표시만 읽음(관리자 권한 없음 · 다시 시작·미루기는 하지 않음)
let wuSt = loadWu(DATA), wuNow = null, wuBusy = false;
async function checkWu() {
  if (wuBusy) return;
  wuBusy = true;
  try {
    const r = await readWu();
    if (!r) return;
    const prev = wuNow, x = wuStep(wuSt, r.pending, Date.now(), r.ah);
    wuSt = x.st; wuNow = x.state; saveWu(DATA, wuSt);
    if (x.event && addEvent(x.event)) newSinceRelay.push(x.event);
    if (!!prev !== !!wuNow) { log("windows update restart pending: " + (wuNow ? "yes" : "no")); pushSoon(); }
  } finally { wuBusy = false; }
}
setTimeout(checkWu, 25_000); setInterval(checkWu, WU_EVERY_MS);
function isPaused() { return !!config.pausedUntil && Date.parse(config.pausedUntil) > Date.now(); }
setInterval(() => { if (config.pausedUntil && !isPaused()) { config.pausedUntil = null; saveConfig(); log("pause ended"); } }, 60e3);
// 시작 메뉴 「Uninstall NeverdownPC」 바로가기(설치본에서만, 없으면 한 번 만듦)
function ensureUninstallShortcut() {
  if (!fs.existsSync(path.join(HERE, "manifest.json")) || !fs.existsSync(path.join(HERE, "uninstall.ps1"))) return;
  const lnk = path.join(process.env.APPDATA || "", "Microsoft", "Windows", "Start Menu", "Programs", "Uninstall NeverdownPC.lnk");
  if (fs.existsSync(lnk)) return;
  const ps = "$s=(New-Object -ComObject WScript.Shell).CreateShortcut($env:APPDATA+'\\Microsoft\\Windows\\Start Menu\\Programs\\Uninstall NeverdownPC.lnk');$s.TargetPath='powershell.exe';$s.Arguments='-NoProfile -ExecutionPolicy Bypass -File \"'+$env:USERPROFILE+'\\.homebase\\app\\uninstall.ps1\"';$s.Description='Remove NeverdownPC from this PC';$s.Save()";
  execFile("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 30_000 }, (err) => log(err ? "uninstall shortcut failed" : "uninstall shortcut created"));
}
setTimeout(ensureUninstallShortcut, 20_000);
function saveConfig() { const t = CONFIG_PATH + ".tmp"; fs.writeFileSync(t, JSON.stringify({ ...config, relay: sealRelay(config.relay, dpCache) }, null, 2)); fs.renameSync(t, CONFIG_PATH); } // 연결 열쇠는 감싼 값만 파일에(DPAPI)
// 폰 연결 코드는 이 에이전트를 거쳐서 냄 — 이 PC가 낸 코드를 기억해야 새 폰 열쇠를 믿을 수 있음
// 폰 연결 코드 창(맨 위, 10분 뒤 저절로 닫힘) — 한글은 -EncodedCommand(UTF-16)로 넘김
function showCodeWindow(code, qrUrl = null) {
  const T = (ko, en) => K(ko, en);
  const c = String(code).replace(/\D/g, "").slice(0, 6);
  if (c.length !== 6) return false;
  const q = (t) => "'" + t.replace(/'/g, "''") + "'";
  if (qrUrl) { // QR 창: 큰 QR · 「10분 동안 한 번만 · 보여 주지 마세요」 · 숫자는 접어 둠(QR보다 덜 안전)
    let lines; try { lines = qrLines(qrUrl); } catch { lines = null; }
    if (lines) {
      const N = lines.length, cell = Math.max(4, Math.floor(260 / (N + 8))), side = (N + 8) * cell, W = Math.max(430, side + 60);
      const ps2 = [
        "Add-Type -AssemblyName System.Windows.Forms", "Add-Type -AssemblyName System.Drawing",
        "[System.Windows.Forms.Application]::EnableVisualStyles()",
        "$f = New-Object System.Windows.Forms.Form", "$f.Text = " + q(T("NeverDownPC — 폰 연결", "NeverDownPC — link a phone")), "$f.TopMost = $true", "$f.StartPosition = 'CenterScreen'",
        "$f.FormBorderStyle = 'FixedDialog'", "$f.MaximizeBox = $false", "$f.MinimizeBox = $false", "$f.ShowInTaskbar = $true",
        "$f.AutoScaleMode = 'Dpi'", "$f.ClientSize = New-Object System.Drawing.Size(" + W + ", " + (side + 190) + ")", "$f.Font = New-Object System.Drawing.Font('Malgun Gothic', 10)",
        "$a = New-Object System.Windows.Forms.Label", "$a.Text = " + q(T("폰 카메라로 이 QR을 찍으세요", "Scan this QR with your phone camera")), "$a.Font = New-Object System.Drawing.Font('Malgun Gothic', 12, [System.Drawing.FontStyle]::Bold)", "$a.TextAlign = 'MiddleCenter'", "$a.SetBounds(10, 10, " + (W - 20) + ", 28)",
        "$rows = @(" + lines.map((l) => "'" + l + "'").join(",") + ")",
        "$bmp = New-Object System.Drawing.Bitmap(" + side + ", " + side + ")", "$g = [System.Drawing.Graphics]::FromImage($bmp)", "$g.Clear([System.Drawing.Color]::White)",
        "for ($y = 0; $y -lt $rows.Length; $y++) { $r = $rows[$y]; for ($x = 0; $x -lt $r.Length; $x++) { if ($r[$x] -eq '1') { $g.FillRectangle([System.Drawing.Brushes]::Black, (($x + 4) * " + cell + "), (($y + 4) * " + cell + "), " + cell + ", " + cell + ") } } }",
        "$g.Dispose()",
        "$p = New-Object System.Windows.Forms.PictureBox", "$p.Image = $bmp", "$p.SizeMode = 'Normal'", "$p.SetBounds(" + Math.floor((W - side) / 2) + ", 44, " + side + ", " + side + ")",
        "$m = New-Object System.Windows.Forms.Label", "$m.Text = " + q(T("10분 동안 한 번만 · AI나 다른 사람에게 보여 주지 마세요", "Works once, for 10 minutes · don't show it to AI or anyone else")), "$m.TextAlign = 'MiddleCenter'", "$m.SetBounds(10, " + (side + 50) + ", " + (W - 20) + ", 24)",
        "$c = New-Object System.Windows.Forms.Label", "$c.Text = " + q(c.slice(0, 3) + " " + c.slice(3)), "$c.Font = New-Object System.Drawing.Font('Segoe UI', 20, [System.Drawing.FontStyle]::Bold)", "$c.TextAlign = 'MiddleCenter'", "$c.SetBounds(10, " + (side + 106) + ", " + (W - 20) + ", 40)", "$c.Visible = $false",
        "$l = New-Object System.Windows.Forms.LinkLabel", "$l.Text = " + q(T("카메라가 안 되면 — 숫자로(QR보다 덜 안전해요)", "Camera not working? Use a number (less safe than QR)")), "$l.TextAlign = 'MiddleCenter'", "$l.SetBounds(10, " + (side + 78) + ", " + (W - 20) + ", 24)", "$l.Add_LinkClicked({ $c.Visible = $true; $l.Visible = $false })",
        "$ok = New-Object System.Windows.Forms.Button", "$ok.Text = " + q(T("닫기", "Close")), "$ok.SetBounds(" + (W - 110) + ", " + (side + 148) + ", 90, 32)", "$ok.Add_Click({ $f.Close() })", "$f.AcceptButton = $ok",
        "$f.Controls.AddRange(@($a, $p, $m, $l, $c, $ok))",
        "$t = New-Object System.Windows.Forms.Timer", "$t.Interval = 600000", "$t.Add_Tick({ $f.Close() })", "$t.Start()",
        "$f.Add_Shown({ $f.Activate() })", "[void]$f.ShowDialog()",
      ].join("\n");
      try {
        const p = spawn("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(ps2, "utf16le").toString("base64")], { stdio: "ignore", windowsHide: false });
        p.on("error", () => {}); p.unref(); log("phone link QR window shown"); return true;
      } catch { /* 아래 숫자 창으로 */ }
    }
  }
  const ps = [
    "Add-Type -AssemblyName System.Windows.Forms", "Add-Type -AssemblyName System.Drawing",
    "[System.Windows.Forms.Application]::EnableVisualStyles()",
    "$f = New-Object System.Windows.Forms.Form", "$f.Text = 'NeverDownPC'", "$f.TopMost = $true", "$f.StartPosition = 'CenterScreen'",
    "$f.FormBorderStyle = 'FixedDialog'", "$f.MaximizeBox = $false", "$f.MinimizeBox = $false", "$f.ShowInTaskbar = $true",
    "$f.AutoScaleMode = 'Dpi'", "$f.ClientSize = New-Object System.Drawing.Size(430, 236)", "$f.Font = New-Object System.Drawing.Font('Malgun Gothic', 10)",
    "$a = New-Object System.Windows.Forms.Label", "$a.Text = " + q(T("폰 연결 코드", "Phone link code")), "$a.SetBounds(20, 16, 390, 24)",
    "$b = New-Object System.Windows.Forms.Label", "$b.Text = " + q(c.slice(0, 3) + " " + c.slice(3)), "$b.Font = New-Object System.Drawing.Font('Segoe UI', 30, [System.Drawing.FontStyle]::Bold)", "$b.TextAlign = 'MiddleCenter'", "$b.SetBounds(20, 44, 390, 64)",
    "$m = New-Object System.Windows.Forms.Label", "$m.Text = " + q(T("폰의 NeverDownPC에 넣으세요. 10분 동안 한 번만 쓸 수 있어요.", "Enter it in NeverDownPC on your phone. Works once, for 10 minutes.")) + " + [Environment]::NewLine + " + q(T("이 숫자를 AI나 다른 사람에게 알려 주지 마세요.", "Don't share this number with AI or anyone else.")), "$m.SetBounds(20, 114, 390, 64)",
    "$ok = New-Object System.Windows.Forms.Button", "$ok.Text = " + q(T("확인", "OK")), "$ok.SetBounds(320, 188, 90, 32)", "$ok.Add_Click({ $f.Close() })", "$f.AcceptButton = $ok",
    "$f.Controls.AddRange(@($a, $b, $m, $ok))",
    "$t = New-Object System.Windows.Forms.Timer", "$t.Interval = 600000", "$t.Add_Tick({ $f.Close() })", "$t.Start()",
    "$f.Add_Shown({ $f.Activate() })", "[void]$f.ShowDialog()",
  ].join("\n");
  try {
    const p = spawn("powershell.exe", ["-NoProfile", "-STA", "-ExecutionPolicy", "Bypass", "-WindowStyle", "Hidden", "-EncodedCommand", Buffer.from(ps, "utf16le").toString("base64")], { stdio: "ignore", windowsHide: false }); // 에이전트가 살아 있는 동안 창 유지(10분 뒤 저절로 닫힘)
    p.on("error", () => {});
    p.unref();
    log("phone code window shown");
    return true;
  } catch { return false; }
}
async function issuePhoneCode() {
  if (!config.relay.url || !config.relay.deviceToken) return { error: "no_relay" };
  const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/phone-codes", { method: "POST", headers: { authorization: `Bearer ${config.relay.deviceToken}`, "x-ndpc-chain": chain.header() }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) return { error: "http " + r.status };
  const j = await r.json();
  phoneKeys.rememberCode(j.code);
  // QR 폰 연결(2026-11 보안 계획): 128비트 비밀 → 주소의 # 뒤(서버로 안 감) · 서버엔 sha256(sha256("pair|"+비밀))만
  let qr = null;
  try {
    const secret = crypto.randomBytes(16).toString("base64url"), proof = crypto.createHash("sha256").update("pair|" + secret).digest("hex");
    const ph = crypto.createHash("sha256").update(proof).digest("hex");
    const r2 = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/pair/start", { method: "POST", headers: { authorization: `Bearer ${config.relay.deviceToken}`, "content-type": "application/json", "x-ndpc-chain": chain.header() }, body: JSON.stringify({ ph }), signal: AbortSignal.timeout(15_000) });
    if (r2.ok) { phoneKeys.rememberCode(secret); qr = config.relay.url.replace(/\/$/, "") + "/app/#pair=" + secret; }
  } catch (e) { log("pair start failed", String(e.message || e).slice(0, 80)); }
  return { code: j.code, qr, expiresAt: j.expiresAt, url: config.relay.url.replace(/\/$/, "") + "/app/" };
}
// 기기 토큰은 30일마다 새것으로(중계 서버가 옛 토큰도 10분 동안 받아 줌 — 저장 실패 대비)
let rotating = false;
async function maybeRotate() {
  const last = Date.parse(config.relay.rotatedAt || 0) || 0;
  if (rotating || !config.relay.deviceToken || Date.now() - last < 30 * 86400e3) return;
  rotating = true;
  try {
    const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/device/rotate", { method: "POST", headers: { authorization: `Bearer ${config.relay.deviceToken}`, "x-ndpc-chain": chain.header() }, signal: AbortSignal.timeout(15_000) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.deviceToken) { config.relay.deviceToken = j.deviceToken; config.relay.rotatedAt = new Date().toISOString(); saveConfig(); log("device token rotated"); }
  } catch (e) { log("rotate failed", String(e).slice(0, 120)); } finally { rotating = false; }
}

// 이 PC 안의 Claude 세션이 조치를 「요청」 — 중계 서버에 승인 대기로 올라가고 폰에서 승인해야 실행
async function requestAction(action, reason) {
  if (!config.relay.url || !config.relay.deviceToken) return { error: "no_relay" };
  const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/device/request", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.relay.deviceToken}`, "x-ndpc-chain": chain.header() }, body: JSON.stringify({ action, reason }), signal: AbortSignal.timeout(15_000) });
  return r.json().catch(() => ({ error: "http " + r.status }));
}

// ── 내 PC 사양(하루 한 번) · RAM이 80% 넘을 때 무엇이 많이 썼나(10분에 한 번까지) ──
let lastSpecs = null, specsDirty = false, lastRamTopAt = 0, ramTopBusy = busyFlag("ramTopBusy", 3 * 60e3, log);
const ramTopNew = [];
const RAMTOP_PATH = path.join(DATA, "ramtop.jsonl");
function runPsJson(file) {
  return new Promise((resolve) => execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, file)], { windowsHide: true, timeout: 90_000, maxBuffer: 4 << 20 }, (err, out) => { try { resolve(JSON.parse(String(out).trim())); } catch { resolve(null); } }));
}
// 사양 + SSD 온도·수명(있으면 — 관리자 예약 작업이 쓴 파일)
const SSD_PATH = path.join(DATA, "ssd-health.json");
let ssdMtime = 0;
// SSD 건강 기록: 수집기가 1분마다 NVMe 건강 기록을 읽어 넘김(관리자 권한 없음). 5분마다 ssd-health.json에 적고,
// SSD가 직접 센 「경고 온도 넘은 시간」이 늘면 사건 ssd_overheat(늘어난 분 · 위험 온도 분 · 지금 온도). 숫자·모델 이름만.
let nvmePrev = null, nvmeWrittenAt = 0;
function noteNvme(list) {
  const disks = (Array.isArray(list) ? list : []).slice(0, 8).map((d) => ({ model: String(d.model || "").slice(0, 60), sizeGb: d.sizeGb ?? null, tempC: d.tempC ?? null, warnC: d.warnC || null, critC: d.critC || null, spare: d.spare ?? null, wearPct: d.wearPct ?? null, warnMin: Number(d.warnMin) || 0, critMin: Number(d.critMin) || 0 }));
  if (!disks.length) return;
  if (!nvmePrev) { try { nvmePrev = JSON.parse(fs.readFileSync(SSD_PATH, "utf8").replace(/^\uFEFF/, "")); } catch { nvmePrev = null; } }
  const sum = (o, k) => (o?.disks || []).reduce((a, d) => a + (Number(d[k]) || 0), 0);
  const dw = sum({ disks }, "warnMin") - sum(nvmePrev, "warnMin"), dc = sum({ disks }, "critMin") - sum(nvmePrev, "critMin");
  const changed = nvmePrev?.src === "nvme" && (dw !== 0 || dc !== 0);
  if (nvmePrev?.src === "nvme" && dw > 0) {
    const hot = Math.max(...disks.map((d) => d.tempC ?? -1));
    const e = { src: "homebase", t: new Date().toISOString(), kind: "ssd_overheat", id: 0, detail: { minutes: dw, ...(dc > 0 ? { critMinutes: dc } : {}), ...(hot >= 0 ? { tempC: hot } : {}) } };
    if (addEvent(e)) newSinceRelay.push(e);
  }
  const rec = { at: new Date().toISOString(), src: "nvme", disks };
  if (changed || !nvmePrev || nvmePrev.src !== "nvme" || Date.now() - nvmeWrittenAt > 5 * 60e3) {
    try { fs.writeFileSync(SSD_PATH, JSON.stringify(rec)); nvmeWrittenAt = Date.now(); } catch {}
    if (lastSpecs) { lastSpecs.ssd = { at: rec.at, disks }; specsDirty = true; }
  }
  nvmePrev = rec;
}
function readSsd() { try { const st = fs.statSync(SSD_PATH); ssdMtime = st.mtimeMs; const j = JSON.parse(fs.readFileSync(SSD_PATH, "utf8").replace(/^﻿/, "")); return { at: j.at, disks: (j.disks || []).slice(0, 8) }; } catch { return null; } }
async function readSpecs() { const sp = await runPsJson("specs.ps1"); if (sp) { lastSpecs = { at: new Date().toISOString(), ...sp, ssd: readSsd() }; specsDirty = true; } }

function maybeRamTop(o) {
  if (ramTopBusy.on || o.memAvailMb == null || !o.memTotalMb) return;
  const used = o.memTotalMb - o.memAvailMb;
  if (used < o.memTotalMb * 0.8 || Date.now() - lastRamTopAt < 10 * 60e3) return;
  ramTopBusy.on = true; lastRamTopAt = Date.now();
  runPsJson("ramtop.ps1").then((g) => {
    if (!g) return;
    const snap = { t: new Date().toISOString(), usedMb: used, totalMb: o.memTotalMb, groups: (Array.isArray(g) ? g : [g]).slice(0, 10) };
    ramTopNew.push(snap);
    lastRamSnap = snap;
    if (ramTopNew.length > 50) ramTopNew.shift();
    try { fs.appendFileSync(RAMTOP_PATH, JSON.stringify(snap) + "\n"); } catch {}
  }).finally(() => { ramTopBusy.on = false; });
}

// ── 로컬 AI 서버 확인(Ollama · LM Studio) ──
// 1분마다 이 PC 안(127.0.0.1)의 정해 둔 문 두 개에 물어보고(localai.mjs — 대답이 왔는지만, 내용은 버림) 종류·대답 여부·시각만 보냄.
// 30분 넘게 잘 대답하던 서버가 10분 넘게 조용하면 사건 localai_down 한 번, 다시 대답하면 localai_up 한 번
// ── Codex(윈도) 지켜보기 ── 깔린 PC만 · 1분마다 기록(DB) 읽기 · 앱 켜짐은 30초 프로세스 확인 때
const PS_KILL_CODEX = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter \"Name='ChatGPT.exe'\" | Where-Object { $_.ExecutablePath -like ($env:ProgramFiles + '\\WindowsApps\\OpenAI.Codex_*') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }";
const CODEX_MEM = path.join(DATA, "codex-sched.json");
const CODEX_RC_MEM = path.join(DATA, "codex-rc.json"); // 폰 연결 끊김을 이미 알렸는지(다시 켜져도 같은 끊김을 또 알리지 않게)
let codexRcMem = (() => { try { return JSON.parse(fs.readFileSync(CODEX_RC_MEM, "utf8")); } catch { return {}; } })();
let codexNow = null, codexMem = (() => { try { return JSON.parse(fs.readFileSync(CODEX_MEM, "utf8")); } catch { return {}; } })();
let codexHelperThread = null, codexCli = null; // Codex 도우미 대화 번호·codex.exe 자리(PC 안에서만)
let codexRunning = null, codexStartedAt = null, codexOffSince = null, codexOffStreak = 0, codexPrevSess = null, codexReadAt = 0, codexBusy = busyFlag("codexBusy", 3 * 60e3, log);
// Codex 앱 켜기(kill: 켜져 있으면 먼저 닫음) → 20초 뒤 켜졌는지 확인해 done(true|false)
function codexRelaunch(kill, done) {
  const start = () => {
    spawn("explorer.exe", [`shell:AppsFolder\\${CODEX_APP_ID}`], { detached: true, stdio: "ignore", windowsHide: true }).unref();
    setTimeout(() => execFile("powershell.exe", ["-NoProfile", "-Command", PS_PROCS], { windowsHide: true, timeout: 30_000 }, (err, out) => {
      let up = false;
      try { const j = JSON.parse(out.trim() || "[]"); up = (Array.isArray(j) ? j : [j]).some((p) => CODEX_EXE_RE.test(p.ExecutablePath || "")); } catch {}
      done(up);
      setTimeout(checkAgents, 2000);
    }), 20_000);
  };
  if (!kill) return start();
  execFile("powershell.exe", ["-NoProfile", "-Command", PS_KILL_CODEX], { windowsHide: true, timeout: 30_000 }, () => setTimeout(start, 3000));
}
// ── 저절로 살리기 ──
// 켠 조치만 · 하루 한도 · 두 번 실패하면 그날 멈춤 · PC 앞에서 쓰는 중이면 미룸 · 결과는 사건 auto_done(종류·결과만)
let autoMem = loadAutoMem(DATA);
const autoBusyNow = {}, autoBusyBy = {}; // autoBusyBy: 하는 중인 조치를 누가 시작했나(auto 저절로 살리기 · phone 폰에서 누름) — 폰이 「이미 하는 중」을 실패가 아니라 진행으로 보여 줌
function autoRecord(act, res, extra) {
  const r = autoNote(autoMem, act, res, Date.now(), extra);
  autoMem = r.mem; saveAutoMem(DATA, autoMem);
  let n = 0; for (const e of r.events) if (addEvent(e)) { newSinceRelay.push(e); n++; }
  if (n) pushSoon();
}
// after(결과): ok · fail · busy(사람이 쓰는 중 — 미룸) · skip(꺼짐·한도·멈춤)
function autoRun(act, enabled, needIdle, doIt, after) {
  if (autoBusyNow[act]) return;
  if (winsecThreat()) { if (after) after("skip"); return; } // 윈도 보안이 찾은 위협이 있으면 저절로 살리기도 멈춤
  const g = autoGate(autoMem, act, Date.now(), enabled && autoPrefs(config).on);
  if (!g.go) { if (g.why === "limit") autoRecord(act, "limit"); if (after) after("skip"); return; }
  autoBusyNow[act] = true;
  autoBusyBy[act] = "auto";
  const go = () => { log("auto: " + act); doIt((ok, extra) => { autoBusyNow[act] = false; if (ok === null) { log("auto: " + act + " — no approval in the helper session, nothing done (not counted)"); if (after) after("skip"); return; } autoRecord(act, ok ? "ok" : "fail", extra); if (after) after(ok ? "ok" : "fail"); }); }; // null = 허락이 없어 안 함(실패로 안 셈)
  if (!needIdle) return go();
  idleMs((ms) => { if (userBusy(ms)) { autoBusyNow[act] = false; log("auto: " + act + " — someone is using the PC, later"); if (after) after("busy"); return; } go(); });
}
let cxAuto = { tries: 0, at: 0 }, cxRcTried = null;
// ── 도우미 세션에 부탁 넣기 — 할 일은 auto-pending.json에, 메시지는 「hb auto-pending을 보라」 한 줄만 ──
let claudeExe = null, claudeExeAt = 0, peerBusy = busyFlag("peerBusy", 5 * 60e3, log);
function helperDeliver(cb) {
  if (winsecThreat()) return cb(false, WS_STOP_MSG); // 위협이 있으면 도우미에 부탁 넣기도 멈춤
  if (!claudeExe || Date.now() - claudeExeAt > 3600e3) { claudeExe = findClaudeExe(); claudeExeAt = Date.now(); }
  if (!claudeExe) return cb(false, "이 PC에서 Claude Code를 찾지 못했어요");
  try { helperLink(); } catch {}
  if (!helperLocal) return cb(false, "도우미 세션이 없어요");
  const name = liveSessionName(helperLocal); // 꺼져 있으면(정전·앱 다시 켜짐·오래 쉼 뒤) 이름이 없음 — 화면 없는 Claude Code로는 꺼진 세션을 못 깨움(번호로 보내도 「닿을 수 없음」)
  if (!name) { log("peer → helper skipped: helper session is not running (asleep) — open it once, or ask from the phone (a new session becomes the helper)"); helperFailNote("asleep"); return cb(false, "도우미 세션이 멈춰 있어요"); }
  if (peerBusy.on) return setTimeout(() => helperDeliver(cb), 20_000);
  peerBusy.on = true;
  sendToSession({ exe: claudeExe, name, text: WAKE[pcLang] || WAKE.en, dataDir: DATA }, (ok, out) => {
    peerBusy.on = false;
    log("peer → helper " + (ok ? "sent" : "failed: " + String(out).replace(/\s+/g, " ").slice(0, 100)));
    helperFailNote(ok ? null : "send");
    cb(ok, ok ? "" : "도우미에게 보내지 못했어요");
  });
}
// 도우미에게 부탁 넣기 연속 실패 — PC 안 설정에만(서버로 안 감) · hb status가 보여 줌 · 되면 지움
function helperFailNote(why) {
  const was = config.helperFail;
  if (!why) { if (was) { log("peer → helper ok again after " + was.n + " failure(s)"); delete config.helperFail; saveConfig(); } return; }
  config.helperFail = { n: ((was && was.n) | 0) + 1, since: (was && was.since) || new Date().toISOString(), why };
  saveConfig();
}
const pendWait = new Map(), pendSeen = new Set();
// 넣은 부탁마다: 조치 · 폰에서 누름 · 넣은 시각 · 도우미가 Claude의 허락 창을 기다리는지(perm — 실패로 안 셈)
const pendMeta = new Map(), PEND_ACT = { rc: "claude_rc", login: "claude_login", limit: "claude_limit", power: "claude_power", sched: "claude_sched", tidy: "claude_tidy" };
const PERM_WAIT_MS = 60 * 60e3; // 허락을 기다리면 넣은 뒤 60분까지 기다림(사람이 폰에서 늦게 볼 수 있어서)
function pendTrack(it, act, phone) { if (!pendMeta.has(it.id)) pendMeta.set(it.id, { act, phone: !!phone, at: Date.now(), item: it, perm: false }); else if (phone) pendMeta.get(it.id).phone = true; }
// 허락을 기다렸던 예약 작업 부탁: 넣은 뒤 그 작업이 실제로 다시 돌았으면(heal_sched_rerun) 된 것으로 셈
function permRan(m) {
  const it = m && m.item; if (!it || it.kind !== "sched") return false;
  const ids = new Set([it.task, ...(Array.isArray(it.tasks) ? it.tasks : [])].filter(Boolean));
  return events.some((e) => e && e.kind === "heal_sched_rerun" && e.detail && ids.has(e.detail.task) && Date.parse(e.t) >= m.at - 60e3);
}
// 15분 안에 소식이 없으면 실패 — 도우미가 허락을 기다리면 60분까지 기다리고, 그래도 끝 소식이 없으면 실제로 돌았는지 보고(돌았으면 된 것) · 아니면 null(허락이 없어 안 함 — 실패로 안 셈)
function pendExpire(id) {
  const d = pendWait.get(id), m = pendMeta.get(id);
  if (!d) { pendMeta.delete(id); return; }
  if (m && m.perm && Date.now() - m.at < PERM_WAIT_MS) { setTimeout(() => pendExpire(id), Math.max(5e3, m.at + PERM_WAIT_MS - Date.now())); return; }
  pendWait.delete(id); pendMeta.delete(id); markPending(DATA, id, "expired");
  d(m && m.perm ? (permRan(m) ? true : null) : false);
}
// 도우미가 Claude의 허락 창을 기다리면 기다리는 부탁마다 한 번 알림(auto_done perm) — 허락은 회원 몫이라 허용 규칙은 건드리지 않음
function permCheck(now = Date.now()) {
  const pa = helperLocal ? openReqBySession.get(helperLocal) : null;
  if (!pa) return;
  for (const [id, m] of pendMeta) {
    if (m.perm || !pendWait.has(id) || !m.act || pa < m.at - 60e3) continue;
    m.perm = true;
    const t = new Date(now).toISOString(), e = { src: "homebase", t, kind: "auto_done", id: "auto:" + m.act + "@" + t.slice(0, 16) + ":perm" + (m.phone ? ":p" : ""), detail: { a: m.act, r: "perm", ...(m.phone ? { by: "phone" } : {}) } };
    if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
    log("auto: " + m.act + " — the helper is waiting for Claude's approval (not counted as a failure)");
  }
}
// autoRun의 할 일: 부탁 목록에 넣고 도우미를 깨움 → 도우미가 hb auto-done으로 끝을 적으면 done(결과) · 15분 안에 소식이 없으면 실패(허락 기다림은 pendExpire)
function autoPend(item, onSent) { // onSent(넣었나): 도우미에게 넣은 결과를 기다려야 하는 곳(폰 골라서 정리하기)
  return (done) => {
    const it = addPending(DATA, item);
    pendWait.set(it.id, done); pendTrack(it, PEND_ACT[item.kind], false);
    helperDeliver((ok) => { if (onSent) onSent(ok); if (!ok && pendWait.get(it.id)) { pendWait.delete(it.id); pendMeta.delete(it.id); markPending(DATA, it.id, "fail"); done(false); } });
    setTimeout(() => pendExpire(it.id), 15 * 60e3);
  };
}
function pollPending() {
  for (const x of takeDone(DATA, pendSeen)) { pendSeen.add(x.id); const d = pendWait.get(x.id); if (d) { pendWait.delete(x.id); pendMeta.delete(x.id); d(x.res === "ok", x.n); } }
  try { permCheck(); } catch (e) { log("perm", String(e).slice(0, 120)); }
}

// ── 살리기 바로 하기 — 폰에서 서명해 누른 것만(now_*) · 정해 둔 6가지 · AI는 요청 못 함 ──
// 저절로 살리기와 같은 부탁(auto-pending)·같은 하루 한도·두 번 실패 그날 멈춤 · 사람이 직접 눌렀으니 「최근 5분 PC 사용 미룸」·켜기 스위치는 안 봄
// 세션·작업은 이 PC 안에서 찾음(번호·제목은 서버를 거치지 않음) · 결과는 auto_done에 by: "phone" 하나만 더함
const NOW_ASLEEP = "도우미 세션이 멈춰 있어요", NOW_BUSY = "이미 하는 중이에요", NOW_PERM = "도우미가 허락을 기다려요"; // 폰 앱이 이 글 앞머리로 진행 칸을 고름(바꾸면 app.js askPoll도)
function nowRun(c, nw) {
  const act = nw.act, now = Date.now(), note = (r) => autoRecord(act, r, { by: "phone" });
  const g = autoGate(autoMem, act, now, true);
  if (!g.go) return cmdReport(c.id, "failed", g.why === "stop" ? "오늘 두 번 실패해 멈췄어요 — 내일 다시 해요" : "오늘 할 수 있는 횟수를 다 썼어요");
  if (autoBusyNow[act]) { // 이미 하는 중 — 실패가 아니라 진행(폰은 그 조치의 결과 사건을 이어서 봄) · 횟수·실패에 안 셈
    const pm = [...pendMeta.values()].some((m) => m.act === act && m.perm);
    return cmdReport(c.id, "done", pm ? NOW_PERM : NOW_BUSY + (autoBusyBy[act] === "phone" ? " — 먼저 누른 것" : " — 저절로 살리기"));
  }
  if (claudeLimitUntil(nowSessions, now)) return cmdReport(c.id, "failed", "Claude 사용 한도 중이라 도우미가 대답할 수 없어요 — 풀린 뒤에 해 주세요");
  let item = { kind: nw.kind };
  if (nw.kind === "rc") {
    const ids = nowSessions.filter((q) => q && q.rcLost && /^local_[\w-]{8,72}$/.test(q.localId || "")).map((q) => q.localId).slice(0, 10);
    if (!ids.length) return cmdReport(c.id, "failed", "Remote Control이 끊긴 세션이 없어요 — 이미 돌아왔어요");
    item.ids = ids;
  } else if (nw.kind === "sched" || nw.kind === "rerun") {
    const mine = (Array.isArray(lastSched) ? lastSched : []).filter((x) => x && x.id && x.on !== false && x.app !== "codex" && x.app !== "cowork");
    let tasks;
    if (nw.kind === "sched") {
      let id = nw.task;
      if (isTag(id)) id = dataKey.plainOf(id, mine.map((x) => x.id)); // 잠금을 켠 PC: 폰은 표식을 보냄 — 이 PC가 아는 작업 id로
      tasks = id && mine.some((x) => x.id === id) ? [id] : [];
    } else tasks = mine.filter((x) => x.last && x.last.result === "limited" && (!x.last.until || (now - Date.parse(x.last.until) >= 0 && now - Date.parse(x.last.until) < 86400e3))).map((x) => x.id).slice(0, 5); // 한도로 헛돈 작업 — 폰 「지금 다시 돌리기」와 같은 셈
    if (!tasks.length) return cmdReport(c.id, "failed", "이 PC가 모르는 예약 작업이에요");
    item = { kind: "sched", task: tasks[0], ...(tasks.length > 1 ? { tasks } : {}) };
  }
  autoBusyNow[act] = true; autoBusyBy[act] = "phone";
  cmdReport(c.id, "running", "도우미에게 넣는 중");
  log("now: " + act + " (pressed on the phone)");
  const it = addPending(DATA, item), prev = pendWait.get(it.id);
  pendTrack(it, act, true);
  let over = false;
  const fin = (ok) => { if (over) return; over = true; autoBusyNow[act] = false; if (ok === null) { log("now: " + act + " — no approval in the helper session, nothing done (not counted)"); return; } note(ok ? "ok" : "fail"); }; // null = 허락이 없어 안 함(실패로 안 셈)
  pendWait.set(it.id, (ok, n) => { if (prev) prev(ok, n); fin(ok); });
  helperDeliver((ok, why) => {
    if (ok) return cmdReport(c.id, "done", "도우미 세션에 넣었어요");
    if (pendWait.get(it.id) && !prev) { pendWait.delete(it.id); pendMeta.delete(it.id); markPending(DATA, it.id, "fail"); }
    if (why === NOW_ASLEEP) { // 도우미가 잠듦 — 실패로 안 셈 · 폰은 「도우미 깨우기」로
      over = true; autoBusyNow[act] = false;
      const t = new Date().toISOString(), e = { src: "homebase", t, kind: "auto_done", id: "auto:" + act + "@" + t.slice(0, 16) + ":wait:p", detail: { a: act, r: "wait", by: "phone" } };
      if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
      return cmdReport(c.id, "failed", NOW_ASLEEP + " — 아무것도 보내지 않았어요");
    }
    fin(false);
    cmdReport(c.id, "failed", (why || "도우미에게 넣지 못했어요") + " — 아무것도 보내지 않았어요");
  });
  setTimeout(() => { if (pendWait.has(it.id)) pendExpire(it.id); else fin(false); }, 15 * 60e3); // 도우미가 허락을 기다리면 pendExpire가 60분까지 늘림
}
const clTried = new Map(), schTried = new Set(); let lgTriedFor = null, lmTriedFor = null, pwTriedFor = null; // clTried: local_ → { n(해 본 수), at, ok } · pwTriedFor: 정전 뒤 이어서(부팅 시각)
let clLimLogged = 0, clLimWas = 0, clAsleepLogged = 0;
const asleepTold = new Set(); // 도우미가 꺼져 기다리는 동안 폰에 알린 조치(이번 잠듦에 조치마다 한 번)
// 도우미가 꺼져 있어 저절로 살리기를 못 하고 기다림 — 폰에 한 번 알림(auto_done fail: 서버가 지금 상태 helperState asleep을 보고 「도우미 세션이 멈춰 있어요 — 한 번 물어 주세요」로 보냄)
// 실패 셈(autoMem)은 올리지 않음 — 도우미가 깨어나면 바로 다시 해야 해서
function asleepTell(act) {
  if (asleepTold.has(act)) return;
  asleepTold.add(act);
  const t = new Date().toISOString(), e = { src: "homebase", t, kind: "auto_done", id: "auto:" + act + "@" + t.slice(0, 16) + ":wait", detail: { a: act, r: "wait" } }; // 실패가 아니라 기다림 — 폰은 「도우미가 잠들어 살리기가 기다려요 · 눌러서 깨우기」
  if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
  log("auto: " + act + " waits — helper session is not running (told the phone once)");
}
function autoClaude(sessions, lg) {
  const ap = autoPrefs(config), now = Date.now();
  // Claude 사용 한도 중엔 도우미도 같은 계정이라 대답을 못 함(2026-11-28~12-01 실제: 「weekly limit」으로 날마다 실패·멈춤 · 빈 세션까지 생김) → 시도하지 않고 기다림(실패로 안 셈) · 풀리고 1분 뒤부터 차례로
  const limU = claudeLimitUntil(sessions, now);
  if (limU) { clLimWas = limU; if (now - clLimLogged > 3600e3) { clLimLogged = now; log("auto: Claude usage limit until " + new Date(limU).toISOString() + " — helper actions wait"); } return; }
  if (clLimWas) { // 방금 풀림: 한도 때문에 쌓인 시도 셈·그날 멈춤을 비우고 처음부터(도우미가 대답을 못 했던 것이라 실패가 아님)
    clLimWas = 0; clTried.clear();
    for (const k of ["claude_rc", "claude_login", "claude_limit", "claude_power", "claude_sched"]) { if (autoMem.fails) autoMem.fails[k] = 0; if (autoMem.stop) delete autoMem.stop[k]; if (autoMem.n) autoMem.n[k] = 0; }
    saveAutoMem(DATA, autoMem); log("auto: Claude usage limit reset — helper actions resume");
  }
  // 도우미 세션이 꺼져 있으면(PC·Claude 앱이 다시 켜진 뒤 등 — 화면 없이는 못 깨움) 도우미에게 맡기는 조치는 기다림(실패로 안 셈) · 폰엔 조치마다 한 번 알림 · 깨어나면 셈을 비우고 다음 차례에 다시
  const asleepMark = asleepTold.size > 0 || !!(config.helperFail && config.helperFail.why === "asleep");
  const gate = helperGate(helperLiveFor(helperLocal, sessionLive, asleepMark), asleepMark);
  if (gate === "wait" && now - clAsleepLogged > 3600e3) { clAsleepLogged = now; log("auto: helper session is not running — helper actions wait"); }
  if (gate === "wake") { // 방금 깨어남: 잠든 동안의 실패 셈·그날 멈춤·시도 표시를 비우고 처음부터(도우미가 못 받았던 것이라 실패가 아님)
    asleepTold.clear(); clTried.clear(); lgTriedFor = null; lmTriedFor = null; pwTriedFor = null;
    for (const k of ["claude_rc", "claude_login", "claude_limit", "claude_power", "claude_sched"]) { if (autoMem.fails) autoMem.fails[k] = 0; if (autoMem.stop) delete autoMem.stop[k]; if (autoMem.n) autoMem.n[k] = 0; }
    saveAutoMem(DATA, autoMem); if (config.helperFail) { delete config.helperFail; saveConfig(); }
    log("auto: helper session is running again — helper actions resume");
  }
  const clRun = (act, enabled, needIdle, doIt, after) => { if (gate !== "wait") return autoRun(act, enabled, needIdle, doIt, after); if (enabled && autoGate(autoMem, act, now, autoPrefs(config).on).go && helperStateNow === "asleep") asleepTell(act); };
  // Remote Control이 끊긴 세션(앱이 다시 켜진 뒤 · 메모리로 재워짐) — 5분 지나도 안 돌아오면 도우미가 깨움(세션마다 이번 끊김에 한 번)
  for (const id of [...clTried.keys()]) if (!sessions.some((q) => q.rcLost && q.localId === id)) clTried.delete(id);
  const lost = sessions.filter((q) => q.rcLost && q.localId && now - (Date.parse(q.rcLostSince || "") || now) >= 5 * 60e3 && rcRetryOk(clTried.get(q.localId), now)).slice(0, 10);
  if (lost.length && ap.claudeRc) clRun("claude_rc", true, false, autoPend({ kind: "rc", ids: lost.map((q) => q.localId) }), (r) => { if (r === "ok" || r === "fail") lost.forEach((q) => { const t = clTried.get(q.localId) || { n: 0 }; clTried.set(q.localId, { n: t.n + 1, at: Date.now(), ok: r === "ok" }); }); });
  // 로그인 풀려 멈춤 — 「다시 시도」 단계에서 10분 지나면 도우미가 다시 시도(이번 일에 한 번 · 안 되면 지금처럼 다음 단계)
  if (lg && lg.stage === "retry" && lg.since && now - Date.parse(lg.since) >= 10 * 60e3 && lgTriedFor !== lg.since && ap.claudeLogin) { const k = lg.since; clRun("claude_login", true, false, autoPend({ kind: "login" }), (r) => { if (r === "ok" || r === "fail") lgTriedFor = k; }); }
  // 한도 풀리면 이어서 하기(claude_limit — 기본 끔): 한도 메시지로 끝났고 그 뒤 사람 말이 없는 세션만(지금도 「한도로 멈춤」인 것 = 그 사이 사람이 말을 보낸 세션은 빠짐)
  // 풀리고 1분 뒤 · 한도 하나에 한 번 · 하루 3번 · 사람이 최근 5분 PC를 쓰면 미룸 · 보내는 글은 도우미가 정해 둔 한 줄뿐(hb limit-stalled로 찾음)
  const lmS = sessions.filter((q) => q.state === "limited" && !q.scheduled && q.limit && q.limit.until && now - Date.parse(q.limit.until) >= 60e3 && now - Date.parse(q.limit.until) < 6 * 3600e3);
  if (ap.claudeLimit && lmS.length) { const k = lmS[0].limit.until; if (lmTriedFor !== k) clRun("claude_limit", true, true, autoPend({ kind: "limit" }), (r) => { if (r === "ok" || r === "fail") lmTriedFor = k; }); }
  // 다시 켜진 뒤 이어서 하기(claude_power — 기본 끔 · 처음엔 정전만, 같은 날 PC·앱이 다시 켜진 뒤로 넓힘): 다시 켜지고 5분 뒤 · 다시 켜짐 한 번에 한 번 · 하루 2번 · 사람이 최근 5분 PC를 쓰면 미룸 · 보내는 글은 도우미가 정해 둔 한 줄뿐(hb power-stalled로 찾음)
  const pwS = sessions.filter((q) => q.powerStop), pwB = pwS.length ? Date.parse(pwS[0].powerStop) : null;
  if (ap.claudePower && pwS.length && pwB && now - pwB >= 5 * 60e3 && pwTriedFor !== pwB) clRun("claude_power", true, true, autoPend({ kind: "power" }), (r) => { if (r === "ok" || r === "fail") pwTriedFor = pwB; });
  // 놓친 예약 작업 — 회원이 고른 작업만 · 예정 3시간 안 · 작업마다 하루 한 번
  if (ap.schedIds.length) {
    const since = new Date(now - 3 * 3600e3).toISOString(), day = new Date().toDateString();
    for (const e of events) {
      if (e.kind !== "sched_missed" || e.t < since || !e.detail || e.detail.app === "codex" || e.detail.app === "antigravity") continue;
      const task = String(e.detail.task || "");
      if (!ap.schedIds.includes(task) || schTried.has(task + "#" + day)) continue;
      if (gate === "wait") { clRun("claude_sched", true, false, null, null); break; } // 기다리는 동안은 「해 봤음」 표시를 안 남김(깨어나면 다시)
      schTried.add(task + "#" + day);
      clRun("claude_sched", true, false, autoPend({ kind: "sched", task }), null);
      break;
    }
  }
}
// 바로 묻기: 넣은 뒤 도우미가 일하다 쉬면 「도우미가 답했어요」(사건 helper_answered — 질문 번호만)
let askWatch = null;
function watchAsk(sessions) {
  if (!askWatch) return;
  if (Date.now() - askWatch.at > 20 * 60e3) { askWatch = null; return; }
  const hs = sessions.find((q) => q.link && q.link === helperCache);
  if (!hs) return;
  if (hs.state === "running") { askWatch.seen = true; return; }
  if ((askWatch.seen || Date.parse(hs.at) - askWatch.at > 60e3) && Date.parse(hs.at) > askWatch.at) {
    const e = { src: "homebase", t: new Date().toISOString(), kind: "helper_answered", id: "ha@" + new Date().toISOString().slice(0, 16), detail: { q: askWatch.q } };
    if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
    askWatch = null;
  }
}
// Antigravity CLI(agy): 켜짐(agy.exe 프로세스) · 대화(기록 파일 이름·시각만) · 예약 작업(sidecar.json의 cron) — 보기만
const AG_MEM = path.join(DATA, "agy-state.json");
let agMem = (() => { try { const j = JSON.parse(fs.readFileSync(AG_MEM, "utf8")); return j && typeof j === "object" ? j : {}; } catch { return {}; } })();
let agNow = null, agStartedAt = null, agOffStreak = 0, agReadAt = 0;
const AG_BOOT = Date.now();
function agSave() { try { fs.writeFileSync(AG_MEM, JSON.stringify(agMem)); } catch {} }
function noteAgy(list, err) {
  if (err) return;
  if (!agyInstalled()) { agNow = null; return; }
  const now = Date.now(), procs = list.filter((p) => /^agy\.exe$/i.test(p.Name || "") && AGY_EXE_RE.test(p.ExecutablePath || ""));
  const running = procs.length > 0;
  if (running) {
    agStartedAt = new Date(Math.min(...procs.map((p) => Number(p.Start) || now))).toISOString(); agOffStreak = 0;
    if (agMem.offSince || !agMem.wasOn || now - agMem.wasOn > 10 * 60e3) { agMem.offSince = null; agMem.wasOn = now; agSave(); }
  } else {
    agOffStreak++;
    if (agMem.wasOn && !agMem.offSince) { agMem.offSince = now - 30_000; agSave(); }
  }
  if (agNow && now - agReadAt < 25_000) { Object.assign(agNow, { running, startedAt: running ? agStartedAt : null, offSince: running ? null : agMem.offSince ? new Date(agMem.offSince).toISOString() : null }); return; }
  agReadAt = now;
  const raw = readAgyRaw(config.showNames === true, undefined, now);
  const sessions = agySessions(raw, running, now);
  const r = agySched(raw, agMem.sched || {}, events, running ? null : agMem.offSince, now);
  if (JSON.stringify(r.mem) !== JSON.stringify(agMem.sched || {})) { agMem.sched = r.mem; agSave(); }
  let added = 0;
  for (const ev of agyEvents(r.list, now)) if (addEvent(ev)) { newSinceRelay.push(ev); added++; }
  const boot = now - AG_BOOT < 15 * 60e3; // 에이전트가 PC와 함께 막 켜짐 — agy가 다시 안 켜졌는지는 10분 기다려 봄
  if (!running && agMem.offSince && agMem.downFor !== agMem.offSince && agOffStreak >= (boot ? 20 : 6)) {
    const ev = agyDownEvent(agMem.offSince, r.list, boot);
    agMem.downFor = agMem.offSince; agSave();
    if (ev && addEvent(ev)) { newSinceRelay.push(ev); added++; }
  }
  if (added) pushSoon();
  agNow = { running, startedAt: running ? agStartedAt : null, offSince: running ? null : agMem.offSince ? new Date(agMem.offSince).toISOString() : null, sessions, sched: r.list };
}
function noteCodexApp(list, err) {
  if (err || !codexInstalled()) { if (!codexInstalled()) codexNow = null; return; }
  const procs = list.filter((p) => CODEX_EXE_RE.test(p.ExecutablePath || ""));
  const running = procs.length > 0;
  if (running) { const cli = path.join(path.dirname(procs[0].ExecutablePath), "resources", "codex.exe"); codexCli = fs.existsSync(cli) ? cli : null; } // Codex 앱과 같은 묶음(Program Files\WindowsApps\OpenAI.Codex_…) 안의 것만
  if (running) { codexStartedAt = new Date(Math.min(...procs.map((p) => Number(p.Start) || Date.now()))).toISOString(); codexOffSince = null; codexOffStreak = 0; cxAuto = { tries: 0, at: 0 }; }
  else {
    codexOffStreak++;
    if (!codexOffSince) codexOffSince = Date.now() - 30_000;
    if (codexStartedAt && codexOffStreak >= 6 && cxAuto.tries < 2 && Date.now() - cxAuto.at >= 5 * 60e3) // 켜져 있던 Codex가 3분 넘게 꺼짐(업데이트로 닫았다 켜는 동안은 아님)
      autoRun("codex_app", autoPrefs(config).codexApp, true, (done) => codexRelaunch(false, done), (r) => { if (r === "ok" || r === "fail") cxAuto = { tries: cxAuto.tries + 1, at: Date.now() }; else if (r === "busy") cxAuto.at = Date.now() - 3 * 60e3; });
    // 켜져 있던 앱이 3분 넘게(업데이트로 닫았다 다시 켜는 동안은 아님) 꺼져 있고, 켜 둔 Codex 예약 작업이 있으면 한 번 알림
    if (codexRunning === true && codexOffStreak >= 6 && (codexNow?.sched || []).some((q) => q.on)) {
      const e = { src: "homebase", t: new Date(codexOffSince).toISOString(), kind: "codex_app_down", id: "cx-app@" + new Date(codexOffSince).toISOString().slice(0, 16), detail: null };
      if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
      codexRunning = false;
    }
  }
  if (running) codexRunning = true; else if (codexRunning === null) codexRunning = false;
  if (Date.now() - codexReadAt < 55_000 || codexBusy.on) { if (codexNow) Object.assign(codexNow, { running, startedAt: running ? codexStartedAt : null, offSince: running ? null : codexOffSince && new Date(codexOffSince).toISOString() }); return; }
  codexBusy.on = true; codexReadAt = Date.now();
  syncCodexSkill(); syncCodexApprovalHook();
  readCodexRaw(config.showNames === true, (e, raw) => {
    codexBusy.on = false;
    if (e) { log("codex read", String(e).slice(0, 160)); return; }
    codexLastWrite = new Map((raw.threads || []).filter((t) => t && t.id && Number.isFinite(t.lastWrite)).map((t) => [String(t.id), Number(t.lastWrite)]));
    const sessions = codexSessions(raw, running, Date.now(), config.showNames === true);
    try { const now0 = Date.now(), act = (raw.threads || []).filter((t) => t && t.cwd && Number(t.archived) !== 1 && now0 - (Number(t.updated_at) > 1e12 ? Number(t.updated_at) : Number(t.updated_at) * 1000) < 7 * 86400e3), low = (d) => String(d).replace(/^\\\\\?\\/, "").replace(/[\\/]+$/, "").toLowerCase(), work = new Set(sessions.filter((q) => /^(running|quiet|waiting_permission)$/.test(q.state)).map((q) => q.id));
      cxWaste = { dirs: [...new Set(act.map((t) => low(t.cwd)).filter((d) => d.length >= 8))], busyDirs: [...new Set(act.filter((t) => work.has(String(t.id).replace(/[^\w.-]/g, "").replace(/^[.-]+/, "").slice(0, 40))).map((t) => low(t.cwd)))], busy: work.size > 0, at: now0 }; } catch {}
    for (const s of sessions) {
      const p = codexApprovalPending.get(s.id);
      if (!p) continue;
      const lw = codexLastWrite.get(s.id);
      const changed = lw && Number.isFinite(p.lastWriteAt) ? lw > p.lastWriteAt + 1000 : lw && lw > p.at + 1500;
      if (["limited", "login", "error", "stopped"].includes(s.state) || changed) codexApprovalPending.delete(s.id);
      else { s.state = "waiting_permission"; s.approvalAt = new Date(p.at).toISOString(); }
    }
    const r = codexSched(raw, codexMem, sessions, events, running ? null : codexOffSince, Date.now(), config.showNames === true);
    codexMem = r.mem; try { fs.writeFileSync(CODEX_MEM, JSON.stringify(codexMem)); } catch {}
    let added = 0;
    for (const ev of codexEvents(r.list, sessions, codexPrevSess)) if (addEvent(ev)) { newSinceRelay.push(ev); added++; }
    if (added) pushSoon();
    codexPrevSess = sessions;
    codexHelperThread = typeof raw.helperThread === "string" && /^[\w-]{8,64}$/.test(raw.helperThread) ? raw.helperThread : null;
    // Codex 폰 연결 끊김 — PC 인터넷이 되는 중일 때만(인터넷이 없으면 「PC 연락 끊김」이 대신)
    const relayOk = !!lastRelayOkAt && Date.now() - Date.parse(lastRelayOkAt) < 3 * 60e3;
    const rcr = codexRemote(raw.rc, { remote: raw.remote === true, running, relayOk }, codexRcMem);
    if (JSON.stringify(rcr.mem) !== JSON.stringify(codexRcMem)) { codexRcMem = rcr.mem; try { fs.writeFileSync(CODEX_RC_MEM, JSON.stringify(codexRcMem)); } catch {} }
    let rcAdded = 0; for (const ev of rcr.events) if (addEvent(ev)) { newSinceRelay.push(ev); rcAdded++; }
    if (rcAdded) pushSoon();
    if (running && codexRcMem.notified && codexRcMem.since && cxRcTried !== codexRcMem.since && !sessions.some((q) => q.state === "running" || q.state === "quiet")) {
      const ep = codexRcMem.since;
      autoRun("codex_rc", autoPrefs(config).codexRc, true, (done) => codexRelaunch(true, done), (r) => { if (r === "ok" || r === "fail") cxRcTried = ep; });
    }
    codexNow = { running, startedAt: running ? codexStartedAt : null, offSince: running ? null : codexOffSince && new Date(codexOffSince).toISOString(), sessions, sched: r.list, settings: raw.settings || {}, remote: raw.remote === true, helper: !!codexHelperThread, ...(function () { const cu = codexUsageOf(raw.rl, raw.rlAt) || {}, lim = codexLimit(raw); if (!cu.plan && lim && lim.plus) cu.plan = "free"; return { ...cu, ...(lim ? { limit: { since: lim.since, ...(lim.until ? { until: lim.until } : {}) } } : {}) }; })(), ...(rcr.state ? { rc: rcr.state } : {}) }; // 한도: 7일 창 밖이어도 마지막 한도 오류에서(풀리는·걸린 시각만) · 사용량 줄이 없을 때 「Plus로 올리라」 → 무료
  });
}
function codexWorking() { try { return !!codexNow && (codexNow.sessions || []).some((s) => s.state === "running" || s.state === "quiet" || s.state === "waiting_permission"); } catch { return false; } }
// 점검표용 Codex 사정: 설정을 못 읽으면(한 번도 안 바꿈) 「PC가 켜진 뒤 5분 안에 Codex가 저절로 켜졌나」로 짐작
function codexCheckCtx() {
  if (!codexInstalled()) return null;
  const st = (codexNow && codexNow.settings) || {}, bootAt = Date.now() - os.uptime() * 1000;
  const started = codexNow && codexNow.startedAt ? Date.parse(codexNow.startedAt) : null;
  let only = false; try { only = !claudeAppInstalled() || !fs.existsSync(claudeDataRoot()); } catch {} // Claude 데스크톱 앱이 안 깔렸거나(2026-11-28) 기록 폴더가 없으면 Codex만 쓰는 PC
  return { only, launch: typeof st.launch === "boolean" ? st.launch : null, launchGuess: started != null && started - bootAt < 5 * 60e3 && started >= bootAt, rcAwake: typeof st.rcAwake === "boolean" ? st.rcAwake : null, recent: !!(codexNow && (codexNow.sessions || []).some((s) => Date.now() - Date.parse(s.at) < 7 * 864e5)), remote: !!(codexNow && codexNow.remote), keepAwake: config.keepAwake !== false };
}
// Codex 도우미: Codex가 깔린 PC면 Codex 스킬 폴더에 안내서(SKILL.codex.md)를 넣음 — 스위치 「Codex에도 도우미 넣기」(기본 켬), 끄면 그 폴더를 지움
const CODEX_SKILL_DIR = () => path.join(os.homedir(), ".codex", "skills", "neverdownpc");
let codexSkillAt = 0;
function syncCodexSkill(force = false) {
  if (!force && Date.now() - codexSkillAt < 10 * 60e3) return;
  codexSkillAt = Date.now();
  try {
    const dir = CODEX_SKILL_DIR(), f = path.join(dir, "SKILL.md");
    if (config.codexHelper === false || !codexInstalled()) { if (fs.existsSync(dir) && config.codexHelper === false) { fs.rmSync(dir, { recursive: true, force: true }); log("codex helper removed"); } return; }
    const src = fs.readFileSync(path.join(HERE, "SKILL.codex.md"), "utf8");
    let cur = null; try { cur = fs.readFileSync(f, "utf8"); } catch {}
    if (cur !== src) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(f, src); log("codex helper " + (cur == null ? "installed" : "updated")); }
  } catch (e) { log("codex helper", String(e).slice(0, 120)); }
}
// Approval-request observer: installs one reviewed Codex hook. It only records the thread/turn/tool type;
// the hook returns no decision, so Codex keeps showing its normal approval UI.
const CODEX_APPROVAL_MARK = path.join(DATA, "codex-approval-hook-installed");
const CODEX_APPROVAL_INBOX = path.join(DATA, "codex-approval-inbox");
const codexApprovalPending = new Map();
let codexLastWrite = new Map();
function syncCodexApprovalHook() {
  if (!codexInstalled() || fs.existsSync(CODEX_APPROVAL_MARK)) return;
  const f = path.join(process.env.CODEX_HOME || path.join(os.homedir(), ".codex"), "hooks.json");
  try {
    let doc = { hooks: {} };
    if (fs.existsSync(f)) { doc = JSON.parse(fs.readFileSync(f, "utf8")); if (!doc || typeof doc !== "object" || !doc.hooks || typeof doc.hooks !== "object") return; }
    const list = Array.isArray(doc.hooks.PermissionRequest) ? doc.hooks.PermissionRequest : [];
    const owned = list.some((x) => JSON.stringify(x).includes("codex-approval-hook.mjs"));
    if (!owned) {
      const node = process.execPath.replace(/"/g, '\\"');
      const script = path.join(HERE, "codex-approval-hook.mjs").replace(/"/g, '\\"');
      const command = '"' + node + '" "' + script + '"';
      list.push({ hooks: [{ type: "command", command, commandWindows: command, timeout: 3 }] });
      doc.hooks.PermissionRequest = list;
      const tmp = f + ".homebase.tmp";
      fs.mkdirSync(path.dirname(f), { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(doc, null, 2) + "\n", { flag: "w" });
      fs.renameSync(tmp, f);
    }
    const now = new Date();
    fs.writeFileSync(CODEX_APPROVAL_MARK, now.toISOString());
    const ev = { src: "homebase", t: now.toISOString(), kind: "codex_approval_setup", id: "cx-hook@" + now.toISOString().slice(0, 16), detail: null };
    if (addEvent(ev)) { newSinceRelay.push(ev); pushSoon(); }
    log("codex approval hook registered — review/trust in ChatGPT Settings > Hooks");
  } catch (e) { log("codex approval hook", String(e).slice(0, 120)); }
}
function pollCodexApprovalInbox() {
  let files = []; try { files = fs.readdirSync(CODEX_APPROVAL_INBOX).filter((x) => /^\d+-[a-f0-9]{24}\.json$/.test(x)).sort().slice(0, 50); } catch { return; }
  for (const file of files) {
    const full = path.join(CODEX_APPROVAL_INBOX, file); let e;
    try { e = JSON.parse(fs.readFileSync(full, "utf8")); } catch { try { fs.unlinkSync(full); } catch {} continue; }
    try { fs.unlinkSync(full); } catch {}
    const at = Date.parse(e.at), thread = String(e.thread || ""), turn = String(e.turn || ""), tool = String(e.tool || "other");
    if (!Number.isFinite(at) || Date.now() - at > 20 * 60e3 || !/^[A-Za-z0-9_.-]{1,80}$/.test(thread) || !/^[A-Za-z0-9_.-]{1,80}$/.test(turn)) continue;
    const prior = codexApprovalPending.get(thread);
    if (prior && prior.turn === turn) continue;
    const session = codexNow?.sessions?.find((q) => q.id === thread);
    codexApprovalPending.set(thread, { turn, at, lastWriteAt: codexLastWrite.get(thread) || null });
    if (session && ["running", "quiet", "waiting_permission"].includes(session.state)) { session.state = "waiting_permission"; session.approvalAt = new Date(at).toISOString(); }
    const id = "cx-approval-" + crypto.createHash("sha256").update(thread + "|" + turn + "|" + at).digest("hex").slice(0, 24);
    const ev = { src: "homebase", t: new Date(at).toISOString(), kind: "codex_approval_wait", id, detail: { tool: ["shell", "patch", "mcp", "other"].includes(tool) ? tool : "other", ...(session?.project ? { project: session.project } : {}) } }; // 사건엔 대화·차례 번호 없이(대화 번호는 「지금 상태」에만 — 폰은 거기서 찾음, 2026-12-03)
    if (addEvent(ev)) { newSinceRelay.push(ev); pushSoon(); }
  }
  const now = Date.now();
  for (const [id, p] of codexApprovalPending) {
    const s = codexNow?.sessions?.find((q) => q.id === id);
    const lw = codexLastWrite.get(id);
    const changed = lw && Number.isFinite(p.lastWriteAt) ? lw > p.lastWriteAt + 1000 : lw && lw > p.at + 1500;
    if (now - p.at > 30 * 60e3 || (s && ["limited", "login", "error", "stopped"].includes(s.state)) || changed) codexApprovalPending.delete(id);
  }
}
let laAll = laLoad(DATA), laNow = null, laSavedAt = 0;
async function checkLocalAi() {
  try {
    const now = Date.now(), sigOf = (a) => JSON.stringify((a || []).map((x) => [x.kind, x.ok, !!x.warn])), prev = sigOf(laNow);
    const r = await laTick(laAll, now);
    laAll = r.all;
    for (const f of r.fires) {
      const e = { src: "homebase", t: new Date(now).toISOString(), kind: f.fire === "down" ? "localai_down" : "localai_up", id: 0, detail: { k: f.kind, mins: f.mins } };
      if (addEvent(e)) newSinceRelay.push(e);
      log("localai " + f.fire + " " + f.kind + " " + f.mins + "m");
    }
    const out = laForRelay(laAll, now);
    laNow = out.length ? out : null;
    if (agentsState) { if (laNow) agentsState.localai = laNow; else delete agentsState.localai; }
    if (r.changed || r.fires.length || now - laSavedAt > 10 * 60e3) { laSave(DATA, laAll); laSavedAt = now; }
    if (r.fires.length || sigOf(laNow) !== prev) pushSoon();
  } catch (e) { log("localai", String(e).slice(0, 120)); }
}

// ── 쓸모없이 잡아먹는 프로그램 ──
// 5분마다 프로그램 목록(procs.ps1 — 이름·경로·명령줄은 이 PC 안에서만)을 읽어 waste.mjs로 가림 → 사건 waste_found(종류·개수·숫자만) · 종류마다 하루 1번
// 「도움이 됐나」는 묻지 않고 도우미 결과(hb waste-close → closed · hb waste-result none|kept)로 셈 · 헛알림(none) 2번이면 그 종류 기준을 저절로 올림
const wasteSt = {}, wasteRam = {}, wasteSsd = {}, wasteCpuHist = [];
let wasteLast = null, wasteP = null, wasteSlope = { v: 1, at: 0 }, wasteList = null;
const localDay = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
function emitWaste(k, d) {
  config.wasteSent = config.wasteSent || {};
  const day = localDay();
  if (config.wasteSent[k] === day) return false;
  config.wasteSent[k] = day; saveConfig();
  const e = { src: "homebase", t: new Date().toISOString(), kind: "waste_found", id: 0, detail: { k, ...d } };
  if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
  log("waste found " + k + " " + JSON.stringify(d).slice(0, 160));
  return true;
}
function ssdWarnC() { const ds = (nvmePrev?.disks || []).filter((x) => x.warnC); return ds.length ? Math.min(...ds.map((x) => x.warnC)) : null; }
function noteWasteSample(o) {
  if (o.memAvailMb != null && o.memTotalMb) mcLowMins = mcLowStep(mcLow, o.memAvailMb, o.memTotalMb, Date.now());
  if (o.memAvailMb != null && o.memTotalMb) ramEpisodeStep(wasteRam, (1 - o.memAvailMb / o.memTotalMb) * 100, localDay());
  if (o.ssdTemp == null) return; // SSD 온도는 1분마다 들어옴 — 없는 칸은 건너뜀(이어짐을 끊지 않음)
  const warn = ssdWarnC(), margin = Number(config.wasteTune?.ssd) || WASTE.ssdMargin;
  const mins = ssdStreakStep(wasteSsd, o.ssdTemp ?? null, warn, Date.now(), margin);
  if (mins >= WASTE.ssdMin) emitWaste("ssd", { tempC: Math.round(wasteSsd.max || o.ssdTemp), warnC: warn, mins });
}
function wasteSum(list) { return { n: list.reduce((a, g) => a + g.n, 0), cpu: Math.round(list.reduce((a, g) => a + g.cpu, 0) * 10) / 10, ramMb: list.reduce((a, g) => a + g.ramMb, 0), gpuMb: list.reduce((a, g) => a + (g.gpuMb || 0), 0) }; }
// 프로그램별 사용 기록: 같은 목록에서 묶음별 합계·많이 쓴 프로그램(실행 파일 이름만)을 한 줄로 — 이 PC 안 파일에만, 서버로 안 보냄
const appSt = {};
function recordApps(snap) {
  const now = Date.now(), since = new Date(appSt.prevAt || now - 5 * 60e3).toISOString();
  const rec = samples.filter((x) => x.t >= since), last = samples[samples.length - 1];
  const cpus = rec.map((x) => x.cpu).filter((v) => v != null);
  const sys = { cpu: cpus.length ? cpus.reduce((a, b) => a + b, 0) / cpus.length : null, memUsedMb: last && last.memTotalMb != null && last.memAvailMb != null ? last.memTotalMb - last.memAvailMb : null, memTotalMb: last ? last.memTotalMb ?? null : null };
  const pr = appAppend(fs, path.join(DATA, APPHIST.file), appLine(snap, appSt, { now, sys }), appSt, { now });
  if (pr && pr.dropped) log("apphist prune " + pr.dropped);
}
function scanWaste() {
  if (wasteP) return wasteP;
  if (isPaused()) return Promise.resolve();
  wasteP = runPsJson("procs.ps1").then((snap) => {
    if (!snap || !Array.isArray(snap.procs)) return;
    try { recordApps(snap); } catch (e) { log("apphist", String(e).slice(0, 120)); }
    let dirs = []; try { dirs = projectDirs(); } catch {}
    let busyDirs = []; try { busyDirs = busySessionDirs(); } catch {}
    const cxOn = CX_LEFT_ON && codexInstalled(), cxFresh = cxOn && Date.now() - cxWaste.at < 15 * 60e3; // ChatGPT 대화 기록을 15분 넘게 못 읽었으면 「일하는 중」으로(안전 쪽)
    const r = wasteAnalyze(snap, wasteSt, { dirs, tune: config.wasteTune || {}, busyDirs: busyDirs.concat(cxFresh ? cxWaste.busyDirs : []), marks: wasteMarks(), codex: cxOn, cxDirs: cxFresh ? cxWaste.dirs : [], codexBusy: !cxFresh || cxWaste.busy });
    try { regretCheck(snap); shadowCount(r); } catch (e) { log("waste2", String(e).slice(0, 120)); } // 2단계: 후회(닫은 뒤 30분 안에 같은 것이 다시 켜짐) · 그림자 판단 — 숫자만
    r.at = new Date().toISOString();
    if (Date.now() - wasteSlope.at > 6 * 3600e3) { try { wasteSlope = { v: cpuWattSlope(rollup.query(168, 1).series || []), at: Date.now() }; } catch { wasteSlope.at = Date.now(); } }
    let aiWorking = false, sl = []; try { sl = sessionList(); aiWorking = sl.some((x) => x.state === "running" || x.state === "waiting_permission"); } catch {}
    // 끝난 Claude 세션(메모리 정리 — 번호·이름은 이 PC 안에서만): 프로세스가 살아 있어 메모리를 쓰는 것만
    try {
      const cx = codeProcIndex(snap), skip = new Set(sl.filter((q) => q.rcLost && q.localId).map((q) => q.localId)), used = new Set();
      r.ses = finishedSessions({ skipLocal: helperLocal, openRequests: openReqBySession, skip, hasProc: (q) => !!procForSession(cx, q) })
        .map((q) => ({ ...q, proc: procForSession(cx, q) })).filter((q) => q.proc && q.proc.ramMb > 0 && !q.proc.late && !q.proc.tool && !used.has(q.proc.pid) && used.add(q.proc.pid)) // 나중에 띄운 하위 프로그램이 살아 있으면(시험·빌드·에뮬레이터) 후보 아님.sort((a, b) => a.endedAt - b.endedAt).slice(0, 40);
    } catch (e) { r.ses = []; log("tidy", String(e).slice(0, 120)); }
    r.browsers = browserMem(snap);
    wasteCpuHist.push({ t: Date.now(), ai: aiWorking, other: r.otherCpu }); while (wasteCpuHist.length > 12) wasteCpuHist.shift();
    wasteLast = r;
    // ① AI가 남긴 것
    if (r.found.length) {
      const s = wasteSum(r.found);
      emitWaste("ai", { why: [...new Set(r.found.flatMap((g) => g.why))].join(","), ...s, mins: Math.max(...r.found.map((g) => g.mins)), w: Math.round(wasteSlope.v * s.cpu * 10) / 10 });
    }
    // ② AI 작업 자리가 모자람(메모리 꽉 참 하루 3번↑ · 세션이 재워짐 · AI 일할 때 다른 프로그램 CPU 30%↑ 30분)
    const tR = Number(config.wasteTune?.room) || 1;
    let why = null;
    if ((wasteRam.eps || 0) >= Math.round(WASTE.roomEpisodes * tR)) why = "ram";
    // 세션 재워짐은 지난 1시간 안만(첫 배포 날 새벽 3시간 전 것으로 바로 울림 — 이미 정리된 뒤라 「지금 닫을 것」이 작음, 2026-11-25)
    if (!why) { try { const ry = rcYield(); for (const t of (ry?.yielded || new Map()).values()) if (Date.now() - t < 3600e3) { why = "evict"; break; } } catch {} }
    const need = Math.ceil(WASTE.roomCpuMin / 5), rec = wasteCpuHist.slice(-need);
    if (!why && rec.length >= need && rec.every((x) => x.ai && x.other >= WASTE.roomCpuPct * tR)) why = "cpu";
    if (why) {
      const c = r.room.filter((x) => (x.idle && x.ramMb >= 200) || x.cpu >= 5);
      if (c.length) emitWaste("room", { why, n: c.length, ramMb: c.reduce((a, x) => a + x.ramMb, 0), cpu: Math.round(c.reduce((a, x) => a + x.cpu, 0) * 10) / 10, eps: wasteRam.eps || 0 });
    }
    // ③ 수시 정리: 정리할 게 쌓이면 조용히(폰 알림 없이 홈 카드 · 아침 요약) · 끝난 세션 저절로 보관(켠 PC만)
    try { tidyCheck(r); } catch (e) { log("tidy", String(e).slice(0, 120)); }
    // ④ 메모리가 모자라면 고른 종류 닫기(저절로 살리기 mem_close — 기본 끔 · 처음엔 그림자)
    try { memCloseTick(r); } catch (e) { log("memclose", String(e).slice(0, 120)); }
  }).catch((e) => log("waste", String(e).slice(0, 120))).finally(() => { wasteP = null; });
  return wasteP;
}
function wasteListing() {
  const r = wasteLast;
  const ai = (r?.groups || []).filter((g) => g.why.length).map((g, i) => ({ i: i + 1, keys: g.keys || [], rootKey: g.rootKey || null, names: (g.names || []).map((n) => String(n).slice(0, 40)), n: g.n, cpu: g.cpu, ramMb: g.ramMb, gpuMb: g.gpuMb, why: g.why, mins: g.mins, folder: g.folder ? path.basename(g.folder) : null, ai: g.ai || "cl", w: Math.round(wasteSlope.v * g.cpu * 10) / 10, pids: g.pids, root: g.root, label: g.label || "use", lwhy: g.lwhy || ["unsure"], label2: g.label2 || null, why2: g.why2 || [], kind: g.kind || "other", sig: g.sig || null, start: g.start || null, quietMins: g.quietMins || 0, kidMins: g.kidMins ?? null, ioKb: g.ioKb ?? null, tool: g.tool || null, cpuHist: g.cpuHist || [] })); // label: use(사용 중 — 목록에만) · left(남은 것) · spin(헛도는 것 — 알려 주기만)
  const room = (r?.room || []).map((x, i) => ({ i: i + 1, keys: x.keys || [], name: String(x.name || "?").slice(0, 40), n: x.n, cpu: x.cpu, ramMb: x.ramMb, gpuMb: x.gpuMb, idle: x.idle, win: x.win, pids: x.pids }));
  const now = Date.now(), recMs = TIDY.recH * 3600e3;
  const ses = (r?.ses || []).map((q, i) => ({ i: i + 1, localId: q.localId, title: q.title, project: q.project, ended: new Date(q.endedAt).toISOString(), endedMins: Math.max(0, Math.round((now - q.endedAt) / 60e3)), ramMb: q.proc.ramMb, rec: now - q.endedAt >= recMs }));
  ai.forEach((x) => { x.rec = false; }); // 「추천대로」엔 프로그램을 안 넣음(2026-11-27 — 판단 기준을 조사하는 동안: 끝난 세션만)
  wasteList = { id: crypto.randomBytes(4).toString("hex"), at: now, ai, room, ses }; // 목록 번호표 — 닫을 때 회원이 본 그 목록인지(보안 점검)
  tidyRoundStart(ses.map((x) => x.localId));
  wasteLog(ai.map((x) => ({ list: wasteList.id, kind: "ai", i: x.i, label: x.label, why: x.lwhy, label2: x.label2, why2: x.why2, tool2: x.kind, cause: x.why, mins: x.mins, quietMins: x.quietMins, kidMins: x.kidMins, ioKb: x.ioKb, cpu: x.cpu, cpuHist: x.cpuHist, tool: x.tool, n: x.n, ramMb: x.ramMb })).concat(room.map((x) => ({ list: wasteList.id, kind: "room", i: x.i, idle: x.idle, win: x.win, cpu: x.cpu, n: x.n, ramMb: x.ramMb })), ses.map((x) => ({ list: wasteList.id, kind: "ses", i: x.i, endedMins: x.endedMins, ramMb: x.ramMb, rec: x.rec }))));
  const strip = (x) => { const { pids, root, keys, rootKey, sig, start, ...rest } = x; return rest; };
  return { list: wasteList.id, at: r?.at || null, ai: ai.map(strip), room: room.map(strip), ses, browsers: r?.browsers || [], availMb: freeMb(), tidy: tidyPrefs(config), ssd: { tempC: samples.length ? samples[samples.length - 1].ssdTemp ?? null : null, warnC: ssdWarnC(), hotMins: wasteSsd.since ? Math.floor((Date.now() - wasteSsd.since) / 60e3) : 0 }, ramFullToday: wasteRam.eps || 0, slope: wasteSlope.v, tune: config.wasteTune || {} };
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } };
// 지금 떠 있는 프로그램의 「번호|시작 시각」(procs.ps1과 같은 모양) — 닫기 직전 확인용
function liveKeys(pids) {
  const ids = [...new Set(pids.map(Number).filter((x) => Number.isInteger(x) && x > 4))].slice(0, 300);
  if (!ids.length) return Promise.resolve(new Set());
  const ps = "$ErrorActionPreference='SilentlyContinue'; Get-CimInstance Win32_Process -Filter \"" + ids.map((x) => "ProcessId=" + x).join(" or ") + "\" | ForEach-Object { if ($_.CreationDate) { [string]$_.ProcessId + '|' + $_.CreationDate.ToUniversalTime().ToString('o') } }";
  return new Promise((ok) => execFile("powershell.exe", ["-NoProfile", "-Command", ps], { windowsHide: true, timeout: 30_000 }, (err, out) => ok(new Set(String(out || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean)))));
}
function wasteClose(kind, idx, listId) {
  const L = wasteList;
  if (!L || Date.now() - L.at > 5 * 60e3) return Promise.resolve({ error: "list_stale" }); // 30분 → 5분(보안 점검)
  if (listId && listId !== L.id) return Promise.resolve({ error: "list_changed" }); // 회원이 본 목록과 다른 목록(그 사이 hb waste를 다시 돌림)
  const items = (kind === "ai" ? L.ai : L.room).filter((x) => idx.includes(x.i));
  if (!items.length) return Promise.resolve({ error: "none_picked" });
  const run = (cmd, args) => new Promise((ok) => execFile(cmd, args, { windowsHide: true, timeout: 20_000 }, () => ok()));
  return liveKeys(items.flatMap((x) => x.pids)).then((live) => {
  // 닫기 직전: 목록에 적은 「번호|시작 시각」이 지금도 같은 것만 — 끝난 프로그램의 번호를 다른 프로그램이 받았으면 건드리지 않음(보안 점검)
  for (const x of items) { const same = new Set((x.keys || []).filter((k) => live.has(k))); x.pids = x.pids.filter((p, j) => x.keys && x.keys[j] ? same.has(x.keys[j]) : false); x.rootOk = !!x.rootKey && same.has(x.rootKey); }
  const jobs = [];
  for (const x of items) {
    if (kind === "ai") { if (x.rootOk) jobs.push(run("taskkill.exe", ["/T", "/PID", String(x.root)])); } // 2단계(2026-11-27): 정중한 닫기만 — 강제 종료(/F) 안 함 · 뿌리가 그대로일 때만 하위까지(/T) · 창 없는 프로그램은 안 닫히면 그대로(닫는 법 안내)
    else if (x.win) jobs.push(run("powershell.exe", ["-NoProfile", "-Command", "Get-Process -Id " + x.pids.slice(0, 50).map(Number).join(",") + " -ErrorAction SilentlyContinue | ForEach-Object { if ($_.MainWindowHandle -ne [IntPtr]::Zero) { [void]$_.CloseMainWindow() } }"])); // 정중히 닫기 — 저장할지 묻는 창이 뜨면 회원이 정함
  }
  return Promise.all(jobs).then(() => new Promise((ok) => setTimeout(ok, 4000))).then(() => {
    const closed = items.filter((x) => x.pids.length && x.pids.every((p) => !alive(p)));
    const left = items.filter((x) => !closed.includes(x));
    wasteLog([{ list: L.id, choice: "closed", kind, picked: idx, closed: closed.map((x) => x.i), left: left.map((x) => x.i) }]);
    if (kind === "ai" && left.length) { L.failed = L.failed || new Set(); for (const x of left) L.failed.add(x.i); L.failedAt = Date.now(); } // 정중한 닫기가 안 된 번호 — 회원이 한 번 더 「네」 하면 강제로
    if (closed.length) { tidyRoundAdd(closed); log("waste closed " + kind + " " + closed.length); for (const x of closed) if (x.sig) closedWatch.push({ sig: x.sig, at: Date.now() }); } // 결과 사건은 정리 차례 끝(hb waste-result tidy …)에 한 번 — 15분 안에 안 오면 저절로
    return { closed: closed.map((x) => ({ i: x.i, names: x.names || [x.name], ramMb: x.ramMb, cpu: x.cpu })), left: left.map((x) => ({ i: x.i, names: x.names || [x.name], win: kind === "room" ? x.win !== false : false, ...(kind === "ai" ? { forceOk: forceGate(x) === null } : {}) })) };
  });
  });
}
// ── 폰 앱에서 골라 정리하기 ──
// 목록: 폰이 서명한 waste_pick_list → 지금 다시 재서 만든 정리 목록(이름·프로젝트 폴더·안 쓴 시간·MB)을 이 PC의 자료 열쇠로 잠가 중계에 올림(서버는 못 읽음)
// 고르기: 폰이 서명한 waste_pick_<번호표>_<번호 묶음> → 같은 목록 · 5분 안 · 고를 수 있는 것만 → 닫기 직전 다시 재서 아직 「남은 것」만 정중히 닫기 · 세션은 도우미가 보관
// 하루 10번 · 연속 두 번 아무것도 못 하면 그날 멈춤 · 윈도 보안 위협이면 멈춤 · 강제로 닫기 없음
let wpick = null; // 폰에 보낸 마지막 목록(PC 안에만 — 번호 → 묶음의 몇 번)
const wpickAad = (cid) => "wpick|" + config.relay.deviceId + "|" + cid;
async function wpickPost(cid, body) {
  if (!config.relay?.url || !config.relay.deviceToken) return false;
  try {
    const r = await fetch(config.relay.url.replace(/\/$/, "") + "/v1/wpick/box", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${config.relay.deviceToken}` }, body: JSON.stringify({ cid, ...body }), signal: AbortSignal.timeout(15_000) });
    return r.ok;
  } catch (e) { log("wpick box not sent", String(e.message || e).slice(0, 80)); return false; }
}
async function wpickList(c) {
  if (!dataKey.ready()) { await wpickPost(c.id, { err: "nodk" }); return cmdReport(c.id, "failed", "wpick nodk"); }
  cmdReport(c.id, "running");
  try {
    await scanWaste(); // 켠 지 얼마 안 돼 처음 재는 것이면 프로그램은 「모름」(사용 중)으로 나와요 — 폰이 30초 넘게 기다리지 않게 기다리지 않음
    const L = wasteListing();
    L.totalMb = Math.round(os.totalmem() / 1048576);
    const P = buildPick(L);
    const box = dataKey.sealText(wpickAad(c.id), JSON.stringify(P.view));
    if (!box) throw new Error("seal");
    wpick = P;
    const sent = await wpickPost(c.id, { box });
    log("wpick list " + P.items.length + " (" + P.items.filter((x) => x.pick).length + " pickable)" + (sent ? "" : " - not sent"));
    cmdReport(c.id, sent ? "done" : "failed", sent ? "wpick list " + P.items.length : "wpick fail");
  } catch (e) {
    log("wpick list", String(e.message || e).slice(0, 120));
    await wpickPost(c.id, { err: "fail" });
    cmdReport(c.id, "failed", "wpick fail");
  }
}
async function wpickRun(c) {
  if (winsecThreat()) return cmdReport(c.id, "failed", WS_STOP_MSG);
  const pick = parsePick(c.action), chk = checkPick(wpick, pick);
  if (chk.error) { log("wpick refused", chk.error); return cmdReport(c.id, "failed", "wpick " + chk.error); }
  const day = localDay(), g = pickGate(config.wpick, day);
  config.wpick = g.rec; saveConfig();
  if (!g.ok) { log("wpick refused", g.why); return cmdReport(c.id, "failed", "wpick " + g.why); }
  const P = wpick; wpick = null; // 한 목록은 한 번만
  cmdReport(c.id, "running", pickProgress([], pick.nums.length));
  const before0 = freeMb();
  let closed = 0, left = 0, dropped = 0, ids = [];
  const okN = [], noN = [], skN = [], sesN = new Map(); // 줄마다 결과(목록 번호) · 세션 local_ → 번호
  try {
    await scanWaste(); // 닫기 직전 다시 재기 — 그사이 움직였거나 「일부러 도는 것」이 됐으면 뺌
    const L = wasteList;
    if (!L || L.id !== P.ticket) { log("wpick refused", "list_changed"); return cmdReport(c.id, "failed", "wpick list_changed"); }
    const groups = wasteLast?.groups || [], aiOk = [];
    for (const x of chk.ai) {
      const it = L.ai.find((a) => a.i === x.i), now = it && groups.find((q) => q.key === it.rootKey);
      if (now && !aiBlock(now)) aiOk.push(x.i); else { dropped++; skN.push(x.n); }
    }
    const nOf = (i) => (chk.ai.find((x) => x.i === i) || {}).n;
    if (aiOk.length) {
      const r = await wasteClose("ai", aiOk, P.ticket);
      if (r.error) { log("wpick close", r.error); for (const i of aiOk) noN.push(nOf(i)); }
      else { closed = r.closed.length; left = r.left.length; for (const x of r.closed) okN.push(nOf(x.i)); for (const x of r.left) noN.push(nOf(x.i)); }
      if (closed) cmdReport(c.id, "running", pickProgress(okN, pick.nums.length));
    }
    const sesNow = new Set((wasteLast?.ses || []).map((q) => q.localId));
    for (const x of chk.ses) { if (sesNow.has(x.localId)) { ids.push(x.localId); sesN.set(x.localId, x.n); } else { dropped++; skN.push(x.n); } } // 그사이 다시 일하기 시작한 세션은 뺌
  } catch (e) { log("wpick run", String(e.message || e).slice(0, 120)); }
  // 세션 보관은 도우미가 Claude 앱 보관 기능으로 — 고른 번호만 · 실제로 보관됐는지 3초마다 보고(번호만) · 다 되거나 도우미가 끝낸 뒤 20초 · 길어야 4분
  let sent = false, arch = new Set();
  if (ids.length) {
    let helperDone = false;
    sent = await new Promise((res) => autoPend({ kind: "tidy", ids }, res)(() => { helperDone = true; }));
    if (sent) {
      const t0 = Date.now(); let doneAt = 0, last = "";
      for (;;) {
        arch = archivedSet(ids);
        const msg = pickProgress([...okN, ...[...arch].map((id) => sesN.get(id))], pick.nums.length);
        if (msg !== last) { last = msg; cmdReport(c.id, "running", msg); }
        if (arch.size >= ids.length) break;
        if (helperDone && !doneAt) doneAt = Date.now();
        if ((doneAt && Date.now() - doneAt > 20e3) || Date.now() - t0 > 4 * 60e3) break;
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }
  for (const id of ids) (arch.has(id) ? okN : noN).push(sesN.get(id));
  saveTidyLeft(DATA, ids.filter((id) => !arch.has(id))); // 못 한 세션(PC 안에만 · 24시간) — 폰 「도우미 세션에서 다시 묻기」 → hb tidy-left
  for (const n of pick.nums) if (!okN.includes(n) && !noN.includes(n) && !skN.includes(n)) noN.push(n); // 어디에도 안 든 것(예외로 멈춤)은 「못 함」
  // 메모리: 정리 차례(tidyRound)가 있으면 그 전·후 값(홈 결과 카드와 같은 숫자) · 없으면 이 차례 시작·5초 뒤
  let b = null, a = null;
  if (closed || arch.size) {
    let r = null;
    if (tidyRound) { try { r = await tidyFinish("closed"); } catch {} }
    if (r && Number.isFinite(r.before) && Number.isFinite(r.after)) { b = r.before; a = r.after; }
    else { await new Promise((ok) => setTimeout(ok, 5000)); b = before0; a = freeMb(); }
  }
  config.wpick = pickDone(config.wpick, day, closed + arch.size > 0, ids.length > 0 && !sent && !closed && !left); saveConfig(); // 도우미가 꺼져 세션 보관을 못 맡긴 것만이면 실패로 안 셈(그날 정리가 멈추지 않게)
  log("wpick done closed " + closed + " left " + left + " ses " + arch.size + "/" + ids.length + " dropped " + dropped);
  cmdReport(c.id, "done", pickMsg({ c: closed, l: left, x: dropped, arch: arch.size, want: ids.length, sent, ok: okN, no: noN, sk: skN, b, a }));
  setTimeout(pushRelay, 3000); // 홈 카드가 바로 바뀌게 — 1분을 기다리지 않고 지금 상태도 보냄
}
// ── 폰 앱에서 디스크 골라 정리하기 ──
// 목록: 폰이 서명한 disk_pick_list → 정리 목록(종류·크기·개수 — 경로·파일 이름 없이)을 이 PC의 자료 열쇠로 잠가 중계에 올림(서버는 못 읽음)
// 고르기: 폰이 서명한 disk_pick_<번호표>_<번호 묶음> → 같은 목록 · 5분 안 · 고를 수 있는 것만 → 경로마다 다시 확인한 뒤 압축 보관·지우기
// 하루 5번 · 연속 두 번 아무것도 못 하면 그날 멈춤 · 윈도 보안 위협이면 멈춤 · 목록 만들기와 정리는 따로 도는 일꾼에서(에이전트가 멈추지 않게)
let dpick = null; // 폰에 보낸 마지막 목록(PC 안에만 — 번호 → 종류와 경로)
const dpickAad = (cid) => "dpick|" + config.relay.deviceId + "|" + cid;
let userSidC = null;
function userSid() {
  if (userSidC !== null) return userSidC || null;
  try { const m = /"(S-1-[\d-]+)"/.exec(spawnSync(path.join(process.env.SystemRoot || "C:\\Windows", "System32", "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true, timeout: 10_000 }).stdout || ""); userSidC = m ? m[1] : ""; } catch { userSidC = ""; }
  return userSidC || null;
}
function dpickCtx() {
  const home = os.homedir();
  return { home, temp: os.tmpdir(), localApp: process.env.LOCALAPPDATA || path.join(home, "AppData", "Local"), now: Date.now(), appCli: appCliIds(), busyDirs: busySessionDirs(), projects: projectsFrom(home), drive: path.parse(home).root.slice(0, 2).toUpperCase(), sid: userSid() };
}
async function dpickList(c) {
  if (!dataKey.ready()) { await wpickPost(c.id, { err: "nodk" }); return cmdReport(c.id, "failed", "dpick nodk"); }
  cmdReport(c.id, "running");
  try {
    const ctx = dpickCtx(), T = await inWorker("find", { ctx }), cur = diskRates.find((x) => x.d === ctx.drive);
    const P = buildDiskPick(T, { ticket: crypto.randomBytes(4).toString("hex"), d: ctx.drive, freeGb: cur?.freeGb, totalGb: cur?.totalGb });
    const box = dataKey.sealText(dpickAad(c.id), JSON.stringify(P.view));
    if (!box) throw new Error("seal");
    dpick = P;
    const sent = await wpickPost(c.id, { box });
    log("dpick list " + P.items.map((x) => x.k + (x.pick ? "" : "(in use)")).join(",") + (T.done ? "" : " (time limit)") + (sent ? "" : " - not sent"));
    cmdReport(c.id, sent ? "done" : "failed", sent ? "dpick list " + P.items.length : "dpick fail");
  } catch (e) {
    log("dpick list", String(e.message || e).slice(0, 120));
    await wpickPost(c.id, { err: "fail" });
    cmdReport(c.id, "failed", "dpick fail");
  }
}
async function dpickRun(c) {
  if (winsecThreat()) return cmdReport(c.id, "failed", WS_STOP_MSG);
  const pick = parseDiskPick(c.action), chk = checkDiskPick(dpick, pick);
  if (chk.error) { log("dpick refused", chk.error); return cmdReport(c.id, "failed", "dpick " + chk.error); }
  const day = localDay(), g = dpickGate(config.dpick, day);
  config.dpick = g.rec; saveConfig();
  if (!g.ok) { log("dpick refused", g.why); return cmdReport(c.id, "failed", "dpick " + g.why); }
  const P = dpick; dpick = null; // 한 목록은 한 번만
  cmdReport(c.id, "running");
  let r = null;
  try { r = await inWorker("run", { items: chk.items.map((x) => ({ k: x.k, paths: x.paths })), ctx: dpickCtx() }); } catch (e) { log("dpick run", String(e.message || e).slice(0, 120)); }
  const any = !!r && (r.freed > 0 || r.archived > 0);
  config.dpick = dpickDone(config.dpick, day, any); saveConfig();
  if (!r) return cmdReport(c.id, "failed", "dpick fail");
  const msg = dpickResult(r), m = /f=([\d.]+) s=([\d.]+)/.exec(msg);
  log(msg + " kinds " + r.kinds.join(",") + " archived " + r.archived);
  if (any) { const e = { src: "homebase", t: new Date().toISOString(), kind: "disk_result", id: 0, detail: { d: P.d, gb: Number(m[1]), sk: Number(m[2]) } }; if (addEvent(e)) newSinceRelay.push(e); pushSoon(); } // 저장 공간 그래프의 「정리한 날」 — 숫자만
  cmdReport(c.id, "done", msg);
}
// ── 강제 닫기 — 모두 맞아야: 이 목록에서 회원이 고른 번호 · 지금 꼬리표가 「남은 것」(사용 중·모름·오래 도는 도구·「일부러」 표시는 절대 아님)
// · 정중한 닫기를 해 봤는데 안 됨 · 회원이 두 번째 물음에 「네」(도우미가 --force로 넘김) · 닫기 직전 나무를 다시 봐서 그대로(번호+시작 시각 · 새 하위 프로그램 없음 · 다시 재도 「남은 것」) — 그 나무만 · 시스템·자기 자신·AI 앱은 처음부터 목록에 없음
function forceGate(x) {
  if (x.label !== "left") return "not_left";
  if (x.tool) return "tool";
  if ((x.lwhy || []).some((w) => w === "kept" || w === "refused" || w === "unsure")) return "kept";
  return null;
}
function wasteCloseForce(kind, idx, listId) {
  const L = wasteList;
  if (kind !== "ai") return Promise.resolve({ error: "force_ai_only" });
  if (!L) return Promise.resolve({ error: "list_stale" });
  const triedOk = !!L.failedAt && Date.now() - L.failedAt <= 10 * 60e3; // 정중한 닫기를 이 목록에서 10분 안에 해 봤음
  if (listId && listId !== L.id) return Promise.resolve({ error: "list_changed" });
  const items = L.ai.filter((x) => idx.includes(x.i));
  if (!items.length) return Promise.resolve({ error: "none_picked" });
  const refused = items.map((x) => ({ i: x.i, why: !(triedOk && L.failed && L.failed.has(x.i)) ? "not_tried" : forceGate(x) })).filter((r) => r.why);
  if (refused.length) return Promise.resolve({ error: "force_refused", refused });
  return Promise.resolve(scanWaste()).then(() => liveKeys(items.map((x) => x.root))).then((live) => {
    const ok = [], dropped = [];
    for (const x of items) {
      const g = (wasteLast?.groups || []).find((q) => q.key === x.rootKey), keys0 = new Set(x.keys || []);
      const same = !!g && live.has(x.rootKey) && g.label === "left" && !g.tool && (g.keys || []).every((k) => keys0.has(k)); // 새 하위 프로그램·움직임이 생겼으면 뺌
      (same ? ok : dropped).push(x);
    }
    const run = (cmd, args) => new Promise((res) => execFile(cmd, args, { windowsHide: true, timeout: 20_000 }, () => res()));
    return Promise.all(ok.map((x) => run("taskkill.exe", ["/T", "/F", "/PID", String(x.root)]))).then(() => new Promise((res) => setTimeout(res, 3000))).then(() => { // 그 나무만(/T · 뿌리 번호)
      const closed = ok.filter((x) => !alive(x.root)), left = ok.filter((x) => !closed.includes(x));
      wasteLog([{ list: L.id, choice: "forced", kind, picked: idx, closed: closed.map((x) => x.i), left: left.map((x) => x.i), dropped: dropped.map((x) => x.i) }]);
      if (closed.length) { tidyRoundAdd(closed); log("waste forced " + closed.length); for (const x of closed) if (x.sig) closedWatch.push({ sig: x.sig, at: Date.now() }); } // 후회 30분 지켜보기 그대로
      for (const x of closed) L.failed.delete(x.i);
      return { forced: true, closed: closed.map((x) => ({ i: x.i, names: x.names, ramMb: x.ramMb, cpu: x.cpu })), left: left.map((x) => ({ i: x.i, names: x.names, win: false })), dropped: dropped.map((x) => ({ i: x.i, names: x.names })) };
    });
  });
}
// ── 메모리 정리 차례: hb waste가 열고 → 세션 보관(도우미가 Claude 앱 보관 기능으로)·hb waste-close → hb waste-result tidy closed|none|kept로 닫음
// 결과 사건 waste_result { k: tidy, r, ses(실제 보관된 개수 — 목록에 있던 세션만 셈), availBefore·availAfter(정리 전·후 남은 메모리 MB), n·ramMb·cpu·mins·w·wh(닫은 프로그램 몫) } — 이름·번호는 안 보냄
const freeMb = () => Math.round(os.freemem() / 1048576);
// 판단 기록(PC 안에만 — %USERPROFILE%\.homebase\waste-decisions.jsonl · 이름·경로·번호 없이 표시·이유 코드·시간·CPU/읽기·쓰기·새 프로그램·도구 종류·회원이 고른 것) — 기준을 다듬을 때 쓸 정답 자료 · 1.5MB 넘으면 뒤 절반만 남김
function wasteLog(rows) {
  if (!rows || !rows.length) return;
  try {
    const f = path.join(DATA, "waste-decisions.jsonl"), t = new Date().toISOString();
    fs.appendFileSync(f, rows.map((x) => JSON.stringify({ t, ...x })).join("\n") + "\n");
    const st = fs.statSync(f); if (st.size > 1.5 * 1048576) { const L = fs.readFileSync(f, "utf8").split("\n"); fs.writeFileSync(f, L.slice(Math.floor(L.length / 2)).join("\n")); }
  } catch {}
}
let tidyRound = null;
const TIDY_AUTO_ON = false; // 끝난 세션 저절로 보관(claude_tidy) — 보류 중(「사용 중」 판단을 먼저 조사) · 서버도 켜기를 거절함
function tidyRoundStart(listed) {
  const now = Date.now();
  if (tidyRound && (tidyRound.closed.length || now - tidyRound.at < 30 * 60e3)) { for (const id of listed) if (!tidyRound.listed.includes(id)) tidyRound.listed.push(id); tidyRound.seen = now; return; } // 목록을 다시 봐도 같은 차례(전 메모리는 처음 것)
  if (tidyRound) clearTimeout(tidyRound.timer);
  tidyRound = { at: now, seen: now, before: freeMb(), listed: [...listed], closed: [] };
}
function tidyRoundAdd(closed) {
  if (!tidyRound) tidyRound = { at: Date.now(), seen: Date.now(), before: null, listed: [], closed: [] };
  tidyRound.closed.push(...closed.map((x) => ({ n: x.pids.length || 1, cpu: x.cpu || 0, ramMb: x.ramMb || 0, gpuMb: x.gpuMb || 0, mins: x.mins || 0, kind: x.kind || null, ai: x.ai || null })));
  clearTimeout(tidyRound.timer);
  tidyRound.timer = setTimeout(() => tidyFinish("closed", NaN).catch(() => {}), 15 * 60e3); // 도우미가 결과를 안 남기면 15분 뒤 저절로
}
function tidyEvent(d) {
  const e = { src: "homebase", t: new Date().toISOString(), kind: "waste_result", id: 0, detail: { k: "tidy", ...d } };
  if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
}
function tidyLaterFlush(force) {
  const L = config.tidyLater; if (!L || !L.d) return;
  if (!force && Date.now() - L.at < 110e3) return;
  delete config.tidyLater; saveConfig();
  const later = freeMb(), d = { ...L.d };
  if (Date.now() - L.at < 10 * 60e3 && Number.isFinite(d.availAfter) && later > d.availAfter) d.availLater = later; // 10분 넘게 지났으면(다시 켜진 뒤 등) 다른 일이 섞여 안 씀
  tidyEvent(d);
}
function tidyFinish(result, sesClaim) {
  if (!["closed", "none", "kept"].includes(result)) return Promise.resolve({ error: "bad" });
  const R = tidyRound; tidyRound = null; if (R) clearTimeout(R.timer);
  wasteLog([{ list: wasteList?.id || null, choice: result, ses: R ? archivedCount(R.listed) : 0, closedN: R ? R.closed.length : 0 }]);
  const ses = R ? archivedCount(R.listed) : 0; // 도우미가 말한 수(sesClaim) 대신 실제 보관된 수
  const claimed = Number.isFinite(sesClaim) ? sesClaim : null;
  if (!R || (!ses && !R.closed.length)) { const rr = result === "closed" ? "none" : result; tidyEvent({ r: rr }); return Promise.resolve({ ok: true, r: rr, ses: 0, claimed }); }
  return new Promise((ok) => setTimeout(ok, 5000)).then(() => { // 꺼진 프로세스의 메모리가 돌아올 틈
    const after = freeMb(), c = R.closed, cpu = Math.round(c.reduce((a, x) => a + x.cpu, 0) * 10) / 10, mins = Math.max(0, ...c.map((x) => x.mins)), w = Math.round(wasteSlope.v * cpu * 10) / 10;
    const d = { r: "closed", ses, ...(R.before != null ? { availBefore: R.before, availAfter: after } : {}), ...(c.length ? { n: c.reduce((a, x) => a + x.n, 0), cpu, ramMb: c.reduce((a, x) => a + x.ramMb, 0), gpuMb: c.reduce((a, x) => a + x.gpuMb, 0), mins, w, wh: Math.round(w * mins / 60), t: kindTally(c.filter((x) => x.kind)) } : {}) };
    // 결과 사건은 2분 뒤 한 번 더 재서 보냄(availLater) — 윈도가 닫힌 프로그램의 메모리를 천천히 돌려줘서 5초 값은 보통 적게 나옴 · 에이전트가 그사이 다시 켜져도 tidyCheck가 보냄
    if (config.tidyLater) tidyLaterFlush(true); // 앞 차례 결과가 아직 남았으면 먼저 보냄(잃지 않게)
    config.tidyLater = { d, at: Date.now() };
    config.tidyMem = { ...(config.tidyMem || {}), doneAt: Date.now() }; saveConfig(); wstat("acc"); // 받아들임 — 다음 권하기는 간격 뒤
    setTimeout(tidyLaterFlush, 115e3).unref?.();
    log("tidy done ses " + ses + " progs " + c.length);
    return { ok: true, r: "closed", ses, claimed, before: R.before, after, n: d.n || 0 };
  });
}
// 5분마다: 정리할 수 있는 양 = 끝난 세션 메모리 + 「쓸모없는 프로그램」 기준의 남은 프로그램 → 기준을 넘고 간격이 지났으면 사건 waste_found { k: tidy, ramMb, ses, n, busy, w }(숫자만)
function tidyCheck(r) {
  if (config.tidyLater && Date.now() - config.tidyLater.at > 3 * 60e3) tidyLaterFlush(true); // 다시 켜져서 2분 타이머를 놓친 결과
  const now = Date.now(), tp = tidyPrefs(config), progs = (r.found || []).filter((g) => g.label === "left"), ses = r.ses || [];
  const busyG = (r.found || []).filter((g) => g.label === "spin"), amt = ses.reduce((a, q) => a + q.proc.ramMb, 0) + progs.reduce((a, g) => a + g.ramMb, 0);
  config.tidyMem = config.tidyMem || {};
  const memFull = !!memLowNow && amt > 0 && !(config.tidyMem.foundAt && now - config.tidyMem.foundAt < 30 * 60e3); // 메모리 꽉 참 카드에 「끝난 세션 n개 · 남은 프로그램 n개」를 붙이려고(같은 사건 · 숫자만)
  if (tidyDue(config.tidyMem, amt, now, tp) || memFull) {
    config.tidyMem.foundAt = now; saveConfig(); wstat("shown");
    const e = { src: "homebase", t: new Date(now).toISOString(), kind: "waste_found", id: "tidy@" + new Date(now).toISOString().slice(0, 16), detail: { k: "tidy", ramMb: amt, ses: ses.length, n: progs.reduce((a, g) => a + g.n, 0), busy: busyG.length, w: Math.round(wasteSlope.v * busyG.reduce((a, g) => a + g.cpu, 0) * 10) / 10, ...(progs.length ? { t: kindTally(progs) } : {}) } };
    if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
    log("tidy found " + amt + "MB ses " + ses.length + " progs " + progs.length);
  }
  // 끝난 세션 저절로 보관(저절로 살리기 claude_tidy — 기본 끔 · 폰 서명으로 켬): 끝난 지 3시간 넘은 세션만 · 3시간 간격 · 하루 4번 · 사람이 PC를 쓰면 미룸 · 프로그램은 안 닫음
  const ap = autoPrefs(config), rec = ses.filter((q) => now - q.endedAt >= TIDY.recH * 3600e3).slice(0, 10);
  if (TIDY_AUTO_ON && ap.claudeTidy && rec.length && amt >= tp.thrMb && !(config.tidyMem.autoAt && now - config.tidyMem.autoAt < 3 * 3600e3)) {
    const ids = rec.map((q) => q.localId), before = freeMb();
    autoRun("claude_tidy", true, true, (done) => {
      config.tidyMem.autoAt = Date.now(); saveConfig();
      autoPend({ kind: "tidy", ids })(() => setTimeout(() => {
        const n = archivedCount(ids), after = freeMb();
        if (n) { tidyEvent({ r: "closed", ses: n, availBefore: before, availAfter: after }); config.tidyMem.doneAt = Date.now(); saveConfig(); }
        done(n > 0, { ses: n, ramMb: Math.max(0, after - before) });
      }, 5000));
    }, null);
  }
}
// ── 2단계 ──
// 회원 표시(PC 안 waste-marks.json — 프로그램 파일 이름|작업 폴더 이름만): keep = 「일부러 도는 것 — 다음부터 건드리지 않기」 · refused = 「지금은 아님」(그 실행이 끝나 새로 뜰 때까지)
function wasteMarks() { try { const j = JSON.parse(fs.readFileSync(path.join(DATA, "waste-marks.json"), "utf8")); return { keep: Array.isArray(j.keep) ? j.keep.slice(-200) : [], refused: Array.isArray(j.refused) ? j.refused.filter((x) => x && Date.now() - (x.at || 0) < 14 * 86400e3).slice(-200) : [] }; } catch { return { keep: [], refused: [] }; } }
function wasteMark(kind, idx, mark, listId) {
  const L = wasteList;
  if (kind !== "ai" || !L || Date.now() - L.at > 30 * 60e3) return { error: "list_stale" };
  if (listId && listId !== L.id) return { error: "list_changed" };
  const items = L.ai.filter((x) => idx.includes(x.i) && x.sig);
  if (!items.length) return { error: "none_picked" };
  const m = wasteMarks();
  for (const x of items) { if (mark === "keep") { if (!m.keep.includes(x.sig)) m.keep.push(x.sig); } else m.refused.push({ sig: x.sig, start: x.start, at: Date.now() }); }
  try { fs.writeFileSync(path.join(DATA, "waste-marks.json"), JSON.stringify(m)); } catch {}
  wasteLog(items.map((x) => ({ list: L.id, choice: mark, kind: "ai", i: x.i, label: x.label, label2: x.label2, tool2: x.kind })));
  if (mark === "keep" && config.tidyMem?.doneAt && Date.now() - config.tidyMem.doneAt < 30 * 60e3) wstat("keep", items.length); // 정리 뒤 30분 안 「건드리지 않기」 — 잘못 권한 신호
  return { ok: true, n: items.length };
}
// 안전 신호(개수만 — 날짜별): 카드 보임(shown) · 정리함(acc) · 정리 뒤 30분 안 「건드리지 않기」(keep) · 수시 정리 끔(off) · 후회(regret) · 그림자 「권했을 것」(shadow) + 종류 번호별(t_dev…) — 다음 날 한 번 보냄(waste_result k=tidy r=stats)
const closedWatch = [];
function wstat(k, n = 1, kindCode = null) {
  const day = localDay(); config.wasteStats = config.wasteStats && config.wasteStats.day === day ? config.wasteStats : flushWstat(day);
  config.wasteStats[k] = (config.wasteStats[k] || 0) + n;
  if (kindCode && KIND_CODES.includes(kindCode)) config.wasteStats["t_" + kindCode] = (config.wasteStats["t_" + kindCode] || 0) + n;
  saveConfig();
}
function flushWstat(day) {
  const w = config.wasteStats;
  if (w && w.day && w.day !== day) { const { day: d, seen, ...nums } = w; if (Object.values(nums).some((v) => v > 0)) { const e = { src: "homebase", t: d + "T23:59:59.000Z", kind: "waste_result", id: "wstat@" + d, detail: { k: "tidy", r: "stats", ...nums } }; if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); } } }
  return { day, seen: [] };
}
function regretCheck(snap) {
  const now = Date.now();
  for (let i = closedWatch.length - 1; i >= 0; i--) { if (now - closedWatch[i].at > 30 * 60e3) closedWatch.splice(i, 1); }
  if (!closedWatch.length) return;
  const sigs = new Set((wasteLast?.groups || []).filter((g) => g.start && Date.parse(g.start) > 0).map((g) => g.sig + "@" + g.start));
  for (let i = closedWatch.length - 1; i >= 0; i--) { const w = closedWatch[i]; if ([...sigs].some((x) => x.startsWith(w.sig + "@") && Date.parse(x.slice(w.sig.length + 1)) > w.at)) { wstat("regret"); log("waste regret " + w.sig.split("|")[0]); closedWatch.splice(i, 1); } } // 닫은 뒤 30분 안에 같은 것이 다시 켜짐 — 판단은 PC 안에서만
}
function shadowCount(r) { // 그림자: 새 규칙이 「남은 것」이라 했을 묶음(같은 실행은 하루 한 번)
  const day = localDay(); if (!config.wasteStats || config.wasteStats.day !== day) config.wasteStats = flushWstat(day);
  const seen = new Set(config.wasteStats.seen || []);
  for (const g of r.groups || []) if (g.label2 === "left" && !seen.has(g.key)) { seen.add(g.key); wstat("shadow", 1, g.kind); }
  config.wasteStats.seen = [...seen].slice(-200);
}
// ── 메모리가 모자라면 고른 종류 닫기(저절로 살리기 mem_close) ──
// 서버 스위치 memClose: shadow(닫았을 것만 셈 — 처음 2주) · live(닫기) · off(모두 멈춤) — 서버가 말하지 않으면 shadow
// 닫기: 고른 묶음의 「번호|시작 시각」이 그대로일 때만 · 정중한 닫기 → 안 닫히면 다시 확인하고 그 나무만 강제로 · 닫은 것은 30분 지켜봄(같은 것이 다시 켜지면 그 종류 멈춤)
const CX_LEFT_ON = true; // ChatGPT 대화가 남긴 것도 찾기
let cxWaste = { dirs: [], busyDirs: [], busy: true, at: 0 }; // ChatGPT 대화의 작업 폴더(소문자 전체 경로 — PC 안에서만) · 지금 일하는 대화가 있나
let mcLow = {}, mcLowMins = 0, mcBusy = busyFlag("mcBusy", 10 * 60e3, log);
const mcWatch = [], mcShadowSeen = new Map();
let memCloseMode = MC_MODES.includes(config.memCloseMode) ? config.memCloseMode : "shadow";
function mcEvent(d) { const e = { src: "homebase", t: new Date().toISOString(), kind: "auto_done", id: "auto:mem_close@" + new Date().toISOString().slice(0, 16) + ":" + d.r + (d.k ? ":" + d.k : ""), detail: { a: "mem_close", ...d } }; if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); } }
function memCloseTick(r) {
  const now = Date.now(), P = mcPrefs(config);
  for (const k of mcRegret(mcWatch, r.groups || [], now)) { // 잘못 닫음 — 그 종류를 바로 멈추고 알림(회원이 폰에서 그 종류를 다시 골라야 풀림)
    config.memClose = { ...(config.memClose || {}), stopped: { ...((config.memClose || {}).stopped || {}), [k]: now } }; saveConfig();
    wstat("mcr"); mcEvent({ r: "stop", why: "regret", k }); log("memclose regret " + k);
  }
  const gate = mcGate(mcPrefs(config), memCloseMode, mcLowMins);
  if ((gate !== "shadow" && gate !== "live") || mcBusy.on || winsecThreat()) return;
  if (config.memClose?.lastAt && now - config.memClose.lastAt < 30 * 60e3) return; // 한 번 한 뒤 30분은 쉼
  const { pick, skip } = mcPick(r.groups || [], P, wasteMarks());
  if (!pick.length) { log("memclose: low " + mcLowMins + "min · nothing to close " + JSON.stringify(skip)); return; }
  mcBusy.on = true;
  idleMs((ms) => { // 사람이 최근 5분 안에 PC를 썼거나 못 읽으면 안 함(프로그램을 닫는 일이라 모르면 하지 않음)
    if (ms == null || userBusy(ms)) { mcBusy.on = false; log("memclose: someone may be using the PC, later"); return; }
    if (gate === "shadow") { // 닫았을 것만 셈(같은 실행은 하루 한 번) — PC 기록에도 종류·크기만
      const day = localDay(); let n = 0;
      for (const g of pick) { const k = day + g.key; if (!mcShadowSeen.has(k)) { mcShadowSeen.set(k, 1); n++; } }
      while (mcShadowSeen.size > 500) mcShadowSeen.delete(mcShadowSeen.keys().next().value);
      if (n) { wstat("mcs", n); wasteLog(pick.map((g) => ({ choice: "mc_shadow", kind: g.kind, ai: g.ai, ramMb: g.ramMb, label2: g.label2 }))); log("memclose shadow " + n); }
      config.memClose = { ...(config.memClose || {}), lastAt: now }; saveConfig(); mcBusy.on = false; return;
    }
    liveKeys(pick.flatMap((g) => g.pids || [])).then((live) => { // 그사이 바뀐 묶음은 빼고, 남은 게 없으면 시도로 세지 않음
      const ok = pick.filter((g) => mcSame(live, g));
      if (!ok.length) { mcBusy.on = false; log("memclose: picked programs changed, skip"); return; }
      autoRun("mem_close", P.on, false, (done) => {
        config.memClose = { ...(config.memClose || {}), lastAt: Date.now() }; saveConfig();
        mcCloseNow(ok).then((res) => { mcLow.since = null; done(res.n > 0, { n: res.n, ramMb: res.ramMb }); }, () => done(false));
      }, () => { mcBusy.on = false; });
    }, () => { mcBusy.on = false; });
  });
}
const mcSame = (live, g) => live.has(g.rootKey) && (g.keys || []).every((k) => live.has(k)); // 닫기 직전: 번호|시작 시각이 그대로(번호 재사용 막기)
function mcCloseNow(pick) {
  const run = (args) => new Promise((ok) => execFile("taskkill.exe", args, { windowsHide: true, timeout: 20_000 }, () => ok()));
  return liveKeys(pick.flatMap((g) => g.pids || [])).then((live) => {
    const ok = pick.filter((g) => mcSame(live, g));
    return Promise.all(ok.map((g) => run(["/T", "/PID", String(g.root)]))).then(() => new Promise((res) => setTimeout(res, 4000))).then(() => {
      const still = ok.filter((g) => alive(g.root));
      if (!still.length) return ok;
      return liveKeys(still.map((g) => g.root)).then((live2) => Promise.all(still.filter((g) => live2.has(g.rootKey)).map((g) => run(["/T", "/F", "/PID", String(g.root)])))).then(() => new Promise((res) => setTimeout(res, 3000))).then(() => ok); // 콘솔 프로그램은 정중한 닫기를 못 받음 — 같은 나무일 때만
    });
  }).then((tried) => {
    const closed = tried.filter((g) => !alive(g.root));
    for (const g of closed) mcWatch.push({ sig: g.sig, kind: g.kind, at: Date.now() });
    wasteLog([{ choice: "mc_closed", n: closed.length, tried: tried.length, kinds: closed.map((g) => g.kind) }]);
    log("memclose closed " + closed.length + "/" + pick.length);
    return { n: closed.length, ramMb: closed.reduce((a, g) => a + (g.ramMb || 0), 0) };
  });
}
function wasteResult(kind, result) {
  if (!["ai", "room", "ssd"].includes(kind) || !["none", "kept"].includes(result)) return { error: "bad" };
  const e = { src: "homebase", t: new Date().toISOString(), kind: "waste_result", id: 0, detail: { k: kind, r: result } };
  if (addEvent(e)) { newSinceRelay.push(e); pushSoon(); }
  let tuned = false;
  if (result === "none") { tuned = tuneAfterNone(config, kind); saveConfig(); if (tuned) log("waste tune " + kind + " " + JSON.stringify(config.wasteTune)); }
  return { ok: true, tuned };
}

// ── PC 점검표 ─────────────────────────────────────
let lastChecks = null, checksDirty = false, lastRelayOkAt = null, lastHookAt = null, lastAppStart = null, checking = null, checkingAt = 0;
// fresh: 사람이 「다시 점검」을 눌렀을 때 — 이미 도는 점검은 누르기 전에 읽은 값이라, 그게 끝난 뒤 한 번 더 돎
function doChecks(fresh) {
  if (checking && Date.now() - checkingAt < 5 * 60e3) return fresh === true ? checking.catch(() => {}).then(() => doChecks()) : checking;
  if (checking) log("checks: stuck 5 min - starting over");
  checkingAt = Date.now();
  const mine = checking = runChecks({ storeStartup: STORE.store ? readStartupState(STORE.pfn) : undefined, codex: codexCheckCtx(), dataDir: DATA, heal: config.heal.relaunchClaudeApp, rcEnabled: !!config.rcServer.enabled, rcServer: rcServers ? rcServers.status() : null, lastHookAt, lastRelayOkAt, keepAwake: config.keepAwake !== false })
    .then((c) => {
      const prev = lastChecks; lastChecks = c; checksDirty = true; writeLocalSnap();
      const nb = prev && prev.items ? newlyBad(prev.items, c.items) : [];
      if (nb.length && codexCli && codexRunning === true && codexHelperThread) {
        const text = CODEX_ASK.codex_ask_checks[pcLang] || CODEX_ASK.codex_ask_checks.en;
        autoRun("codex_checks", autoPrefs(config).codexChecks, false, (done) => execFile(codexCli, codexQueueArgs(codexHelperThread, text), { cwd: os.homedir(), windowsHide: true, timeout: 30_000 }, (err) => { if (err) log("codex queue", String(err.message || err).slice(0, 120)); done(!err); }));
      }
    }).catch((e) => log("checks", String(e).slice(0, 120))).finally(() => { if (checking === mine) checking = null; });
  return checking;
}

// PC 안 연결(127.0.0.1)이 막힌 곳(Codex 샌드박스 등)에서도 hb status·checks가 읽게 — 같은 PC 안 파일에만(밖으로 안 보냄)
// 서버로 소식 보내기 상태(지킴이·hb가 봄 — 시각과 참/거짓만): 켜진 시각 · 마지막 성공 · 서버가 마지막으로 대답한 시각 · 다시 켜도 소용없는 상태(연결 전·열쇠 복제로 멈춤)
const AGENT_STARTED = new Date().toISOString();
function relaySnap() { return { at: new Date().toISOString(), version: VERSION, pid: process.pid, startedAt: AGENT_STARTED, relayOkAt: lastRelayOkAt, relayHeardAt, relayHold: relayCloned || !(config.relay?.url && config.relay?.deviceToken) }; }
// 에이전트는 살아 있는데 서버로 소식을 못 보내는 채 멈춘 때 — 지킴이가 인터넷이 되는 걸 확인하고 부르면 스스로 다시 켬
function relayRestart() {
  const snap = relaySnap();
  if (!relayStale(snap)) return { restarting: false, why: "fresh" };
  const f = path.join(DATA, "relay-restart.json");
  let rec = null; try { rec = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
  const a = restartAllowed(rec);
  if (!a.ok) return { restarting: false, why: "limit" };
  try { fs.writeFileSync(f, JSON.stringify(a.rec)); } catch {}
  const mins = Math.round((Date.now() - Date.parse(relayHeardAt || AGENT_STARTED)) / 60e3);
  log("relay: no answer from the server for " + mins + " min while the internet works - restarting (watchdog, " + a.rec.n + " today)");
  restartSelf("relay");
  return { restarting: true };
}
// 스스로 정리하고 끝낸 뒤 다시 켜기(강제 종료 없이) — 웹 설치판: 「Homebase Agent」 예약 작업을 먼저 부르고 끝냄(새 판이 자리가 빌 때까지 기다림) · 스토어판: 실행기가 10초 뒤 다시 띄움
function restartSelf(why) {
  setTimeout(() => {
    try { writeLocalSnap(); } catch {}
    if (STORE.store) { process.exit(75); return; }
    const r = spawnSync("schtasks.exe", ["/run", "/tn", "Homebase Agent"], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
    log("restart (" + why + "): schtasks /run", r.status === 0 ? "ok" : "failed " + String(r.stderr || r.stdout).slice(0, 120));
    server.close();
    setTimeout(() => process.exit(0), 500);
  }, 500);
}
// hb restart — 사람·도우미가 부르는 다시 켜기(하루 6번)
function manualRestart() {
  const f = path.join(DATA, "agent-restart.json");
  let rec = null; try { rec = JSON.parse(fs.readFileSync(f, "utf8")); } catch {}
  const a = restartAllowed(rec, Date.now(), 6);
  if (!a.ok) return { restarting: false, why: "limit" };
  try { fs.writeFileSync(f, JSON.stringify(a.rec)); } catch {}
  log("restart asked (hb restart, " + a.rec.n + " today)");
  restartSelf("hb");
  return { restarting: true };
}
function writeLocalSnap() {
  try {
    fs.writeFileSync(path.join(DATA, "alive.json"), JSON.stringify(relaySnap()));
    if (lastChecks) {
      const ul = usageLoginCheck(config.usageMeter === true, readCliState(DATA));
      fs.writeFileSync(path.join(DATA, "checks-last.json"), JSON.stringify(ul && lastChecks.at ? { ...lastChecks, items: [...(lastChecks.items || []), ul] } : lastChecks));
    }
  } catch {}
}
setTimeout(writeLocalSnap, 5000); setInterval(writeLocalSnap, 60_000);

// ── 시작 ─────────────────────────────────────────
loadEvents();
try { healDays.loadText(fs.readFileSync(EVENTS_PATH, "utf8")); } catch {}
if (!config.evSalt) { config.evSalt = crypto.randomBytes(24).toString("hex"); try { saveConfig(); } catch {} } // 사건 고정 번호용 PC 안 열쇠(밖으로 안 나감)
lastHookAt = [...events].reverse().find((e) => e.src === "claude_code")?.t || null;
lastWinEventAt = [...events].filter((e) => e.src === "windows").map((e) => e.t).sort().pop() || null;
// 켤 때 최근 7일 사건을 중계 서버로 다시 보냄(서버가 같은 사건은 거름 — 꺼져 있던 동안·등록 전 기록 메우기)
{ const since = new Date(Date.now() - 7 * 86400e3).toISOString(); newSinceRelay.push(...events.filter((e) => e.t >= since)); }
// ── 스토어판 켤 때 ──
if (STORE.store) {
  try { if (writeHbCmd(DATA)) log("store: hb.cmd points to the app alias"); } catch (e) { log("store: hb.cmd", String(e).slice(0, 120)); }
  try { if (syncFile(path.join(HERE, "SKILL.md"), path.join(os.homedir(), ".claude", "skills", "homebase", "SKILL.md"))) log("store: Claude helper skill updated"); } catch (e) { log("store: skill", String(e).slice(0, 120)); }
  setTimeout(() => { try { log("store: watchdog task", registerWatchdog(DATA) ? "ok" : "failed"); } catch (e) { log("store: watchdog task", String(e).slice(0, 120)); } }, 15_000);
  // 「Claude 사용량 보기」를 켠 채 옮겨 왔으면 상태 줄 명령을 별칭으로
  try { if (meterInstalled() && !meterIsCommand(CLAUDE_SETTINGS, meterCmd())) { const r = enableMeter({ dataDir: DATA, command: meterCmd() }); log("store: status line moved to the alias", r.ok ? "ok" : r.reason); } } catch {}
  if (!linkedNow()) {
    setTimeout(() => storeOpenPage(false), 3000);
    // 브라우저의 「이 PC 연결」(link.mjs → claim.mjs)이 config.json에 연결을 적으면 새 연결로 다시 켬(실행기가 10초 뒤 다시 띄움)
    const linkWatch = setInterval(() => {
      let c = null; try { c = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8").replace(/^\uFEFF/, "")); } catch {}
      if (c?.relay?.url && (c.relay.deviceToken || c.relay.deviceTokenDp)) { clearInterval(linkWatch); log("store: linked — restarting with the new link"); setTimeout(() => process.exit(75), 500); }
    }, 5000);
  }
}
if (adoptOn()) {
  adoptWatch();
  const mark = path.join(DATA, "adopt-page-at.txt"); let lastOpen = 0; try { lastOpen = Number(fs.readFileSync(mark, "utf8")) || 0; } catch {}
  if (Date.now() - lastOpen > 12 * 3600e3) setTimeout(() => { if (adoptOn()) { try { fs.writeFileSync(mark, String(Date.now())); } catch {} adoptOpenPage(); } }, 4000);
}
setInterval(() => { adoptTick().catch(() => {}); }, 4000);
startCollector();
let rcServers = null;
if (config.rcServer.enabled) {
  rcServers = startRcServers({
    folders: config.rcServer.folders.map((dir) => ({ dir, name: `${config.deviceName} · ${path.basename(dir)}` })),
    permissionMode: config.rcServer.permissionMode || "",
    dataDir: DATA,
    onEvent: (kind, detail) => { const e = { src: "homebase", t: new Date().toISOString(), kind, id: 0, detail }; if (addEvent(e)) newSinceRelay.push(e); },
    log,
  });
}
pollEvents();
checkAgents();
setInterval(pollEvents, 60_000);
setTimeout(scanWaste, 2 * 60e3); setInterval(scanWaste, 5 * 60e3); // 쓸모없이 잡아먹는 프로그램 — 5분마다
setInterval(checkAgents, 30_000);
setTimeout(readWinsec, 15_000); setInterval(readWinsec, 5 * 60e3); // 윈도 보안 — 시작 · 5분마다 · 「다시 점검」 때
setTimeout(checkLocalAi, 20_000); setInterval(checkLocalAi, 60_000); // 로컬 AI 서버 — 1분마다
setTimeout(() => pollCliUsage(true), 90_000); // Claude 사용량 — 켜고 1분 반 뒤 한 번, 그 뒤 1분마다 차례인지 봄
setInterval(() => pollCliUsage(false), 60_000);
setInterval(watchSessions, 10_000);
setInterval(pollCodexApprovalInbox, 1_000); // Codex가 실제 승인을 요청하는 순간 감지 — 명령 내용은 기록하지 않음
setInterval(() => relayLoop.tick(), 30_000); // 걸린 차례 풀기·잃은 차례 다시 잡기
scheduleRelay(30); // 그 뒤로는 보낼 때마다 다음 차례를 잡음(서버가 알려 준 간격)
setTimeout(doChecks, 60_000); // 켜고 1분 뒤(중계에 한 번 붙은 다음) 한 번
setTimeout(readSpecs, 45_000);
setTimeout(refreshWol, 20_000);
setInterval(refreshWol, 10 * 60e3);
setTimeout(refreshWakeTimers, 25_000);
setInterval(refreshWakeTimers, 60 * 60e3);
// 끈 상태로 켜졌는데 예전 깨우기 작업이 남아 있으면 지움
setTimeout(() => { if (config.wakeForSched !== true) wakeTaskExists().then((x) => { if (x) removeWakeTask().then(() => log("wake task removed (off)")); }); }, 30_000);
setInterval(readSpecs, 24 * 3600e3);
// ── 자동 업데이트(설치 폴더에서 돌 때만): 켜고 3분 뒤, 그다음 6시간마다 — 서명·해시·문법 확인 뒤 교체 → 「코드 바뀜」으로 새 판 다시 켜기
async function autoUpdate() {
  if (STORE.store || config.autoUpdate === false || !config.relay?.url) return; // 스토어판: 업데이트는 Microsoft Store로만(정책 10.2.2)
  try {
    const r = await checkUpdate({ appDir: HERE, relayUrl: config.relay.url, deviceId: config.relay?.deviceId || null, skillDir: path.join(os.homedir(), ".claude", "skills", "homebase"), log });
    if (r.status === "updated") { const e = { src: "homebase", t: new Date().toISOString(), kind: "agent_updated", id: String(r.to), detail: { from: r.from, to: r.to } }; if (addEvent(e)) newSinceRelay.push(e); }
    else if (r.status === "error") log("update: " + r.why);
  } catch (e) { log("update error", String(e).slice(0, 120)); }
}
setTimeout(autoUpdate, 3 * 60e3);
// VBScript 없이 띄우기로 옮기기(2026-11-27 — 윈도가 2027년쯤부터 VBScript를 기본으로 끔): 「Homebase Agent」·「Homebase Watchdog」이
// 아직 옛 wscript + .vbs면 install.ps1 -Migrate가 conhost --headless로 다시 올림(켜기·끄기는 안 함). 켤 때 한 번, 설치된 폴더(manifest.json)에서만.
// 90초 뒤 — 깨우기 작업(syncWake)이 먼저 새 방식으로 올라가 있어야 옛 .vbs 파일까지 지움
setTimeout(() => {
  if (process.platform !== "win32" || !fs.existsSync(path.join(HERE, "manifest.json")) || !fs.existsSync(path.join(HERE, "install.ps1"))) return;
  execFile("powershell.exe", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-File", path.join(HERE, "install.ps1"), "-Node", process.execPath, "-Migrate"], { windowsHide: true, timeout: 60_000 },
    (err, out, er) => log("task migrate:", err ? "failed " + String(er || err).replace(/\s+/g, " ").slice(0, 200) : String(out).trim().slice(0, 200)));
}, 90e3);
setInterval(autoUpdate, 6 * 3600e3);
setInterval(doChecks, 24 * 3600e3);
process.on("uncaughtException", (e) => log("uncaught", String(e.stack || e).slice(0, 500)));

// ── 새 코드로 스스로 다시 켜기: 에이전트 폴더의 .mjs·.ps1이 바뀌면(git pull·고침) 문법 검사 뒤 다시 시작 ──
// 다시 켜는 것은 「Homebase Agent」 예약 작업(3초 뒤) — 문법이 틀리면 다시 켜지 않고 기록만(지금 판이 계속 돎)
// 윈도의 fs.watch는 읽기·백신 검사에도 울려서, 파일 내용 지문이 실제로 바뀐 때만 다시 켬
let reloadTimer = null;
const codePrint = () => { const h = crypto.createHash("sha256"); for (const f of fs.readdirSync(HERE).filter((x) => /\.(mjs|ps1)$/.test(x)).sort()) { h.update(f); try { h.update(fs.readFileSync(path.join(HERE, f))); } catch {} } return h.digest("hex"); };
const bootPrint = codePrint();
if (!STORE.store) try { // 스토어판 폴더(WindowsApps)는 판마다 새로 깔려서 지켜볼 일이 없음
  fs.watch(HERE, (ev, name) => {
    if (!name || !/\.(mjs|ps1)$/.test(name)) return;
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(() => {
      if (codePrint() === bootPrint) return;
      for (const f of fs.readdirSync(HERE).filter((x) => x.endsWith(".mjs"))) {
        const r = spawnSync(process.execPath, ["--check", path.join(HERE, f)], { encoding: "utf8", windowsHide: true });
        if (r.status !== 0) { log("reload skipped — syntax error in", f, String(r.stderr).slice(0, 200)); return; }
      }
      { const here = fs.readdirSync(HERE), miss = missingImports((n) => { try { return fs.readFileSync(path.join(HERE, n), "utf8"); } catch { return null; } }, here.filter((x) => x.endsWith(".mjs")), new Set(here));
        if (miss.length) { log("reload skipped — missing file", miss.map(([t, by]) => t + " (" + by + ")").slice(0, 3).join(", ")); return; } }
      log("code changed — restarting agent");
      const e = { src: "homebase", t: new Date().toISOString(), kind: "agent_reload", id: 0, detail: { from: VERSION } };
      if (addEvent(e)) newSinceRelay.push(e);
      pushRelay().finally(() => {
        // 새 판을 먼저 띄우고(예약 작업 — 자리가 빌 때까지 기다림) 옛 판은 끝냄. 실패해도 지킴이가 5분 안에 다시 켬
        const r = spawnSync("schtasks.exe", ["/run", "/tn", "Homebase Agent"], { encoding: "utf8", windowsHide: true, timeout: 15_000 });
        log("reload: schtasks /run", r.status === 0 ? "ok" : "failed " + String(r.stderr || r.stdout).slice(0, 120));
        server.close();
        setTimeout(() => process.exit(0), 500);
      });
    }, 8000);
  });
} catch (e) { log("watch failed", String(e).slice(0, 120)); }
