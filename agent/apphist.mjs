// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 프로그램별 사용 기록 — 이 PC 안 파일(apphist.jsonl)에만, 30일
// 5분마다 읽는 프로그램 목록(procs.ps1)에서 한 줄: 시각 · 전체 CPU%·RAM · 묶음별 합계(CPU%·RAM·그래픽 메모리·개수) · 많이 쓴 프로그램(실행 파일 이름만)
// 경로·명령줄·창 제목은 넣지 않고, 서버로도 보내지 않음. 도우미가 `hb apps`로 읽어 hb trend·세션 기록·사건과 함께 「그때 무엇이 겹쳤나」를 봄
// 모두 순수 함수(파일 읽고 쓰기는 fs를 받아서) — 시험 relay/apphisttest.mjs
import { isClaude, isCodexApp, isCodeProc, isWindows, isSelf, toolKind, keyOf } from "./waste.mjs";

export const APPHIST = { file: "apphist.jsonl", days: 30, maxBytes: 12 * 1024 * 1024, top: 10, gapMin: 12, highRamPct: 80, highCpuPct: 60, busyPct: 1 };
// 묶음 — 이 차례로 보여 줌
export const GROUPS = ["code", "claude", "codex", "browser", "llm", "dev", "win", "other"];
const BROWSER = /^(chrome|msedge|firefox|whale|brave|opera|vivaldi|arc)(\.exe)?$/i;
const DEV = /^(node|python\d*|pythonw|py|java|javaw|adb|emulator|emulator64-[\w-]+|qemu-system[\w-]*|dotnet|go|cargo|rustc|rust-analyzer|deno|bun|php|ruby|git|git-remote-https|ssh|gradle|mvn|esbuild|tsserver|code|cursor|windsurf|idea64|studio64|devenv|rider64|pycharm64|webstorm64|wsl|wslhost|vmmem|vmmemwsl|docker|dockerd|com\.docker\.backend)(\.exe)?$/i;
const OPENAI = /\\windowsapps\\openai\./i;

export function groupOf(p) {
  if (isSelf(p)) return "other";
  if (isCodeProc(p)) return "code";
  if (isClaude(p)) return "claude";
  if (isCodexApp(p)) return "codex";
  const tk = toolKind(p);
  if (tk === "llm") return "llm";
  if (tk === "browser_test") return "dev"; // 시험용 브라우저(Playwright 등)는 개발 도구
  if (BROWSER.test(String(p.name || ""))) return "browser";
  if (tk || DEV.test(String(p.name || ""))) return "dev";
  if (OPENAI.test(String(p.path || ""))) return "codex"; // ChatGPT 앱의 실행 환경(셸 등)
  if (isWindows(p)) return "win";
  return "other";
}

