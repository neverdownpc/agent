// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 디스크 꽉 참 — 1분마다 고정 디스크의 남은 자리를 기억해 두 가지만 알림(이 PC 안에서 셈 · 드라이브 문자와 숫자만 밖으로)
//  · 빠르게 참: 1시간에 5GB 넘게 줄고, 이대로면 12시간 안에 꽉 참 — 같은 디스크 하루 2번까지
//  · 곧 멈춤: 남은 자리 5GB 아래 — 7GB 넘게 돌아오면 끝 · 끝난 뒤 6시간 안에 다시 내려가도 사건은 한 번만
export const DISK = { fastGb: 5, fullMin: 720, critGb: 5, clearGb: 7, fastPerDay: 2, critCoolMs: 6 * 3600e3, keepMs: 70 * 60e3, stepMs: 55e3, minSpanMs: 50 * 60e3, minTotalGb: 16 };

const r1 = (x) => Math.round(x * 10) / 10;
// 수집기 목록({ name: "C:", totalGb, freeGb }) → { d, freeGb, totalGb } — 드라이브 문자와 숫자만
export function cleanDisks(list) {
  const out = [];
  for (const x of Array.isArray(list) ? list : []) {
    const d = String(x?.d ?? x?.name ?? "").toUpperCase().replace(/\\$/, "");
    const free = Number(x?.freeGb), total = Number(x?.totalGb);
    if (!/^[A-Z]:$/.test(d) || !Number.isFinite(free) || !Number.isFinite(total) || total <= 0 || free < 0) continue;
    if (out.some((o) => o.d === d)) continue;
    out.push({ d, freeGb: r1(Math.min(free, total)), totalGb: r1(total) });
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

// st: 지난 상태(없으면 새로) · disks: 수집기 목록 · day: 이 PC의 오늘 날짜(YYYY-MM-DD)
// 돌려줌: { st, events: [{ kind, detail }], rates(디스크마다 지금 남은 자리·1시간에 준 양 — hb disk), alerts: [{ d, k: "fast"|"crit", freeGb, totalGb, dropGb?, mins?, since }] }
export function diskStep(st, disks, now, day) {
  st = st && typeof st === "object" ? st : {};
  st.h = st.h || {}; st.fast = st.fast || {}; st.crit = st.crit || {};
  const events = [], alerts = [], rates = [], list = cleanDisks(disks), seen = new Set();
  for (const x of list) {
    seen.add(x.d);
    const h = (st.h[x.d] = (st.h[x.d] || []).filter((p) => now - p[0] <= DISK.keepMs && now >= p[0]));
    if (!h.length || now - h[h.length - 1][0] >= DISK.stepMs) h.push([now, x.freeGb]);
    const drop = dropPerHour(h, now, x.freeGb);
    const mins = drop != null && drop > 0 ? Math.round((x.freeGb / drop) * 60) : null;
    const num = { d: x.d, freeGb: x.freeGb, ...(drop != null && drop > 0 ? { dropGb: drop } : {}), ...(mins != null ? { mins } : {}) };
    rates.push({ d: x.d, freeGb: x.freeGb, totalGb: x.totalGb, ...(drop != null ? { dropGb: drop } : {}), ...(mins != null ? { mins } : {}) });
    // 빠르게 참
    const f = (st.fast[x.d] = st.fast[x.d] || { on: false, day: null, n: 0 });
    if (f.day !== day) { f.day = day; f.n = 0; }
    const fastNow = drop != null && drop >= DISK.fastGb && mins != null && mins <= DISK.fullMin;
    if (fastNow && !f.on) {
      f.on = true; f.since = now;
      if (f.n < DISK.fastPerDay) { f.n++; events.push({ kind: "disk_fast", detail: { ...num } }); }
    } else if (f.on && drop != null && (drop < DISK.fastGb / 2 || mins == null || mins > DISK.fullMin * 2)) f.on = false; // 다시 천천히 — 카드 내려감
    // 곧 멈춤(아주 작은 칸은 안 봄)
    const c = (st.crit[x.d] = st.crit[x.d] || { on: false, at: 0 });
    if (x.totalGb >= DISK.minTotalGb && x.freeGb < DISK.critGb && !c.on) {
      c.on = true; c.since = now;
      if (!c.at || now - c.at >= DISK.critCoolMs) { c.at = now; events.push({ kind: "disk_critical", detail: { ...num } }); }
    } else if (c.on && x.freeGb >= DISK.clearGb) c.on = false;
    if (c.on) alerts.push({ d: x.d, k: "crit", freeGb: x.freeGb, totalGb: x.totalGb, ...(num.dropGb ? { dropGb: num.dropGb } : {}), ...(mins != null ? { mins } : {}), since: new Date(c.since).toISOString() });
    else if (f.on) alerts.push({ d: x.d, k: "fast", freeGb: x.freeGb, totalGb: x.totalGb, ...(num.dropGb ? { dropGb: num.dropGb } : {}), ...(mins != null ? { mins } : {}), since: new Date(f.since).toISOString() });
  }
  for (const d of Object.keys(st.h)) if (!seen.has(d)) { delete st.h[d]; if (st.fast[d]) st.fast[d].on = false; if (st.crit[d]) st.crit[d].on = false; } // 빠진 디스크(빼낸 것)는 잊음 — 하루 횟수·쉬는 시간은 남김
  return { st, events, alerts, rates };
}

// 다시 켜져도 하루 2번·6시간 쉬기가 이어지게 — 기록 점은 빼고 횟수·시각만 남김
export function diskKeep(st) {
  const o = { fast: {}, crit: {} };
  for (const [d, f] of Object.entries(st?.fast || {})) o.fast[d] = { day: f.day, n: f.n, on: false };
  for (const [d, c] of Object.entries(st?.crit || {})) o.crit[d] = { at: c.at || 0, on: false };
  return o;
}
