// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 쓸모없이 잡아먹는 프로그램 찾기
// 입력: procs.ps1의 프로그램 목록(이 PC 안에서만 — 이름·경로·명령줄은 서버로 안 보냄)
//  · AI가 남긴 것(ai): Claude 세션이 띄웠거나 세션 작업 폴더에서 시작했는데, 지금은 살아 있는 Claude 아래에 없음(띄운 작업이 끝남)
//    → 헛돎(CPU 계속) · 자리만 차지(CPU 거의 0에 RAM·그래픽 메모리를 잡음) · 여러 벌(같은 것이 같은 폴더에서 3벌↑)이 60분 넘게
//  · 다른 프로그램(room): AI도 윈도도 Claude도 아닌 것 — 「AI 작업 자리가 모자랄 때」만 후보로 보여 줌(회원이 고른 것만 닫음)
// 모두 순수 함수 — 시험 relay/wastetest.mjs

// ── 사용 중 · 남은 것 · 헛도는 것 ──
// 의심스러우면 「사용 중」(목록에만, 닫자고 안 함). 남은 것 = 60분 넘게 아무 일 없음(새 프로그램 · 읽기·쓰기 · CPU 튐 없음). 헛도는 것 = CPU 5%↑가 30분 넘게 고르게(새 프로그램·읽기·쓰기 없이) — 알려 주기만, 추천엔 안 넣음
// 오래 도는 도구(안드로이드 에뮬레이터·adb · Gradle · Playwright/Chromium 시험 · 시험 실행기 · Jupyter · 로컬 LLM 서버 · 봇)는 지금은 언제나 「사용 중」
export const TOOL_KINDS = [
  ["android", (p) => /^(emulator|emulator64-[\w-]+|qemu-system[\w-]*|adb)(\.exe)?$/i.test(String(p.name || "")) || /\\android\\sdk\\|\\emulator\\qemu/i.test(String(p.path || ""))],
  ["gradle", (p) => /GradleDaemon|GradleWrapperMain|gradlew|org\.gradle\.|kotlin-daemon|KotlinCompileDaemon/i.test(String(p.cmd || ""))],
  ["browser_test", (p) => /ms-playwright|playwright|puppeteer|chrome-headless|--headless|chromedriver|msedgedriver|geckodriver|--remote-debugging-pipe/i.test(String(p.cmd || "") + " " + String(p.path || ""))],
  ["test_runner", (p) => /\b(vitest|jest|pytest|mocha|cypress|karma|ava|tap|ui-gate|shard)\b/i.test(String(p.cmd || ""))],
  ["jupyter", (p) => /jupyter|ipykernel/i.test(String(p.cmd || "") + " " + String(p.name || ""))],
  ["llm", (p) => /ollama|llama[-_.]?server|llama\.cpp|vllm|lm.?studio|koboldcpp|text-generation|comfyui/i.test(String(p.cmd || "") + " " + String(p.name || "") + " " + String(p.path || ""))],
  ["bot", (p) => /\bbot\b|discord|telegram|slack-?bot/i.test(String(p.cmd || ""))],
  ["wsl", (p) => /^(vmmem|vmmemwsl|wsl|wslhost|wslservice|wslrelay|docker|dockerd|com\.docker\.backend|com\.docker\.build)(\.exe)?$/i.test(String(p.name || ""))], // 2단계 보호 5·11: WSL/Docker
  ["train", (p) => /\b(train|finetune|fine-tune|accelerate launch|torchrun|deepspeed)\b/i.test(String(p.cmd || ""))], // 학습
];
// ── 2단계 — 지금은 그림자 모드: 판단만 기록 ──
// 안전 신호용 종류 번호(정해 둔 목록만 서버로): 개발 서버 · 시험 도구 · 안드로이드 · 빌드 도구 · 로컬 AI · 봇 · 기타
export const KIND_CODES = ["dev", "test", "android", "build", "llm", "bot", "other"];
const DEV_RE = /\b(vite|next(\s+dev)?|nuxt|webpack(-dev-server)?|serve|http\.server|http-server|live-server|nodemon|uvicorn|gunicorn|flask|django|rails|php\s+-S|npm\s+run\s+(dev|start|serve)|pnpm\s+(dev|start)|yarn\s+(dev|start)|wrangler\s+dev|astro\s+dev)\b/i;
export function kindCodeOf(tool, cmds) {
  if (tool === "android") return "android";
  if (tool === "gradle") return "build";
  if (tool === "browser_test" || tool === "test_runner") return "test";
  if (tool === "llm" || tool === "jupyter" || tool === "train") return "llm";
  if (tool === "bot") return "bot";
  if ((cmds || []).some((c) => DEV_RE.test(String(c || "")))) return "dev";
  return "other";
}
export const L2 = { leftMin: 180, devLeftMin: 360, mcpLeftMin: 60, spinScans: 12, youngMin: 30 }; // 남은 것 3시간(개발 서버·실행기 없는 브라우저 6시간 · 남은 MCP 서버만 60분) · 헛도는 것 60분(5분 × 12번)
// 새 규칙(그림자): 보호 12가지 중 하나라도 맞으면 「사용 중」 — 모름 · 젊음 · 나무 어디서든 움직임 · 띄운 쪽이 일함 · 오래 도는 도구 · 스스로 일한다고 밝힘(hb ping) · 회원 표시 · 창 · 시스템·AI 앱 · 한 번 거절
// f: judge의 칸 + { cores, mins(이어진 분), devKind(dev|browser|mcp|null), keep(회원 「일부러 도는 것」), refused(이 실행에 「지금은 아님」), pinged }
export function judge2(f) {
  const why = [], h = (f.cpuHist || []).filter((x) => x != null);
  if (!f.hasPrev || f.ioKb == null || !h.length) why.push("unsure"); // 1 모름
  if ((f.mins || 0) < L2.youngMin) why.push("young"); // 2 젊음
  if (f.kidMins != null && f.kidMins <= LABEL.spawnMin) why.push("spawn"); // 3 나무의 움직임
  if (f.ioKb != null && f.ioKb >= LABEL.ioKb) why.push("io");
  if (h.length >= 2 && Math.max(...h.slice(-3)) - Math.min(...h.slice(-3)) >= LABEL.burstPct) why.push("burst");
  if (f.busyDir) why.push("session"); // 4 띄운 쪽이 일함
  if (f.tool) why.push("tool:" + f.tool); // 5 오래 도는 도구(·11 WSL)
  if (f.pinged) why.push("ping"); // 6 스스로 일한다고 밝힘
  if (f.keep) why.push("kept"); // 7 회원 표시
  if (f.refused) why.push("refused"); // 12 한 번 거절 — 바뀔 때까지
  if (why.length) return { label: "use", why };
  const core = 100 / Math.max(1, f.cores || 1), last = h.slice(-L2.spinScans);
  if (last.length >= L2.spinScans && Math.min(...last) >= core * 0.9 && Math.max(...last) - Math.min(...last) < Math.max(3, core * 0.3)) return { label: "spin", why: ["flat1core"] }; // 한 코어 몫이 60분 넘게 고르게 · 알리기만
  const need = f.devKind === "mcp" ? L2.mcpLeftMin : f.devKind === "dev" || f.devKind === "browser" ? L2.devLeftMin : L2.leftMin;
  if ((f.quietMins || 0) >= need && Math.max(...h.slice(-3)) < 1) return { label: "left", why: ["quiet"], need };
  return { label: "use", why: ["recent"], need };
}
export const markSig = (exe, folder) => String(exe || "").split(/[\\/]/).pop().toLowerCase() + "|" + String(folder || "").split(/[\\/]/).pop().toLowerCase(); // 회원 표시의 열쇠 — 프로그램 파일 이름 + 작업 폴더 이름(PC 안에서만)
export function toolKind(p) { for (const [k, fn] of TOOL_KINDS) if (fn(p)) return k; return null; }
// 한 묶음의 판단: { label: use|left|spin, why: [이유 코드], quietMins, flat }
// f: { tool, busyDir(그 폴더 세션이 일함), kidMins(가장 최근에 새로 뜬 하위 프로그램 — 분 전), ioKb(지난 셈 뒤 읽기·쓰기 KB, null=모름), cpuHist(최근 CPU% 5분 간격), quietMins(아무 일 없이 지난 분), hasPrev(앞 셈이 있음) }
export const LABEL = { spawnMin: 10, ioKb: 1024, leftMin: 60, spinPct: 5, spinN: 6, burstPct: 10 };
export function judge(f) {
  const why = [], h = (f.cpuHist || []).filter((x) => x != null);
  if (f.tool) why.push("tool:" + f.tool);
  if (f.busyDir) why.push("session");
  if (f.kidMins != null && f.kidMins <= LABEL.spawnMin) why.push("spawn");
  if (f.ioKb != null && f.ioKb >= LABEL.ioKb) why.push("io");
  const last = h.slice(-LABEL.spinN), mx = last.length ? Math.max(...last) : 0, mn = last.length ? Math.min(...last) : 0;
  const burst = h.length >= 2 && Math.max(...h.slice(-3)) - Math.min(...h.slice(-3)) >= LABEL.burstPct;
  if (burst) why.push("burst");
  if (!f.hasPrev || f.ioKb == null) why.push("unsure"); // 처음 본 것 · 읽기·쓰기를 못 읽음 → 모르면 사용 중
  if (why.length) return { label: "use", why, quietMins: f.quietMins || 0 };
  const flat = last.length >= LABEL.spinN && mn >= LABEL.spinPct && mx - mn < Math.max(3, mn * 0.5);
  if (flat) return { label: "spin", why: ["flat"], quietMins: f.quietMins || 0, flat: true };
  if ((f.quietMins || 0) >= LABEL.leftMin && mx < 1) return { label: "left", why: ["quiet"], quietMins: f.quietMins };
  return { label: "use", why: [h.length && mx >= 1 ? "cpu" : "recent"], quietMins: f.quietMins || 0 }; // 조용한 지 60분이 안 됨 · CPU를 조금 씀 → 사용 중
}

