// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 디스크 꽉 참 — 1분마다 고정 디스크의 남은 자리를 기억해 세 가지만 알림(이 PC 안에서 셈 · 드라이브 문자와 숫자만 밖으로)
//  · 빠르게 참: 1시간에 5GB 넘게 줄고, 이대로면 12시간 안에 꽉 참 — 같은 디스크 하루 2번까지
//  · 곧 멈춤: 남은 자리 5GB 아래 — 7GB 넘게 돌아오면 끝 · 끝난 뒤 6시간 안에 다시 내려가도 사건은 한 번만
//  · 천천히 참: 512GB 이하 디스크만 · 지난 14일 추세로 30일 안에 꽉 참 — 사건(폰 알림)은 같은 디스크 7일에 한 번 · 카드는 그동안 계속
// 외장 드라이브(USB·썬더볼트·SD — 수집기가 연결 방식으로 가림)는 알림을 울리지 않음 · 하루 기록에는 남김(외장 표시와 함께)
export const DISK = { fastGb: 5, fullMin: 720, critGb: 5, clearGb: 7, fastPerDay: 2, critCoolMs: 6 * 3600e3, keepMs: 70 * 60e3, stepMs: 55e3, minSpanMs: 50 * 60e3, minTotalGb: 16,
  slowMaxTotalGb: 512, slowDays: 30, slowClearDays: 45, trendDays: 14, minDays: 7, slowEveryMs: 7 * 86400e3, dayKeep: 20, minPerDay: 0.05 };

const r1 = (x) => Math.round(x * 10) / 10;
// 수집기 목록({ name: "C:", totalGb, freeGb, ext? }) → { d, freeGb, totalGb, ext? } — 드라이브 문자와 숫자·외장 예/아니요만
export function cleanDisks(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const d = String(x?.d ?? x?.name ?? "").toUpperCase().replace(/\\$/, "");
    const free = Number(x?.freeGb), total = Number(x?.totalGb);
    if (!/^[A-Z]:$/.test(d) || !Number.isFinite(free) || !Number.isFinite(total) || total <= 0 || free < 0) continue;
    if (out.some((o) => o.d === d)) continue;
    out.push({ d, freeGb: r1(Math.min(free, total)), totalGb: r1(total), ...(x?.ext === true ? { ext: true } : {}) });
    if (out.length >= 8) break;
  }
  return out;
}

// 지난 1시간에 준 양(GB/시간) — 50분 넘게 기록이 있어야 셈 · 60분에 가장 가까운 점과 비교
function dropPerHour(h, now, free) {
  let base = null;
  for (const p of h) { const age = now - p[0]; if (age >= DISK.minSpanMs && (!base || Math.abs(age - 3600e3) < Math.abs(now - base[0] - 3600e3))) base = p; }
  if (!base) return null;
  return r1(((base[1] - free) * 3600e3) / (now - base[0]));
}

// 날짜(YYYY-MM-DD) 셈
const dayMs = (d) => Date.parse(d + "T00:00:00Z");
export const dayDiff = (a, b) => Math.round((dayMs(b) - dayMs(a)) / 86400e3);
export const dayAdd = (d, n) => new Date(dayMs(d) + n * 86400e3).toISOString().slice(0, 10);

// 하루 기록: 드라이브마다 그날 마지막 남은 GB — dd = { "C:": { t: 전체 GB, ext?: true, p: [["2026-12-01", 120.3], …] } } · 20일만
export function dayNote(dd, list, day) {
  dd = dd && typeof dd === "object" ? dd : {};
  let added = false;
  for (const x of list) {
    const rec = (dd[x.d] = dd[x.d] && Array.isArray(dd[x.d].p) ? dd[x.d] : { p: [] });
    rec.t = x.totalGb;
    if (x.ext) rec.ext = true; else delete rec.ext;
    const last = rec.p[rec.p.length - 1];
    if (last && last[0] === day) last[1] = x.freeGb;
    else if (!last || last[0] < day) { rec.p.push([day, x.freeGb]); added = true; }
    if (rec.p.length > DISK.dayKeep) rec.p.splice(0, rec.p.length - DISK.dayKeep);
  }
  for (const d of Object.keys(dd)) { const p = dd[d].p; if (!p.length || dayDiff(p[p.length - 1][0], day) > 30) delete dd[d]; } // 한 달 넘게 안 보인 드라이브는 잊음
  return { dd, added };
}