const r1 = (x) => Math.round(x * 10) / 10;
// 한 줄 만들기. st = { prevAt, prevCpu: Map } (호출 사이에 유지) · sys = { cpu, memUsedMb, memTotalMb } (1분 기록에서 — 없으면 프로그램 합)
export function makeLine(snap, st, { now = Date.now(), sys = {}, top = APPHIST.top } = {}) {
  const procs = (snap && snap.procs) || [], cores = Math.max(1, Number(snap && snap.cores) || 1), gpu = (snap && snap.gpu) || {};
  st.prevCpu = st.prevCpu || new Map();
  const dt = st.prevAt ? (now - st.prevAt) / 1000 : 0, cpuOk = dt > 0 && dt <= 15 * 60; // 잠자기 뒤 첫 줄은 CPU 모름
  const nextCpu = new Map(), g = {}, by = new Map();
  let cpuSum = 0, cpuSeen = false;
  for (const p of procs) {
    if (!p || !p.id) continue;
    const k = keyOf(p), cs = Number(p.cpuS) || 0; nextCpu.set(k, cs);
    let cpu = null;
    if (cpuOk) {
      const pv = st.prevCpu.get(k);
      if (pv != null && cs >= pv) cpu = ((cs - pv) / (dt * cores)) * 100;
      else if (pv == null && p.start && Date.parse(p.start) >= st.prevAt) cpu = (cs / (dt * cores)) * 100; // 그 사이 새로 켜진 것
      else if (pv == null) cpu = null;
      if (cpu != null) { cpu = Math.min(100, Math.max(0, cpu)); cpuSum += cpu; cpuSeen = true; }
    }
    const grp = groupOf(p), ram = Number(p.wsMb) || 0, gm = Number(gpu[String(p.id)]) || 0;
    const a = g[grp] || (g[grp] = [0, 0, 0, 0]);
    a[0] += cpu || 0; a[1] += ram; a[2] += gm; a[3]++;
    const nm = String(p.name || "?").slice(0, 40), nk = grp + "|" + nm.toLowerCase(); // 같은 이름이라도 묶음이 다르면 따로(Claude 앱과 Claude Code가 둘 다 claude.exe)
    const b = by.get(nk) || { name: nm, grp, cpu: 0, ram: 0, gpu: 0, n: 0 };
    b.cpu += cpu || 0; b.ram += ram; b.gpu += gm; b.n++; by.set(nk, b);
  }
  st.prevCpu = nextCpu; st.prevAt = now;
  for (const k of Object.keys(g)) { const a = g[k]; g[k] = [cpuOk ? r1(a[0]) : null, Math.round(a[1]), Math.round(a[2]), a[3]]; }
  // 많이 쓴 프로그램: RAM 상위 + CPU 상위(0.5%↑) — 같은 이름은 합쳐서
  const all = [...by.values()];
  const pick = new Map();
  const pk = (b) => b.grp + "|" + b.name.toLowerCase();
  for (const b of all.slice().sort((x, y) => y.ram - x.ram).slice(0, Math.ceil(top * 0.6))) pick.set(pk(b), b);
  if (cpuOk) for (const b of all.filter((x) => x.cpu >= 0.5).sort((x, y) => y.cpu - x.cpu)) { if (pick.size >= top) break; pick.set(pk(b), b); }
  for (const b of all.slice().sort((x, y) => y.ram - x.ram)) { if (pick.size >= top) break; pick.set(pk(b), b); }
  const tops = [...pick.values()].map((b) => [b.name, b.grp, cpuOk ? r1(b.cpu) : null, Math.round(b.ram), Math.round(b.gpu), b.n]);
  const cpu = sys.cpu != null ? r1(Number(sys.cpu)) : cpuOk && cpuSeen ? r1(Math.min(100, cpuSum)) : null;
  return { t: new Date(now).toISOString(), cpu, ram: sys.memUsedMb != null ? Math.round(sys.memUsedMb) : null, tot: sys.memTotalMb != null ? Math.round(sys.memTotalMb) : null, g, top: tops };
}

// 덧붙이기 + 하루 한 번(또는 크기 상한을 넘으면) 오래된 줄 지우기
export function appendLine(fs, file, line, st, { now = Date.now(), days = APPHIST.days, maxBytes = APPHIST.maxBytes } = {}) {
  fs.appendFileSync(file, JSON.stringify(line) + "\n");
  const day = new Date(now).toISOString().slice(0, 10);
  let size = 0; try { size = fs.statSync(file).size; } catch {}
  if (st.prunedDay !== day || size > maxBytes) { st.prunedDay = day; return prune(fs, file, { now, days, maxBytes }); }
  return null;
}
export function prune(fs, file, { now = Date.now(), days = APPHIST.days, maxBytes = APPHIST.maxBytes } = {}) {
  let text = ""; try { text = fs.readFileSync(file, "utf8"); } catch { return null; }
  const cut = now - days * 86400e3;
  let lines = text.split("\n").filter((l) => { if (!l.trim()) return false; try { const t = Date.parse(JSON.parse(l).t); return Number.isFinite(t) && t >= cut; } catch { return false; } });
  const before = text.split("\n").filter((l) => l.trim()).length;
  // 크기 상한: 새 줄부터 상한의 80%까지만
  let bytes = 0, keep = lines.length;
  for (let i = lines.length - 1; i >= 0; i--) { bytes += Buffer.byteLength(lines[i]) + 1; if (bytes > maxBytes * 0.8) { keep = lines.length - 1 - i; break; } }
  lines = lines.slice(lines.length - keep);
  if (lines.length === before) return { kept: lines.length, dropped: 0 };
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, lines.length ? lines.join("\n") + "\n" : "");
  fs.renameSync(tmp, file);
  return { kept: lines.length, dropped: before - lines.length };
}