export const WASTE = { busyPct: 5, idlePct: 1, holdRamMb: 1024, holdGpuMb: 512, dupN: 3, holdMin: 60, gapMin: 15, roomRamPct: 95, roomEpisodes: 3, roomCpuPct: 30, roomCpuMin: 30, ssdMargin: 5, ssdMin: 30 };

const SYS = /^(system|registry|memory compression|secure system|smss|csrss|wininit|winlogon|services|lsass|lsaiso|svchost|fontdrvhost|dwm|explorer|sihost|taskhostw|ctfmon|runtimebroker|searchhost|searchindexer|searchprotocolhost|searchfilterhost|startmenuexperiencehost|shellexperiencehost|textinputhost|msmpeng|nissrv|mpdefendercoreservice|securityhealthservice|securityhealthsystray|smartscreen|audiodg|conhost|dllhost|wmiprvse|spoolsv|widgets|widgetservice|phoneexperiencehost|applicationframehost|useroobebroker|lockapp|onedrive|filecoauth|wudfhost|dashost|igfxem|amdrsserv|atieclxx|atiesrxx|radeonsoftware|amdow|amdfendrsr)(\.exe)?$/i;
export const keyOf = (p) => p.id + "|" + (p.start || "");
export function isClaude(p) {
  const n = String(p.name || ""), pa = String(p.path || "");
  return /^claude(\.exe)?$/i.test(n) || /\\(windowsapps\\claude_|anthropicclaude\\|claude-code\\)/i.test(pa);
}
// ChatGPT 데스크톱 앱(스토어 OpenAI.Codex의 ChatGPT.exe)·Codex CLI(codex.exe) — 2026-11-28 감사 E11: 「다른 프로그램」 닫기 후보에 들 수 있던 것
// 대화가 명령을 돌릴 때 쓰는 실행 환경(OpenAI.CodexPrimaryRuntime의 pwsh·node 등)은 앱이 아님 — 대화가 띄운 개발 서버가 여기서 돎
export function isCodexApp(p) {
  const n = String(p.name || ""), pa = String(p.path || "");
  return /^(chatgpt|codex)(\.exe)?$/i.test(n) || (/\\windowsapps\\openai\./i.test(pa) && !/\\windowsapps\\openai\.codexprimaryruntime/i.test(pa));
}
// ChatGPT 대화가 띄운 일: ChatGPT 앱 바로 아래가 셸이고, 그 셸이 앱 자신의 도구를 띄우는 게 아님
const SHELL = /^(pwsh|powershell|cmd|bash|sh|zsh)(\.exe)?$/i;
export function codexWork(p, ix) {
  if (isCodexApp(p)) return false;
  let c = p, q = ix.parent(p), d = 0;
  while (q && d++ < 40) { if (isCodexApp(q)) return SHELL.test(String(c.name || "")) && !/openai\.codex_|launch_codex_app_tools/i.test(String(c.cmd || "")); c = q; q = ix.parent(q); }
  return false;
}
export function hasLiveCodex(p, ix) {
  let q = ix.parent(p), d = 0;
  while (q && d++ < 40) { if (isCodexApp(q)) return true; q = ix.parent(q); }
  return false;
}
export function isWindows(p) {
  const pa = String(p.path || "");
  if (!pa) return true; // 경로를 못 읽는 프로그램은 시스템 것(관리자 권한 없이는 끌 수도 없음)
  return /^[a-z]:\\windows\\/i.test(pa) || SYS.test(String(p.name || ""));
}
export function isSelf(p) { return /\\\.homebase\\/i.test(String(p.cmd || "") + " " + String(p.path || "")); } // NeverDownPC 자신(에이전트·수집기)
const lower = (s) => String(s || "").toLowerCase();