// 하루 점 → 최근 14일 동안 하루 평균 준 GB(7일 넘게 쌓여야) · 큰 파일을 한 번 받은 날처럼 하루만 크게 준 날은 빼고 봄
export function slowTrend(pts, today) {
  const cut = dayAdd(today, -DISK.trendDays);
  const p = (Array.isArray(pts) ? pts : []).filter((x) => Array.isArray(x) && x[0] >= cut && x[0] <= today && Number.isFinite(x[1]));
  if (p.length < 2) return null;
  let days = dayDiff(p[0][0], p[p.length - 1][0]);
  if (days < DISK.minDays) return null;
  let total = p[0][1] - p[p.length - 1][1];
  if (p.length >= 5) {
    let top = null;
    for (let i = 1; i < p.length; i++) { const g = dayDiff(p[i - 1][0], p[i][0]), drop = p[i - 1][1] - p[i][1]; if (g > 0 && (!top || drop / g > top.drop / top.g)) top = { drop, g }; }
    if (top && days - top.g >= DISK.minDays - 2) {
      const rest = (total - top.drop) / (days - top.g);
      if (top.drop / top.g > 3 * Math.max(rest, 0.2)) { total -= top.drop; days -= top.g; }
    }
  }
  return { perDay: r1(total / days) };
}