// 기간 안 줄 읽기
export function readLines(fs, file, { hours = 24, end = Date.now() } = {}) {
  let text = ""; try { text = fs.readFileSync(file, "utf8"); } catch { return []; }
  const from = end - hours * 3600e3, out = [];
  for (const l of text.split("\n")) {
    if (!l.trim()) continue;
    let o; try { o = JSON.parse(l); } catch { continue; }
    const t = Date.parse(o && o.t);
    if (Number.isFinite(t) && t > from && t <= end) { o._t = t; out.push(o); }
  }
  return out.sort((a, b) => a._t - b._t);
}

// 요약 — 묶음별 평균·최대(그 시각) · 켜져 있던 시간과 CPU를 쓴 시간 · RAM·CPU 높았던 구간에 같이 떠 있던 것 · 프로그램별 상위
export function summarize(lines, { gapMin = APPHIST.gapMin, highRamPct = APPHIST.highRamPct, highCpuPct = APPHIST.highCpuPct, busyPct = APPHIST.busyPct } = {}) {
  const L = lines || [];
  // 한 줄이 맡는 시간: 앞 줄과의 간격(12분까지) · 첫 줄은 5분
  const dur = L.map((x, i) => (i && x._t - L[i - 1]._t <= gapMin * 60e3 ? (x._t - L[i - 1]._t) / 60e3 : 5));
  const covered = dur.reduce((a, b) => a + b, 0);
  const tot = L.map((x) => x.tot).filter(Boolean).pop() || null;
  const ramPct = (x) => (x.ram != null && (x.tot || tot) ? (x.ram / (x.tot || tot)) * 100 : null);
  const groups = {};
  for (const k of GROUPS) {
    let cS = 0, cN = 0, rS = 0, nS = 0, on = 0, busy = 0, cMax = null, cAt = null, rMax = 0, rAt = null;
    L.forEach((x, i) => {
      const a = (x.g || {})[k], c = a ? a[0] : 0, r = a ? a[1] : 0, n = a ? a[3] : 0;
      rS += r; nS += n;
      if (c != null && (a || x.cpu != null)) { cS += c; cN++; if (cMax == null || c > cMax) { cMax = c; cAt = x.t; } }
      if (r > rMax) { rMax = r; rAt = x.t; }
      if (n > 0) { on += dur[i]; if (c != null && c >= busyPct) busy += dur[i]; }
    });
    if (!rMax && !cMax) continue;
    groups[k] = { cpuAvg: cN ? r1(cS / cN) : null, cpuMax: cMax, cpuAt: cAt, ramAvg: L.length ? Math.round(rS / L.length) : 0, ramMax: rMax, ramAt: rAt, nAvg: L.length ? r1(nS / L.length) : 0, onMin: Math.round(on), busyMin: Math.round(busy) };
  }
  // 구간: 조건을 만족하는 줄이 이어진 것(간격 gapMin 안)
  const windows = (test, val) => {
    const out = []; let c = null;
    L.forEach((x, i) => {
      if (test(x)) {
        if (c && x._t - c.lastT <= gapMin * 60e3) { c.idx.push(i); c.lastT = x._t; if (val(x) > c.pk) { c.pk = val(x); c.pt = x.t; } }
        else { if (c) out.push(c); c = { s: x._t - dur[i] * 60e3, idx: [i], lastT: x._t, pk: val(x), pt: x.t }; }
      }
    });
    if (c) out.push(c);
    return out.map((w) => ({ from: new Date(w.s).toISOString(), to: new Date(w.lastT).toISOString(), mins: Math.round((w.lastT - w.s) / 60e3), peak: Math.round(w.pk), peakAt: w.pt, ...mix(w.idx.map((i) => L[i])) }));
  };
  const mix = (rows) => {
    const gs = {};
    for (const x of rows) for (const [k, a] of Object.entries(x.g || {})) { const s = gs[k] || (gs[k] = { cpu: 0, ram: 0, n: 0 }); s.cpu += a[0] || 0; s.ram += a[1]; s.n += a[3]; }
    const ps = {};
    for (const x of rows) for (const p of x.top || []) { const pk = p[1] + "|" + p[0].toLowerCase(), s = ps[pk] || (ps[pk] = { name: p[0], grp: p[1], cpu: 0, ram: 0 }); s.cpu += p[2] || 0; s.ram += p[3]; }
    const n = rows.length || 1;
    return {
      groups: Object.entries(gs).map(([k, s]) => ({ g: k, cpu: r1(s.cpu / n), ramMb: Math.round(s.ram / n), n: r1(s.n / n) })).sort((a, b) => b.ramMb - a.ramMb),
      progs: Object.values(ps).map((s) => ({ name: s.name, g: s.grp, cpu: r1(s.cpu / n), ramMb: Math.round(s.ram / n) })).sort((a, b) => b.ramMb - a.ramMb).slice(0, 5),
    };
  };
  const pick = (ws) => ws.sort((a, b) => b.mins - a.mins).slice(0, 6).sort((a, b) => Date.parse(a.from) - Date.parse(b.from));
  const highRam = pick(windows((x) => ramPct(x) != null && ramPct(x) >= highRamPct, (x) => ramPct(x)));
  const highCpu = pick(windows((x) => x.cpu != null && x.cpu >= highCpuPct, (x) => x.cpu));
  // 구간이 없으면 가장 높았던 때 3번(30분 넘게 떨어진 것)
  const peaks = (val) => {
    const out = [];
    for (const i of L.map((_, i) => i).filter((i) => val(L[i]) != null).sort((a, b) => val(L[b]) - val(L[a]))) {
      if (out.length >= 3) break;
      if (out.some((j) => Math.abs(L[j]._t - L[i]._t) < 30 * 60e3)) continue;
      out.push(i);
    }
    return out.sort((a, b) => a - b).map((i) => ({ at: L[i].t, value: Math.round(val(L[i])), ...mix([L[i]]) }));
  };
  // RAM 높을 때 vs 평소 — 묶음별 평균 RAM
  const hi = L.filter((x) => ramPct(x) != null && ramPct(x) >= highRamPct), lo = L.filter((x) => ramPct(x) != null && ramPct(x) < highRamPct);
  const avgG = (rows, k, j) => (rows.length ? rows.reduce((a, x) => a + (((x.g || {})[k] || [])[j] || 0), 0) / rows.length : null);
  const ramVs = hi.length && lo.length ? GROUPS.map((k) => ({ g: k, highMb: Math.round(avgG(hi, k, 1)), normalMb: Math.round(avgG(lo, k, 1)), highN: r1(avgG(hi, k, 3)), normalN: r1(avgG(lo, k, 3)) })).filter((x) => x.highMb || x.normalMb) : [];
  // 프로그램별(상위 목록에 든 때만 셈)
  const pr = {};
  L.forEach((x, i) => {
    for (const p of x.top || []) {
      const k = p[1] + "|" + p[0].toLowerCase(), s = pr[k] || (pr[k] = { name: p[0], g: p[1], ramS: 0, ramMax: 0, ramAt: null, cpuS: 0, cpuN: 0, cpuMax: null, cpuAt: null, seenMin: 0, busyMin: 0 });
      s.ramS += p[3]; if (p[3] > s.ramMax) { s.ramMax = p[3]; s.ramAt = x.t; }
      if (p[2] != null) { s.cpuS += p[2]; s.cpuN++; if (s.cpuMax == null || p[2] > s.cpuMax) { s.cpuMax = p[2]; s.cpuAt = x.t; } if (p[2] >= busyPct) s.busyMin += dur[i]; }
      s.seenMin += dur[i];
    }
  });
  const progs = Object.values(pr).map((s) => ({ name: s.name, g: s.g, ramAvg: Math.round(s.ramS / L.length), ramMax: s.ramMax, ramAt: s.ramAt, cpuAvg: s.cpuN ? r1(s.cpuS / L.length) : null, cpuMax: s.cpuMax, cpuAt: s.cpuAt, seenMin: Math.round(s.seenMin), busyMin: Math.round(s.busyMin) }))
    .sort((a, b) => b.ramAvg - a.ramAvg).slice(0, 12);
  const cpus = L.map((x) => x.cpu).filter((v) => v != null), rams = L.map(ramPct).filter((v) => v != null);
  return {
    rows: L.length, coveredMin: Math.round(covered), first: L.length ? L[0].t : null, last: L.length ? L[L.length - 1].t : null, totalMb: tot,
    cpuAvg: cpus.length ? r1(cpus.reduce((a, b) => a + b, 0) / cpus.length) : null, ramPctAvg: rams.length ? Math.round(rams.reduce((a, b) => a + b, 0) / rams.length) : null,
    groups, highRam, highCpu, ramPeaks: highRam.length ? [] : peaks(ramPct), cpuPeaks: highCpu.length ? [] : peaks((x) => x.cpu), ramVs, progs,
  };
}