// 부모 찾기(번호를 다시 쓴 프로세스 막기: 부모가 자식보다 늦게 시작했으면 부모 아님)
export function indexProcs(procs) {
  const by = new Map();
  for (const p of procs || []) if (p && p.id) by.set(p.id, p);
  const parent = (p) => { const q = by.get(p.pp); if (!q || q === p) return null; if (q.start && p.start && Date.parse(q.start) > Date.parse(p.start) + 2000) return null; return q; };
  return { by, parent };
}
export function hasLiveClaude(p, ix) {
  let q = ix.parent(p), d = 0;
  while (q && d++ < 40) { if (isClaude(q)) return true; q = ix.parent(q); }
  return false;
}
export function folderOf(p, dirs) {
  const s = lower(p.cmd) + " " + lower(p.path);
  for (const d of dirs || []) if (d && d.length >= 8 && s.includes(d)) return d;
  return null;
}

// 한 번 읽은 목록 → AI가 남긴 묶음(뿌리별)과 다른 프로그램 후보. st: 앞 목록의 CPU 시간·본 적 있는 AI 프로그램을 기억(호출 사이에 유지)
// codex: ChatGPT 대화가 남긴 것도 찾기(대화가 띄운 일을 기억 · cxDirs = ChatGPT 대화의 작업 폴더) · codexBusy: 지금 일하는 ChatGPT 대화가 있음(그동안은 대화가 띄운 일을 모두 「지금 쓰는 중」으로)
export function analyze(snap, st, { dirs = [], now = Date.now(), tune = {}, busyDirs: bd = [], marks = null, codex = false, cxDirs = [], codexBusy = false } = {}) {
  const procs = (snap && snap.procs) || [], cores = Math.max(1, Number(snap && snap.cores) || 1), gpu = (snap && snap.gpu) || {};
  st.aiSeen = st.aiSeen || new Map(); st.cxSeen = st.cxSeen || new Map(); st.prevCpu = st.prevCpu || new Map(); st.groups = st.groups || {}; st.prevIo = st.prevIo || new Map(); st.hist = st.hist || {}; st.quiet = st.quiet || {};
  const busyDirs = new Set(bd || []); // 지금 일하는 Claude 세션의 작업 폴더(소문자 전체 경로)
  const ix = indexProcs(procs), dt = st.prevAt ? (now - st.prevAt) / 1000 : 0;
  const cpuPct = new Map();
  for (const p of procs) {
    const k = keyOf(p), pv = st.prevCpu.get(k);
    cpuPct.set(k, dt > 0 && pv != null && p.cpuS >= pv ? Math.min(100, ((p.cpuS - pv) / (dt * cores)) * 100) : null);
  }
  if (st.prevAt && now - st.prevAt > 15 * 60e3) { const gap = now - st.prevAt - 5 * 60e3; for (const k of Object.keys(st.quiet)) st.quiet[k] += gap; for (const k of Object.keys(st.groups)) if (st.groups[k].since) { st.groups[k].since += gap; st.groups[k].at = now; } } // 잰 시간은 PC가 깨어 있던 때만(잠자기 뒤 「오래 조용함」으로 안 셈)
  const ioD = new Map(); for (const p of procs) { const k = keyOf(p), pv = st.prevIo.get(k); ioD.set(k, p.io != null && pv != null && Number(p.io) >= pv ? Number(p.io) - pv : null); }
  // AI 것 기억: 지금 살아 있는 Claude 아래에 있는 프로그램
  const live = new Set();
  for (const p of procs) if (!isClaude(p) && !isSelf(p) && hasLiveClaude(p, ix)) { live.add(keyOf(p)); st.aiSeen.set(keyOf(p), now); }
  // ChatGPT 앱과 그 아래 — 앱 자신·도구는 늘 후보 아님 · 대화가 셸로 띄운 일은 앱이 계속 붙잡고 있어(대화가 끝나도 셸이 남음) 지금 일하는 대화가 있을 때만 「쓰는 중」
  for (const p of procs) if (isCodexApp(p) || hasLiveCodex(p, ix)) {
    if (codex && !isSelf(p) && codexWork(p, ix)) { st.cxSeen.set(keyOf(p), now); if (codexBusy) live.add(keyOf(p)); }
    else live.add(keyOf(p));
  }
  for (const M of [st.aiSeen, st.cxSeen]) { for (const [k, t] of M) if (now - t > 3 * 86400e3) M.delete(k); while (M.size > 5000) M.delete(M.keys().next().value); }
  const cxD = codex ? cxDirs || [] : [], allDirs = (dirs || []).concat(cxD);
  const can = (p) => !isClaude(p) && !isCodexApp(p) && !isWindows(p) && !isSelf(p) && !p.win && !live.has(keyOf(p));
  const direct = (p) => can(p) && (st.aiSeen.has(keyOf(p)) || !!folderOf(p, dirs) || (codex && (st.cxSeen.has(keyOf(p)) || !!folderOf(p, cxD))));
  const isCx = (p) => codex && !st.aiSeen.has(keyOf(p)) && (st.cxSeen.has(keyOf(p)) || (!!folderOf(p, cxD) && !folderOf(p, dirs))); // 어느 AI가 남겼나(꼬리표)
  // 남은 프로그램이 띄운 하위 프로그램도 같이(예: 남은 시험 서버 node가 띄운 php — 그 php 명령줄엔 작업 폴더가 없을 수 있음)
  const leftSet = new Set(), kids = new Map();
  for (const p of procs) { const q = ix.parent(p); if (q) { const a = kids.get(q.id) || []; a.push(p); kids.set(q.id, a); } }
  const stack = procs.filter(direct);
  while (stack.length) { const p = stack.pop(), k = keyOf(p); if (leftSet.has(k)) continue; leftSet.add(k); for (const c of kids.get(p.id) || []) if (can(c)) stack.push(c); }
  const leftover = (p) => leftSet.has(keyOf(p));
  // 뿌리로 묶기
  const groups = new Map();
  for (const p of procs) {
    if (!leftover(p)) continue;
    let r = p, q = ix.parent(p), d = 0;
    while (q && d++ < 40 && leftover(q)) { r = q; q = ix.parent(q); }
    const gk = keyOf(r);
    const g = groups.get(gk) || { key: gk, root: r.id, pp: r.pp, start: r.start || null, names: new Set(), pids: [], keys: [], n: 0, cpu: 0, cpuKnown: true, ramMb: 0, gpuMb: 0, folder: folderOf(r, allDirs) || folderOf(p, allDirs), exe: lower(r.path || r.name), ioKb: 0, ioKnown: true, kidAt: 0, tool: null, cx: 0 };
    if (isCx(p)) g.cx++;
    const io = ioD.get(keyOf(p)); if (io == null) g.ioKnown = false; else g.ioKb += io;
    if (p !== r && p.start) g.kidAt = Math.max(g.kidAt, Date.parse(p.start) || 0);
    if (!g.tool) g.tool = toolKind(p);
    g.cmds = g.cmds || []; if (g.cmds.length < 8) g.cmds.push(String(p.cmd || "").slice(0, 200));
    g.names.add(String(p.name || "?")); g.pids.push(p.id); g.keys.push(keyOf(p)); g.n++; // keys: 닫기 직전 같은 프로그램인지(번호 재사용 — 보안 점검)
    const c = cpuPct.get(keyOf(p)); if (c == null) g.cpuKnown = false; else g.cpu += c;
    g.ramMb += Number(p.wsMb) || 0; g.gpuMb += Number(gpu[String(p.id)]) || 0;
    groups.set(gk, g);
  }
  const tAi = Number(tune.ai) || 1;
  // 여러 벌: 같은 프로그램이 같은 폴더에서 3벌↑ — 같은 부모가 3분 안에 띄운 것(한 번 돌린 시험의 여러 조각)은 한 벌로 셈
  const dupRuns = new Map();
  for (const g of groups.values()) { const dk = g.exe + "|" + (g.folder || ""), run = (g.pp || 0) + "@" + Math.floor((Date.parse(g.start || "") || 0) / 180e3); const S = dupRuns.get(dk) || new Set(); S.add(run); dupRuns.set(dk, S); }
  const dupCount = new Map([...dupRuns].map(([k, S]) => [k, S.size]));
  const out = [];
  for (const g of groups.values()) {
    const why = [];
    if (g.cpuKnown && g.cpu >= WASTE.busyPct * tAi) why.push("busy");
    if (g.cpuKnown && g.cpu < WASTE.idlePct && (g.ramMb >= WASTE.holdRamMb * tAi || g.gpuMb >= WASTE.holdGpuMb * tAi)) why.push("hold");
    if ((dupCount.get(g.exe + "|" + (g.folder || "")) || 0) >= Math.ceil(WASTE.dupN * tAi)) why.push("dup"); // 헛알림 2번이면 기준이 올라감(3→5→7벌…)
    const prev = st.groups[g.key];
    const ok = why.length > 0;
    const since = ok ? (prev && prev.since && now - (prev.at || 0) <= WASTE.gapMin * 60e3 ? prev.since : now) : null;
    if (ok) st.groups[g.key] = { since, at: now }; else delete st.groups[g.key];
    // 사용 중 · 남은 것 · 헛도는 것
    const hist = (st.hist[g.key] = (st.hist[g.key] || []).concat(g.cpuKnown ? Math.round(g.cpu * 10) / 10 : null).slice(-12));
    const kidMins = g.kidAt ? Math.max(0, Math.floor((now - g.kidAt) / 60e3)) : null, ioKb = g.ioKnown ? Math.round(g.ioKb) : null;
    const active = (kidMins != null && kidMins <= LABEL.spawnMin) || (ioKb != null && ioKb >= LABEL.ioKb) || (hist.length >= 2 && Math.max(...hist.slice(-3).filter((x) => x != null)) - Math.min(...hist.slice(-3).filter((x) => x != null)) >= LABEL.burstPct);
    if (active || !st.quiet[g.key]) st.quiet[g.key] = now; // 처음 본 것도 지금부터 셈(60분 넘게 지켜본 뒤에야 「남은 것」)
    const J = judge({ tool: g.tool, busyDir: !!(g.folder && busyDirs.has(g.folder)), kidMins, ioKb, cpuHist: hist, quietMins: Math.floor((now - st.quiet[g.key]) / 60e3), hasPrev: dt > 0 });
    const sig = markSig(g.exe, g.folder), mk = marks || {}, refused = !!(mk.refused && mk.refused.some((x) => x.sig === sig && x.start === g.start)), keep = !!(mk.keep && mk.keep.includes(sig));
    const devKind = /\bmcp\b|mcp-server|modelcontextprotocol/i.test(g.cmds.join(" ")) ? "mcp" : /chrome|msedge|chromium|firefox/i.test(g.exe) ? "browser" : DEV_RE.test(g.cmds.join(" ")) ? "dev" : null;
    const J2 = judge2({ tool: g.tool, busyDir: !!(g.folder && busyDirs.has(g.folder)), kidMins, ioKb, cpuHist: hist, quietMins: Math.floor((now - st.quiet[g.key]) / 60e3), hasPrev: dt > 0, cores, mins: g.start ? Math.floor((now - Date.parse(g.start)) / 60e3) : 0, devKind, keep, refused });
    if (keep || refused) { J.label = "use"; J.why = [keep ? "kept" : "refused"]; } // 회원 표시는 지금 규칙에도 바로(안전 쪽)
    out.push({ ai: g.cx * 2 > g.n ? "cx" : "cl", label2: J2.label, why2: J2.why, kind: kindCodeOf(g.tool, g.cmds), sig, label: J.label, lwhy: J.why, quietMins: J.quietMins, kidMins, ioKb, tool: g.tool, cpuHist: hist.slice(-6), key: g.key, root: g.root, start: g.start, names: [...g.names].slice(0, 6), pids: g.pids.slice(0, 200), keys: g.keys.slice(0, 200), rootKey: g.key, n: g.n, cpu: Math.round(g.cpu * 10) / 10, ramMb: Math.round(g.ramMb), gpuMb: Math.round(g.gpuMb), folder: g.folder, why, mins: since ? Math.floor((now - since) / 60e3) : 0 });
  }
  for (const k of Object.keys(st.groups)) if (!groups.has(k)) delete st.groups[k];
  for (const k of Object.keys(st.hist)) if (!groups.has(k)) { delete st.hist[k]; delete st.quiet[k]; }
  // 다른 프로그램 후보(이름별): AI·윈도·Claude·NeverDownPC가 아닌 것
  const room = new Map();
  for (const p of procs) {
    if (isClaude(p) || isCodexApp(p) || isWindows(p) || isSelf(p) || live.has(keyOf(p)) || leftover(p)) continue;
    const nk = lower(p.name);
    const r = room.get(nk) || { name: String(p.name || "?"), pids: [], keys: [], n: 0, cpu: 0, ramMb: 0, gpuMb: 0, win: false };
    r.pids.push(p.id); r.keys.push(keyOf(p)); r.n++; r.cpu += cpuPct.get(keyOf(p)) || 0; r.ramMb += Number(p.wsMb) || 0; r.gpuMb += Number(gpu[String(p.id)]) || 0; if (p.win) r.win = true;
    room.set(nk, r);
  }
  const otherCpu = Math.round([...room.values()].reduce((a, r) => a + r.cpu, 0) * 10) / 10; // 목록을 줄이기 전 전체 합
  const roomList = [...room.values()].map((r) => ({ ...r, cpu: Math.round(r.cpu * 10) / 10, idle: r.cpu < WASTE.idlePct })).filter((r) => r.ramMb >= 200 || r.cpu >= 5).sort((a, b) => b.ramMb - a.ramMb).slice(0, 12);
  // 다음 호출 준비
  st.prevCpu = new Map(procs.map((p) => [keyOf(p), p.cpuS])); st.prevIo = new Map(procs.filter((p) => p.io != null).map((p) => [keyOf(p), Number(p.io)]));
  st.prevAt = now;
  const found = out.filter((g) => g.why.length && g.mins >= WASTE.holdMin && g.label !== "use").sort((a, b) => b.ramMb + b.cpu * 100 - (a.ramMb + a.cpu * 100));
  return { groups: out, found, room: roomList, otherCpu };
}