// st: 지난 상태(없으면 새로) · disks: 수집기 목록 · day: 이 PC의 오늘 날짜(YYYY-MM-DD) · homeD: 사용자 폴더가 있는 드라이브(C: 같은 것)
// 돌려줌: { st, events: [{ kind, detail }], rates(디스크마다 지금 남은 자리·1시간에 준 양·하루에 준 양 — hb disk), alerts: [{ d, k: "fast"|"crit"|"slow", freeGb, totalGb, dropGb?, mins?, perDay?, days?, h?, since }], dayAdded }
export function diskStep(st, disks, now, day, homeD = null) {
  st = st && typeof st === "object" ? st : {};
  st.h = st.h || {}; st.fast = st.fast || {}; st.crit = st.crit || {}; st.slow = st.slow || {};
  const events = [], alerts = [], rates = [], list = cleanDisks(disks), seen = new Set();
  const dn = dayNote(st.dd, list, day); st.dd = dn.dd;
  for (const x of list) {
    seen.add(x.d);
    const h = (st.h[x.d] = (st.h[x.d] || []).filter((p) => now - p[0] <= DISK.keepMs && now >= p[0]));
    if (!h.length || now - h[h.length - 1][0] >= DISK.stepMs) h.push([now, x.freeGb]);
    const drop = dropPerHour(h, now, x.freeGb);
    const mins = drop != null && drop > 0 ? Math.round((x.freeGb / drop) * 60) : null;
    const tr = slowTrend(st.dd[x.d]?.p, day), perDay = tr && tr.perDay >= DISK.minPerDay ? tr.perDay : null;
    const daysLeft = perDay ? Math.round(x.freeGb / perDay) : null;
    const num = { d: x.d, freeGb: x.freeGb, ...(drop != null && drop > 0 ? { dropGb: drop } : {}), ...(mins != null ? { mins } : {}) };
    const home = homeD && x.d === homeD ? { h: 1 } : {};
    rates.push({ d: x.d, freeGb: x.freeGb, totalGb: x.totalGb, ...(x.ext ? { ext: true } : {}), ...(drop != null ? { dropGb: drop } : {}), ...(mins != null ? { mins } : {}), ...(tr ? { perDay: tr.perDay } : {}), ...(daysLeft != null ? { days: daysLeft } : {}) });
    const f = (st.fast[x.d] = st.fast[x.d] || { on: false, day: null, n: 0 });
    const c = (st.crit[x.d] = st.crit[x.d] || { on: false, at: 0 });
    const s = (st.slow[x.d] = st.slow[x.d] || { on: false, at: 0 });
    if (f.day !== day) { f.day = day; f.n = 0; }
    if (x.ext) { f.on = false; c.on = false; s.on = false; continue; } // 외장 드라이브는 알림 없음(백업용 하드가 차는 건 보통 일)
    // 빠르게 참
    const fastNow = drop != null && drop >= DISK.fastGb && mins != null && mins <= DISK.fullMin;
    if (fastNow && !f.on) {
      f.on = true; f.since = now;
      if (f.n < DISK.fastPerDay) { f.n++; events.push({ kind: "disk_fast", detail: { ...num } }); }
    } else if (f.on && drop != null && (drop < DISK.fastGb / 2 || mins == null || mins > DISK.fullMin * 2)) f.on = false; // 다시 천천히 — 카드 내려감
    // 곧 멈춤(아주 작은 칸은 안 봄)
    if (x.totalGb >= DISK.minTotalGb && x.freeGb < DISK.critGb && !c.on) {
      c.on = true; c.since = now;
      if (!c.at || now - c.at >= DISK.critCoolMs) { c.at = now; events.push({ kind: "disk_critical", detail: { ...num } }); }
    } else if (c.on && x.freeGb >= DISK.clearGb) c.on = false;
    // 천천히 참(작은 디스크만)
    const slowNow = x.totalGb >= DISK.minTotalGb && x.totalGb <= DISK.slowMaxTotalGb && daysLeft != null && daysLeft <= DISK.slowDays;
    if (slowNow && !s.on) {
      s.on = true; s.since = now;
      if (!s.at || now - s.at >= DISK.slowEveryMs) { s.at = now; events.push({ kind: "disk_slow", detail: { d: x.d, freeGb: x.freeGb, perDay, days: daysLeft } }); }
    } else if (s.on && (daysLeft == null || daysLeft > DISK.slowClearDays || x.totalGb > DISK.slowMaxTotalGb)) s.on = false;
    const base = { d: x.d, freeGb: x.freeGb, totalGb: x.totalGb, ...home };
    if (c.on) alerts.push({ ...base, k: "crit", ...(num.dropGb ? { dropGb: num.dropGb } : {}), ...(mins != null ? { mins } : {}), since: new Date(c.since).toISOString() });
    else if (f.on) alerts.push({ ...base, k: "fast", ...(num.dropGb ? { dropGb: num.dropGb } : {}), ...(mins != null ? { mins } : {}), since: new Date(f.since).toISOString() });
    else if (s.on) alerts.push({ ...base, k: "slow", perDay, days: daysLeft, since: new Date(s.since).toISOString() });
  }
  for (const d of Object.keys(st.h)) if (!seen.has(d)) { delete st.h[d]; if (st.fast[d]) st.fast[d].on = false; if (st.crit[d]) st.crit[d].on = false; if (st.slow[d]) st.slow[d].on = false; } // 빠진 디스크(빼낸 것)는 잊음 — 하루 횟수·쉬는 시간·하루 기록은 남김
  return { st, events, alerts, rates, dayAdded: dn.added };
}

// 다시 켜져도 하루 2번·6시간 쉬기·7일에 한 번·하루 기록이 이어지게 — 1분 기록 점은 빼고 남김
export function diskKeep(st) {
  const o = { fast: {}, crit: {}, slow: {}, dd: st?.dd || {} };
  for (const [d, f] of Object.entries(st?.fast || {})) o.fast[d] = { day: f.day, n: f.n, on: false };
  for (const [d, c] of Object.entries(st?.crit || {})) o.crit[d] = { at: c.at || 0, on: false };
  for (const [d, s] of Object.entries(st?.slow || {})) o.slow[d] = { at: s.at || 0, on: false };
  return o;
}