// hb apps · 앱 안 대화(base_apps)가 같은 글을 씀 — K(한국어, 영어)는 부르는 쪽 언어
export function appsReport(r, { K, hours, endMs, untilSet = false }) {
  const out = [];
  const p2 = (n) => String(n).padStart(2, "0"), at = (t) => { const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()} ${p2(d.getHours())}:${p2(d.getMinutes())}`; }, hm = (t) => { const d = new Date(t); return `${p2(d.getHours())}:${p2(d.getMinutes())}`; };
  const gb = (mb) => (mb >= 1024 ? Math.round(mb / 102.4) / 10 + "GB" : Math.round(mb) + "MB"), hh = (m) => (m >= 60 ? Math.round(m / 6) / 10 + K("시간", "h") : m + K("분", "min"));
  const GL = { code: K("Claude Code 세션", "Claude Code sessions"), claude: K("Claude 앱", "Claude app"), codex: K("ChatGPT·Codex", "ChatGPT/Codex"), browser: K("브라우저", "Browsers"), llm: K("로컬 AI", "Local AI"), dev: K("개발 도구", "Dev tools"), win: K("윈도", "Windows"), other: K("그 밖", "Other") };
  const gn = (g) => GL[g] || g;
  const mixTxt = (m) => m.groups.filter((x) => x.ramMb >= 100 || x.cpu >= 5).slice(0, 5).map((x) => `${gn(x.g)} ${x.n}${K("개", "×")} ${gb(x.ramMb)} CPU ${x.cpu}%`).join(" · ") + (m.progs.length ? " | " + m.progs.slice(0, 4).map((x, _i, a) => `${x.name}${a.filter((y) => y.name.toLowerCase() === x.name.toLowerCase()).length > 1 ? "(" + gn(x.g) + ")" : ""} ${gb(x.ramMb)}`).join(" · ") : ""); // 같은 이름이 둘이면(Claude 앱·Claude Code의 claude.exe) 묶음 이름을 붙임
  const until = untilSet ? K(` (${at(endMs)}까지)`, ` (until ${at(endMs)})`) : "";
  out.push(K(`기간: ${hours}시간${until} · 기록 ${r.rows}줄(5분마다) · 기록 있는 시간 ${hh(r.coveredMin)} · 이 PC 시간`, `Range: ${hours} h${until} · ${r.rows} rows (every 5 min) · ${hh(r.coveredMin)} recorded · this PC's time`));
  if (!r.rows) { out.push(K("기록이 아직 없어요 — 에이전트가 켜져 있으면 5분마다 한 줄씩 쌓여요.", "No records yet — the agent adds a row every 5 minutes while it runs.")); return out; }
  const ofTot = r.totalMb ? K(` (전체 ${gb(r.totalMb)})`, ` (of ${gb(r.totalMb)})`) : "";
  out.push(K(`PC 전체: CPU 평균 ${r.cpuAvg ?? "?"}% · RAM 평균 ${r.ramPctAvg ?? "?"}%${ofTot}`, `Whole PC: CPU avg ${r.cpuAvg ?? "?"}% · RAM avg ${r.ramPctAvg ?? "?"}%${ofTot}`));
  out.push(K("묶음별 (CPU 평균/최고 · RAM 평균/최고 · 평균 개수 · 켜져 있던 시간 / CPU를 쓴 시간)", "By group (CPU avg/peak · RAM avg/peak · avg count · time running / time using CPU)"));
  for (const [g, x] of Object.entries(r.groups)) out.push(`- ${gn(g)}: CPU ${x.cpuAvg ?? "?"}%/${x.cpuMax ?? "?"}%${x.cpuAt ? " (" + at(x.cpuAt) + ")" : ""} · RAM ${gb(x.ramAvg)}/${gb(x.ramMax)}${x.ramAt ? " (" + at(x.ramAt) + ")" : ""} · ${x.nAvg}${K("개", "×")} · ${hh(x.onMin)} / ${hh(x.busyMin)}`);
  const wTxt = (w) => `- ${at(w.from)}~${hm(w.to)} (${hh(w.mins)}) ${K("최고", "peak")} ${w.peak}% (${hm(w.peakAt)}) — ${mixTxt(w)}`;
  out.push(K("RAM 80% 넘은 구간 — 같이 떠 있던 것(구간 평균)", "RAM over 80% — what was running (window average)") + (r.highRam.length ? "" : K(": 없음 — 가장 높았던 때", ": none — highest moments")));
  for (const w of r.highRam) out.push(wTxt(w));
  for (const p of r.ramPeaks) out.push(`- ${at(p.at)} RAM ${p.value}% — ${mixTxt(p)}`);
  out.push(K("CPU 60% 넘은 구간 — 같이 떠 있던 것(구간 평균)", "CPU over 60% — what was running (window average)") + (r.highCpu.length ? "" : K(": 없음 — 가장 바빴던 때", ": none — busiest moments")));
  for (const w of r.highCpu) out.push(wTxt(w));
  for (const p of r.cpuPeaks) out.push(`- ${at(p.at)} CPU ${p.value}% — ${mixTxt(p)}`);
  if (r.ramVs.length) {
    out.push(K("RAM 높을 때 vs 평소 (묶음별 평균 RAM · 개수)", "RAM high vs normal (avg RAM · count by group)"));
    for (const x of r.ramVs) out.push(`- ${gn(x.g)}: ${gb(x.highMb)} ${x.highN}${K("개", "×")} vs ${gb(x.normalMb)} ${x.normalN}${K("개", "×")}`);
  }
  out.push(K("프로그램별 상위 (실행 파일 · 묶음 · RAM 평균/최고 · CPU 평균/최고 · 상위에 든 시간 / CPU를 쓴 시간)", "Top programs (executable · group · RAM avg/peak · CPU avg/peak · time in the top list / time using CPU)"));
  for (const x of r.progs) out.push(`- ${x.name} (${gn(x.g)}): RAM ${gb(x.ramAvg)}/${gb(x.ramMax)}${x.ramAt ? " (" + at(x.ramAt) + ")" : ""} · CPU ${x.cpuAvg ?? "?"}%/${x.cpuMax ?? "?"}%${x.cpuAt ? " (" + at(x.cpuAt) + ")" : ""} · ${hh(x.seenMin)} / ${hh(x.busyMin)}`);
  out.push(K("CPU %는 PC 전체 대비(5분 평균). 이 기록은 이 PC 안에만 있어요(서버로 안 보냄). 세션·ChatGPT 대화 시각, hb trend, 사건 기록과 맞춰 보세요.", "CPU % is of the whole PC (5-min average). This record stays on this PC (never sent to the server). Match it with session and ChatGPT chat times, hb trend and events."));
  return out;
}