// ── 메모리 정리 ──
// Claude 앱이 세션마다 띄우는 Claude Code 프로세스(claude-code\…\claude.exe) — 명령줄의 「--resume <대화 기록 번호>」(procs.ps1이 sid로 뽑음)로 세션과 짝지음
// --resume이 없는 새 세션은 시작 시각이 세션을 만든 시각과 90초 안이면 짝 · 메모리 = 그 프로세스 + 그 아래 프로그램(MCP 서버 등) — 보관하면 함께 꺼짐
const UUID = /--resume[=\s]+"?([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i;
export const isCodeProc = (p) => /^claude(\.exe)?$/i.test(String(p.name || "")) && /\\claude-code\\/i.test(String(p.path || ""));
export const sidOf = (p) => (p && typeof p.sid === "string" && p.sid) || ((UUID.exec(String(p.cmd || "")) || [])[1] || null);
export function codeProcIndex(snap) {
  const procs = (snap && snap.procs) || [], ix = indexProcs(procs), by = new Map(), fresh = [];
  const kids = new Map(); for (const p of procs) { const q = ix.parent(p); if (q) { const a = kids.get(q.id) || []; a.push(p); kids.set(q.id, a); } }
  // late = 세션이 시작하고 2분 뒤에 띄운 하위 프로그램(MCP 서버처럼 처음에 뜬 것 말고 — 시험·빌드·에뮬레이터 등 일하는 것) · tool = 오래 도는 도구가 그 아래에 있음
  const memOf = (root) => { let mb = 0, n = 0, late = 0, tool = null; const t0 = Date.parse(root.start || "") || 0, st = [root], seen = new Set(); while (st.length) { const p = st.pop(); if (seen.has(p.id)) continue; seen.add(p.id); mb += Number(p.wsMb) || 0; n++; if (p !== root) { if (t0 && (Date.parse(p.start || "") || 0) > t0 + 120e3) late++; tool = tool || toolKind(p); } for (const c of kids.get(p.id) || []) st.push(c); } return { mb, n, late, tool }; };
  for (const p of procs) {
    if (!isCodeProc(p)) continue;
    const par = ix.parent(p); if (par && isCodeProc(par)) continue; // 맨 위 Claude Code만(그 아래 것은 memOf가 셈)
    const m = memOf(p), it = { pid: p.id, key: keyOf(p), start: p.start || null, ramMb: Math.round(m.mb), n: m.n, late: m.late, tool: m.tool };
    const sid = sidOf(p);
    if (sid) by.set(sid.toLowerCase(), it); else fresh.push(it);
  }
  return { by, fresh };
}
// 세션(대화 기록 번호들·만든 시각) → 그 프로세스(없으면 null)
export function procForSession(cx, s) {
  for (const c of s.cli || []) { const it = cx.by.get(String(c).toLowerCase()); if (it) return it; }
  if (s.createdAt) { const hit = cx.fresh.find((it) => it.start && Math.abs(Date.parse(it.start) - s.createdAt) <= 90e3); if (hit) return hit; }
  return null;
}
export const TIDY = { thrMb: 1024, gapH: 3, recH: 3 }; // 쌓임 기준 · 다시 권하는 간격 · 추천(끝난 지 3시간 넘음)
export const TIDY_THR = [512, 1024, 2048], TIDY_GAP = [1, 3, 24];
export function tidyPrefs(cfg) { const t = (cfg && cfg.tidy) || {}; return { on: t.on !== false, thrMb: TIDY_THR.includes(t.thrMb) ? t.thrMb : TIDY.thrMb, gapH: TIDY_GAP.includes(t.gapH) ? t.gapH : TIDY.gapH }; }
// 폰 서명 pref_tidy_on|off · pref_tidythr_512|1024|2048 · pref_tidygap_1|3|24 → config.tidy
export const TIDY_PREF_RE = /^pref_(tidy_(on|off)|tidythr_(512|1024|2048)|tidygap_(1|3|24))$/;
export function applyTidyPref(cfg, action) {
  const m = TIDY_PREF_RE.exec(String(action)); if (!m) return null;
  const t = { ...((cfg && cfg.tidy) || {}) };
  if (m[2]) { t.on = m[2] === "on"; return { tidy: t, msg: "수시 정리 알림 — " + (t.on ? "켬" : "끔") }; }
  if (m[3]) { t.thrMb = Number(m[3]); return { tidy: t, msg: "수시 정리 — " + (t.thrMb / 1024).toFixed(1).replace(/\.0$/, "") + "GB 넘게 쌓이면" }; }
  t.gapH = Number(m[4]); return { tidy: t, msg: "수시 정리 — 정리한 뒤 " + (t.gapH === 24 ? "하루 한 번" : t.gapH + "시간 뒤") + "부터 다시" };
}
// 정리할 게 쌓였다고 알릴 차례인가: 켬 · 기준 넘음 · 마지막 정리(받아들임) 뒤 간격 · 마지막 알림 뒤 간격(같은 쌓임으로 계속 알리지 않게)
export function tidyDue(mem, amountMb, now, prefs) {
  if (!prefs.on || !(amountMb >= prefs.thrMb)) return false;
  const gap = prefs.gapH * 3600e3;
  if (mem && mem.doneAt && now - mem.doneAt < gap) return false;
  if (mem && mem.foundAt && now - mem.foundAt < gap && !(mem.doneAt && mem.doneAt > mem.foundAt)) return false; // 알린 뒤 아직 안 했으면 간격만큼 조용히
  return true;
}
// 브라우저가 쓰는 메모리(안내만 — 탭·주소는 안 읽음)
const BROWSERS = { chrome: /^chrome(\.exe)?$/i, edge: /^msedge(\.exe)?$/i, firefox: /^firefox(\.exe)?$/i, whale: /^whale(\.exe)?$/i, brave: /^brave(\.exe)?$/i };
export function browserMem(snap) {
  const out = {};
  for (const p of (snap && snap.procs) || []) for (const [k, re] of Object.entries(BROWSERS)) if (re.test(String(p.name || ""))) out[k] = (out[k] || 0) + (Number(p.wsMb) || 0);
  return Object.entries(out).filter(([, mb]) => mb >= 300).map(([k, mb]) => ({ k, ramMb: Math.round(mb) })).sort((a, b) => b.ramMb - a.ramMb);
}

