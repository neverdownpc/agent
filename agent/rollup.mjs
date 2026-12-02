// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 1분 묶음 기록 — 5초 표본을 1분마다 평균·최대(RAM은 최저 남은 양)로 묶어 날짜별 파일에 쌓습니다.
// 파일: <DATA>/rollup/YYYY-MM-DD.jsonl (UTC 날짜), 90일 지나면 지움. 기록 화면·커넥터·중계 서버가 읽음.
import fs from "node:fs";
import path from "node:path";

const KEEP_DAYS = 90;
// 모두 「사용량」 기준(「남은 양」은 헷갈림): RAM도 사용 MB의 평균·최대
const FIELDS = ["cpu", "powerW", "memUsedMb", "gpu", "gpuMemMb", "netMbps", "diskBusy", "ssdTemp"]; // 평균·최대
// 「잠들지 않게 붙잡은 시간」: 붙잡은 구간(from~to, ms)을 PC 시간 기준 날짜별 분으로 더함 · 최근 keep일만 남김(숫자만)
export function addHeld(days, fromMs, toMs, keep = 40) {
  if (!days || typeof days !== "object" || !(toMs > fromMs)) return days;
  const p2 = (n) => String(n).padStart(2, "0");
  for (let t = fromMs; t < toMs; ) {
    const d = new Date(t), end = Math.min(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(), toMs);
    const k = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
    days[k] = Math.round(((Number(days[k]) || 0) + (end - t) / 60000) * 10) / 10;
    t = end;
  }
  const ks = Object.keys(days).sort();
  for (const k of ks.slice(0, Math.max(0, ks.length - keep))) delete days[k];
  return days;
}
export function createRollup(dataDir) {
  const dir = path.join(dataDir, "rollup");
  fs.mkdirSync(dir, { recursive: true });
  let cur = null; // { m, n, sum:{}, max:{}, memMin, memTotal }
  const recent = []; // 최근 48시간 1분 묶음(메모리)
  const pendingRelay = [];

  function load48h() {
    const now = Date.now();
    for (let d = 2; d >= 0; d--) {
      const day = new Date(now - d * 86400e3).toISOString().slice(0, 10);
      try {
        for (const l of fs.readFileSync(path.join(dir, `${day}.jsonl`), "utf8").split("\n")) {
          if (!l) continue;
          try { const r = JSON.parse(l); if (Date.parse(r.m) >= now - 48 * 3600e3) recent.push(r); } catch {}
        }
      } catch {}
    }
  }
  function finalize() {
    if (!cur || !cur.n) return;
    const r = { m: cur.m, n: cur.n };
    for (const f of FIELDS) {
      if (cur.cnt[f]) { r[`${f}Avg`] = Math.round((cur.sum[f] / cur.cnt[f]) * 10) / 10; r[`${f}Max`] = cur.max[f]; }
    }
    if (cur.memMin != null) { r.memAvailMinMb = cur.memMin; r.memTotalMb = cur.memTotal; }
    recent.push(r);
    while (recent.length && Date.parse(recent[0].m) < Date.now() - 48 * 3600e3) recent.shift();
    pendingRelay.push(r);
    if (pendingRelay.length > 2000) pendingRelay.splice(0, pendingRelay.length - 2000);
    try { fs.appendFileSync(path.join(dir, `${r.m.slice(0, 10)}.jsonl`), JSON.stringify(r) + "\n"); } catch {}
  }
  function add(s0) {
    if (!s0?.t) return;
    const s = (typeof s0.memAvailMb === "number" && typeof s0.memTotalMb === "number") ? { ...s0, memUsedMb: s0.memTotalMb - s0.memAvailMb } : s0;
    const m = s.t.slice(0, 16) + ":00.000Z"; // 그 분의 시작(UTC)
    if (!cur || cur.m !== m) { finalize(); cur = { m, n: 0, sum: {}, cnt: {}, max: {}, memMin: null, memTotal: null }; }
    cur.n++;
    for (const f of FIELDS) {
      const v = s[f];
      if (typeof v !== "number") continue;
      cur.sum[f] = (cur.sum[f] || 0) + v; cur.cnt[f] = (cur.cnt[f] || 0) + 1;
      cur.max[f] = cur.max[f] == null ? v : Math.max(cur.max[f], v);
    }
    if (typeof s.memAvailMb === "number") { cur.memMin = cur.memMin == null ? s.memAvailMb : Math.min(cur.memMin, s.memAvailMb); cur.memTotal = s.memTotalMb ?? cur.memTotal; }
  }
  function prune() {
    const cut = new Date(Date.now() - KEEP_DAYS * 86400e3).toISOString().slice(0, 10);
    try { for (const f of fs.readdirSync(dir)) if (/^\d{4}-\d{2}-\d{2}\.jsonl$/.test(f) && f.slice(0, 10) < cut) fs.unlinkSync(path.join(dir, f)); } catch {}
  }
  function readRange(fromMs, toMs) {
    if (fromMs >= Date.now() - 47 * 3600e3) return recent.filter((r) => { const t = Date.parse(r.m); return t >= fromMs && t < toMs; });
    const out = [];
    for (let d = fromMs; d < toMs + 86400e3; d += 86400e3) {
      const day = new Date(d).toISOString().slice(0, 10);
      try {
        for (const l of fs.readFileSync(path.join(dir, `${day}.jsonl`), "utf8").split("\n")) {
          if (!l) continue;
          try { const r = JSON.parse(l); const t = Date.parse(r.m); if (t >= fromMs && t < toMs) out.push(r); } catch {}
        }
      } catch {}
    }
    return out;
  }
  // 여러 1분 묶음을 step분 묶음으로(평균은 표본 수로 가중, 최대는 최대) + 전체 요약(평균·피크와 그 시각)
  function query(hours, stepMin, endMs) {
    const toMs = Number.isFinite(endMs) && endMs <= Date.now() ? endMs : Date.now(); // 끝 시각(「시각 목록」 맞춰 보기) — 기본 지금
    const fromMs = toMs - hours * 3600e3;
    const rows = readRange(fromMs, toMs).sort((a, b) => (a.m < b.m ? -1 : 1));
    const stepMs = stepMin * 60e3;
    const buckets = new Map();
    for (const r of rows) {
      const k = Math.floor(Date.parse(r.m) / stepMs) * stepMs;
      let b = buckets.get(k);
      if (!b) { b = { t: new Date(k).toISOString(), n: 0, w: {}, sum: {}, max: {}, memMin: null, memTotal: null }; buckets.set(k, b); }
      b.n += r.n;
      for (const f of FIELDS) {
        if (r[`${f}Avg`] == null) continue;
        b.sum[f] = (b.sum[f] || 0) + r[`${f}Avg`] * r.n; b.w[f] = (b.w[f] || 0) + r.n;
        b.max[f] = b.max[f] == null ? r[`${f}Max`] : Math.max(b.max[f], r[`${f}Max`]);
      }
      if (r.memAvailMinMb != null) { b.memMin = b.memMin == null ? r.memAvailMinMb : Math.min(b.memMin, r.memAvailMinMb); b.memTotal = r.memTotalMb; }
    }
    const series = [...buckets.values()].map((b) => {
      const o = { t: b.t, n: b.n };
      for (const f of FIELDS) if (b.w[f]) { o[`${f}Avg`] = Math.round((b.sum[f] / b.w[f]) * 10) / 10; o[`${f}Max`] = b.max[f]; }
      if (b.memMin != null) { o.memAvailMinMb = b.memMin; o.memTotalMb = b.memTotal; }
      return o;
    });
    const summary = {};
    for (const f of FIELDS) {
      let s = 0, w = 0, peak = null, at = null;
      for (const r of rows) {
        if (r[`${f}Avg`] == null) continue;
        s += r[`${f}Avg`] * r.n; w += r.n;
        if (peak == null || r[`${f}Max`] > peak) { peak = r[`${f}Max`]; at = r.m; }
      }
      if (w) summary[f] = { avg: Math.round((s / w) * 10) / 10, peak, peakAt: at };
    }
    let memLow = null, memLowAt = null;
    for (const r of rows) if (r.memAvailMinMb != null && (memLow == null || r.memAvailMinMb < memLow)) { memLow = r.memAvailMinMb; memLowAt = r.m; }
    if (memLow != null) summary.memAvail = { lowMb: memLow, lowAt: memLowAt, totalMb: rows.at(-1)?.memTotalMb ?? null };
    const covered = rows.length; // 기록이 있는 분 수(PC가 꺼졌거나 잠든 시간은 빔)
    return { hours, stepMin, coveredMinutes: covered, expectedMinutes: Math.round(hours * 60), summary, series };
  }
  load48h();
  pendingRelay.push(...recent); // 켤 때 최근 48시간을 다시 보냄(중계 서버가 같은 분은 거름 — 꺼져 있던 동안 못 보낸 기록 메우기)
  prune();
  setInterval(prune, 6 * 3600e3).unref();
  return { add, query, takeForRelay: () => pendingRelay.splice(0, 300), putBackForRelay: (a) => pendingRelay.unshift(...a) };
}