// 이 PC의 「CPU 1%당 W」 — 1분 묶음(cpuAvg, powerWAvg)으로 최소제곱 · 0.2~3 사이 · 기록이 모자라면 1
export function cpuWattSlope(rows) {
  const xs = [], ys = [];
  for (const r of rows || []) if (r && r.cpuAvg != null && r.powerWAvg != null) { xs.push(+r.cpuAvg); ys.push(+r.powerWAvg); }
  if (xs.length < 60) return 1;
  const n = xs.length, mx = xs.reduce((a, b) => a + b, 0) / n, my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0, sxx = 0; for (let i = 0; i < n; i++) { sxy += (xs[i] - mx) * (ys[i] - my); sxx += (xs[i] - mx) ** 2; }
  if (sxx < 1e-6) return 1;
  return Math.min(3, Math.max(0.2, Math.round((sxy / sxx) * 100) / 100));
}

// RAM 꽉 참 횟수(하루) — 95%↑에 들어갈 때 1번 · 90% 아래로 내려가야 다음을 셈
export function ramEpisodeStep(rs, usedPct, day) {
  if (rs.day !== day) { rs.day = day; rs.eps = 0; rs.inEp = false; }
  if (usedPct >= WASTE.roomRamPct && !rs.inEp) { rs.inEp = true; rs.eps++; }
  else if (usedPct < 90) rs.inEp = false;
  return rs.eps;
}
// SSD 경고 가까이 연속 분 — 경고−여유(5℃) 이상이 이어진 분
export function ssdStreakStep(ss, tempC, warnC, now, margin = WASTE.ssdMargin) {
  if (tempC == null || !warnC) { ss.since = null; return 0; }
  if (tempC >= warnC - margin) { if (!ss.since) ss.since = now; ss.max = Math.max(ss.max || 0, tempC); }
  else { ss.since = null; ss.max = 0; }
  return ss.since ? Math.floor((now - ss.since) / 60e3) : 0;
}
// 헛알림 2번이면 그 종류 기준을 1.5배(ai·room) · SSD는 여유를 줄임(5→3→2℃)
export function tuneAfterNone(cfg, kind) {
  cfg.wasteNone = cfg.wasteNone || {}; cfg.wasteTune = cfg.wasteTune || {};
  cfg.wasteNone[kind] = (cfg.wasteNone[kind] || 0) + 1;
  if (cfg.wasteNone[kind] < 2) return false;
  cfg.wasteNone[kind] = 0;
  if (kind === "ssd") cfg.wasteTune.ssd = Math.max(2, (cfg.wasteTune.ssd || WASTE.ssdMargin) - 2);
  else cfg.wasteTune[kind] = Math.min(4, Math.round(((cfg.wasteTune[kind] || 1) * 1.5) * 100) / 100);
  return true;
}
