// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 폰 앱에서 디스크 골라 정리하기
// - 폰이 서명한 disk_pick_list → PC가 정리 목록(종류·크기·개수 — 파일 이름·경로 없이 종류 단위)을 자료 열쇠로 잠가 보냄(서버는 못 읽음)
// - 폰이 서명한 disk_pick_<목록 번호표>_<고른 번호 묶음> → 그 목록에서 고른 종류만:
//     압축 보관(되돌릴 수 있음): 60일 넘게 안 연 Claude Code 대화 기록 → ~/.homebase/archive (Claude 앱 세션 목록에 있는 대화는 뺌)
//     지우기(다시 생기는 것만): 7일 넘은 임시 파일 · npm·pip 캐시 · 30일 넘게 안 연 프로젝트의 node_modules·빌드 결과물 · 휴지통 비우기
// - 미리 고르지 않음 · 추천 없음 · 사용 중은 못 고름 · 지우기는 휴지통을 거치지 않음(휴지통으로 보내면 자리가 안 비어서)
// - 회원 파일·프로젝트 소스·다운로드·Claude 앱 데이터·로그인 정보는 건드리지 않음 · 쓰는 중인 파일은 건너뜀
// 목록 만들기와 정리는 따로 도는 일꾼(worker thread)에서 — 큰 폴더를 지우는 동안에도 에이전트가 멈추지 않게
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { fileURLToPath } from "node:url";
import { maskOf, numsOf } from "./wpick.mjs";

export const DPICK = { perDay: 5, failStop: 2, listMs: 5 * 60e3, claudeDays: 60, idleDays: 30, tempDays: 7, cacheQuietMs: 10 * 60e3, listBudgetMs: 18_000, runBudgetMs: 4 * 60e3, bigFileMb: 100, maxInfoProj: 3 };
export const DPICK_LIST = "disk_pick_list";
export const DPICK_RE = /^disk_pick_([0-9a-f]{8})_([0-9a-z]{1,10})$/;
export const DKINDS = ["claude", "nm", "temp", "cache", "build", "bin"]; // 번호 = 자리 + 1(늘 같음)
export const DK_ARCHIVE = ["claude"]; // 되돌릴 수 있는 것 — 나머지는 지우기
const BUILD_DIRS = ["dist", "build", ".next"];
const DAY = 86400e3, GB = 1024 ** 3;
const SELF_PROJ = /-homebase-(?:chat|peer)$/i;
const r1 = (x) => Math.round(x * 10) / 10;

export function parseDiskPick(action) {
  const m = DPICK_RE.exec(String(action || ""));
  if (!m) return null;
  const nums = numsOf(m[2]);
  if (!nums || nums.some((n) => n > DKINDS.length)) return null;
  return { ticket: m[1], nums };
}
export const dpickMask = (kinds) => maskOf(kinds.map((k) => DKINDS.indexOf(k) + 1));

// root 안의 것인가(root 자신은 아님)
export function isUnder(p, root) {
  if (!p || !root) return false;
  const rel = path.relative(path.resolve(root), path.resolve(p));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}
// 크기·개수·가장 최근에 바뀐 시각(연결은 안 따라감) — 시간 한도를 넘으면 done: false(센 데까지)
export function sizeOf(p, deadline = Infinity) {
  const o = { bytes: 0, n: 0, newest: 0, done: true };
  let st; try { st = fs.lstatSync(p); } catch { return o; }
  if (st.isSymbolicLink()) return o;
  o.newest = st.mtimeMs;
  if (!st.isDirectory()) { o.bytes = st.size; o.n = 1; return o; }
  const stack = [p];
  while (stack.length) {
    if (Date.now() > deadline) { o.done = false; break; }
    const d = stack.pop();
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { continue; }
    for (const e of ents) {
      if (e.isSymbolicLink()) continue;
      const q = path.join(d, e.name);
      if (e.isDirectory()) { stack.push(q); continue; }
      let s; try { s = fs.statSync(q); } catch { continue; }
      o.bytes += s.size; o.n++; if (s.mtimeMs > o.newest) o.newest = s.mtimeMs;
    }
  }
  return o;
}

// Claude Code 대화 기록 폴더에서 프로젝트(작업 폴더)와 마지막으로 연 시각 — 대화 글은 안 읽고 파일 앞쪽의 cwd만
function cwdOf(file) {
  let fd = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(64 * 1024), n = fs.readSync(fd, buf, 0, buf.length, 0);
    const m = /"cwd"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(buf.subarray(0, n).toString("utf8"));
    return m ? JSON.parse('"' + m[1] + '"') : null;
  } catch { return null; } finally { if (fd !== null) try { fs.closeSync(fd); } catch {} }
}
export function projectsFrom(home = os.homedir()) {
  const root = path.join(home, ".claude", "projects"), by = new Map();
  let dirs = []; try { dirs = fs.readdirSync(root); } catch { return []; }
  for (const d of dirs) {
    if (SELF_PROJ.test(d)) continue;
    let files = []; try { files = fs.readdirSync(path.join(root, d)).filter((f) => f.endsWith(".jsonl")); } catch { continue; }
    let newest = null, last = 0;
    for (const f of files) { try { const m = fs.statSync(path.join(root, d, f)).mtimeMs; if (m > last) { last = m; newest = f; } } catch {} }
    if (!newest) continue;
    const cwd = cwdOf(path.join(root, d, newest));
    if (!cwd || cwd.length < 4) continue;
    const k = path.resolve(cwd).toLowerCase(), o = by.get(k);
    if (!o || o.last < last) by.set(k, { dir: path.resolve(cwd), last: Math.max(last, o?.last || 0) });
  }
  return [...by.values()];
}

// 프로젝트가 지금 쓰이나: session(그 폴더 세션이 일함) · recent(30일 안에 열었거나 바뀜) · null(30일 넘게 안 씀)
function projUse(pr, busyDirs, now) {
  const k = pr.dir.toLowerCase();
  if ((busyDirs || []).some((b) => b === k || b.startsWith(k + path.sep) || k.startsWith(b + path.sep))) return "session";
  if (now - (pr.last || 0) < DPICK.idleDays * DAY) return "recent";
  let ents = []; try { ents = fs.readdirSync(pr.dir, { withFileTypes: true }); } catch { return "recent"; } // 못 읽으면 조심(사용 중)
  for (const e of ents) {
    if (e.name === "node_modules" || BUILD_DIRS.includes(e.name)) continue;
    try { if (now - fs.lstatSync(path.join(pr.dir, e.name)).mtimeMs < DPICK.idleDays * DAY) return "recent"; } catch {}
  }
  return null;
}
// 그 프로젝트에서 지워도 다시 생기는 폴더: node_modules(package.json이 있을 때) · .next · dist·build(.gitignore에 적혀 있을 때만 — 소스일 수 있어서)
function projTargets(dir) {
  const out = { nm: null, build: [] };
  if (!fs.existsSync(path.join(dir, "package.json"))) return out;
  const isDir = (p) => { try { const s = fs.lstatSync(p); return s.isDirectory() && !s.isSymbolicLink(); } catch { return false; } };
  if (isDir(path.join(dir, "node_modules"))) out.nm = path.join(dir, "node_modules");
  let gi = ""; try { gi = fs.readFileSync(path.join(dir, ".gitignore"), "utf8"); } catch {}
  const ignored = (n) => gi.split(/\r?\n/).some((l) => new RegExp("^/?" + n.replace(".", "\\.") + "/?$").test(l.trim()));
  for (const n of BUILD_DIRS) if (isDir(path.join(dir, n)) && (n === ".next" || ignored(n))) out.build.push(path.join(dir, n));
  return out;
}
const sameDrive = (p, drive) => !drive || path.resolve(p).slice(0, 2).toUpperCase() === drive;
// 캐시 자리(npm·pip) — 이 둘만(npx로 받은 프로그램 _npx는 도는 중일 수 있어 뺌)
export function cacheRoots(localApp) {
  if (!localApp) return [];
  return [path.join(localApp, "npm-cache", "_cacache"), path.join(localApp, "pip", "Cache")];
}
export function binRoot(drive, sid) { return drive && sid ? path.join(drive + path.sep, "$Recycle.Bin", sid) : null; }

// 정리 목록 찾기 — ctx: { home, temp, localApp, now, appCli:[대화 번호], busyDirs:[소문자 경로], projects:[{dir,last}], drive:"C:", sid, budgetMs, minGb? }
// 돌려줌: { kinds: { claude: { items:[{p,bytes}], bytes, n, u?, a? }, … }, info: [{ k:"proj", p, gb, u } | { k:"dl", gb, c }], done }
export function findTargets(ctx) {
  const now = ctx.now || Date.now(), deadline = Date.now() + (ctx.budgetMs || DPICK.listBudgetMs), home = ctx.home;
  const kinds = {}, info = [];
  const add = (k, p, sz) => { const K = (kinds[k] = kinds[k] || { items: [], bytes: 0, n: 0 }); K.items.push({ p, bytes: sz.bytes }); K.bytes += sz.bytes; if (!sz.done) K.a = 1; return K; };
  // ① 오래된 Claude Code 대화 기록(맨 위 .jsonl만 — 앱 목록에 있는 대화·NeverDownPC 자신의 대화는 뺌)
  const app = new Set(ctx.appCli || []), proot = path.join(home, ".claude", "projects");
  let pdirs = []; if (ctx.appCli) try { pdirs = fs.readdirSync(proot); } catch {} // 앱 목록을 못 읽었으면(null) 대화 기록은 통째로 뺌
  for (const d of pdirs) {
    if (SELF_PROJ.test(d)) continue;
    let fl = []; try { fl = fs.readdirSync(path.join(proot, d)).filter((f) => f.endsWith(".jsonl")); } catch { continue; }
    for (const f of fl) {
      const p = path.join(proot, d, f);
      if (app.has(f.slice(0, -6))) continue;
      let s; try { s = fs.lstatSync(p); } catch { continue; }
      if (!s.isFile() || now - s.mtimeMs < DPICK.claudeDays * DAY) continue;
      add("claude", p, { bytes: s.size, done: true }).n++;
    }
  }
  // ② ⑤ 프로젝트의 node_modules·빌드 결과물 — 30일 넘게 안 쓴 프로젝트만 · 쓰는 프로젝트는 「사용 중」 안내
  const inUse = [];
  for (const pr of ctx.projects || []) {
    if (!sameDrive(pr.dir, ctx.drive) || isUnder(pr.dir, path.join(home, ".homebase"))) continue;
    const T = projTargets(pr.dir);
    if (!T.nm && !T.build.length) continue;
    const u = projUse(pr, ctx.busyDirs, now);
    if (u) { inUse.push({ pr, T, u }); continue; }
    if (T.nm) add("nm", T.nm, sizeOf(T.nm, deadline)).n++;
    if (T.build.length) { for (const b of T.build) add("build", b, sizeOf(b, deadline)); kinds.build.n++; }
  }
  for (const x of inUse) { // 크기는 시간이 남을 때만 — 큰 것 3개
    if (Date.now() > deadline) break;
    let bytes = 0; for (const p of [x.T.nm, ...x.T.build].filter(Boolean)) bytes += sizeOf(p, deadline).bytes;
    x.bytes = bytes;
  }
  for (const x of inUse.filter((y) => y.bytes >= (ctx.minGb ?? 0.05) * GB).sort((a, b) => b.bytes - a.bytes).slice(0, DPICK.maxInfoProj)) info.push({ k: "proj", p: path.basename(x.pr.dir).slice(0, 40), gb: r1(x.bytes / GB), u: x.u });
  // ③ 임시 파일 — 맨 위 항목마다 안쪽까지 7일 넘게 안 바뀐 것만(안에 최근 파일이 하나라도 있으면 통째로 건너뜀)
  if (ctx.temp && sameDrive(ctx.temp, ctx.drive)) {
    let ents = []; try { ents = fs.readdirSync(ctx.temp, { withFileTypes: true }); } catch {}
    for (const e of ents) {
      if (Date.now() > deadline) { if (kinds.temp) kinds.temp.a = 1; break; }
      if (e.isSymbolicLink()) continue;
      const p = path.join(ctx.temp, e.name), sz = sizeOf(p, deadline);
      if (!sz.done || now - sz.newest < DPICK.tempDays * DAY || !sz.bytes) continue;
      add("temp", p, sz).n++;
    }
  }
  // ④ 개발 도구 캐시 — 10분 안에 바뀌었으면 설치가 도는 중으로 보고 못 고름
  for (const c of cacheRoots(ctx.localApp)) {
    if (!sameDrive(c, ctx.drive) || !fs.existsSync(c)) continue;
    const sz = sizeOf(c, deadline);
    if (!sz.bytes) continue;
    const K = add("cache", c, sz); K.n++;
    if (now - sz.newest < DPICK.cacheQuietMs) K.u = "busy";
  }
  // ⑥ 휴지통(이 사용자 것만)
  const br = binRoot(ctx.drive, ctx.sid);
  if (br && fs.existsSync(br)) { const sz = sizeOf(br, deadline); let n = 0; try { n = fs.readdirSync(br).filter((f) => /^\$R/i.test(f)).length; } catch {} if (sz.bytes) add("bin", br, sz).n = n; }
  // 다운로드 폴더 — 큰 파일 개수·크기만(고를 수 없음 · PC에서 직접)
  const dl = path.join(home, "Downloads");
  if (sameDrive(dl, ctx.drive)) {
    let c = 0, bytes = 0;
    const look = (d, depth) => { let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of ents) { if (e.isSymbolicLink()) continue; const p = path.join(d, e.name); if (e.isDirectory()) { if (depth < 1) look(p, depth + 1); continue; } try { const s = fs.statSync(p); if (s.size >= DPICK.bigFileMb * 1024 * 1024) { c++; bytes += s.size; } } catch {} } };
    look(dl, 0);
    if (c) info.push({ k: "dl", gb: r1(bytes / GB), c });
  }
  return { kinds, info, done: Date.now() <= deadline };
}

// 폰에 보낼 목록(종류 번호·크기·개수·사용 중 까닭만 — 경로·파일 이름 없음 · 프로젝트 폴더 이름은 「사용 중」 안내에만, 잠긴 상자 안)
export function buildDiskPick(T, { ticket, d, freeGb, totalGb, now = Date.now(), minGb = 0.05 }) {
  const items = [], k = [];
  DKINDS.forEach((kind, i) => {
    const K = T.kinds[kind];
    if (!K || !K.bytes || K.bytes < minGb * GB) return;
    const n = i + 1;
    items.push({ n, k: kind, paths: K.items.map((x) => x.p), bytes: K.bytes, pick: !K.u });
    k.push({ n, k: kind, gb: r1(K.bytes / GB), c: K.n || 0, ...(K.u ? { u: K.u } : {}), ...(K.a ? { a: 1 } : {}) });
  });
  return { ticket, at: now, d, items, view: { v: 1, ticket, d, freeGb: freeGb ?? null, totalGb: totalGb ?? null, k, info: T.info || [] } };
}

// 고른 번호 확인: 같은 목록 · 5분 안 · 고를 수 있는 것만(하나라도 아니면 아무것도 안 함)
export function checkDiskPick(P, pick, now = Date.now()) {
  if (!P || !pick) return { error: "list_stale" };
  if (now - P.at > DPICK.listMs) return { error: "list_stale" };
  if (pick.ticket !== P.ticket) return { error: "list_changed" };
  const got = pick.nums.map((n) => P.items.find((x) => x.n === n));
  if (!got.length || got.some((x) => !x)) return { error: "bad_pick" };
  if (got.some((x) => !x.pick)) return { error: "in_use" };
  return { items: got };
}

// 하루 5번 · 연속 두 번 아무것도 못 하면 그날 멈춤 — rec = { day, n, fails }
export function dpickGate(rec, day) {
  const r = rec && rec.day === day ? rec : { day, n: 0, fails: 0 };
  if (r.fails >= DPICK.failStop) return { ok: false, why: "stopped", rec: r };
  if (r.n >= DPICK.perDay) return { ok: false, why: "day", rec: r };
  return { ok: true, rec: { ...r, n: r.n + 1 } };
}
export function dpickDone(rec, day, any) {
  const r = rec && rec.day === day ? rec : { day, n: 0, fails: 0 };
  return { ...r, fails: any ? 0 : (r.fails || 0) + 1 };
}
// 결과 한 줄(숫자만 — 서버·폰이 읽음): f 되찾은 GB · s 건너뛴 GB
export const dpickResult = (o) => `dpick f=${r1(Math.max(0, o.freed || 0) / GB)} s=${r1(Math.max(0, o.skipped || 0) / GB)}`;

// 한 경로가 정리해도 되는지 다시 확인(목록을 만든 뒤 바뀌었을 수 있어서) — 정해 둔 자리 안 · 연결 아님 · 아직 오래됨
function stillOk(kind, p, ctx, now) {
  let s; try { s = fs.lstatSync(p); } catch { return false; }
  if (s.isSymbolicLink()) return false;
  const home = ctx.home;
  if (kind === "claude") {
    const name = path.basename(p);
    return s.isFile() && /\.jsonl$/.test(name) && isUnder(p, path.join(home, ".claude", "projects")) && path.dirname(path.dirname(p)) === path.join(home, ".claude", "projects") && !SELF_PROJ.test(path.basename(path.dirname(p))) && now - s.mtimeMs >= DPICK.claudeDays * DAY && !new Set(ctx.appCli || []).has(name.slice(0, -6));
  }
  if (kind === "nm" || kind === "build") {
    const dir = path.dirname(p), name = path.basename(p);
    if (!s.isDirectory() || !(kind === "nm" ? name === "node_modules" : BUILD_DIRS.includes(name))) return false;
    const pr = (ctx.projects || []).find((x) => path.resolve(x.dir).toLowerCase() === path.resolve(dir).toLowerCase());
    if (!pr || projUse(pr, ctx.busyDirs, now)) return false;
    const T = projTargets(dir);
    return kind === "nm" ? T.nm === p : T.build.includes(p);
  }
  if (kind === "temp") return !!ctx.temp && isUnder(p, ctx.temp) && path.dirname(p) === path.resolve(ctx.temp);
  if (kind === "cache") return cacheRoots(ctx.localApp).includes(p) && s.isDirectory();
  if (kind === "bin") return p === binRoot(ctx.drive, ctx.sid);
  return false;
}
// 오래된 대화 기록 하나 압축 보관 — 압축본을 다시 풀어 같은지 본 뒤에만 원본을 지움 · 시각은 그대로
function archiveOne(p, ctx) {
  const rel = path.relative(path.join(ctx.home, ".claude", "projects"), p);
  const dest = path.join(ctx.home, ".homebase", "archive", "claude", rel + ".gz"), tmp = dest + ".tmp";
  const st = fs.statSync(p), data = fs.readFileSync(p), gz = zlib.gzipSync(data, { level: 6 });
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(tmp, gz);
  if (!zlib.gunzipSync(fs.readFileSync(tmp)).equals(data)) { try { fs.unlinkSync(tmp); } catch {} throw new Error("verify"); }
  fs.renameSync(tmp, dest);
  fs.utimesSync(dest, st.atime, st.mtime);
  if (fs.statSync(p).mtimeMs !== st.mtimeMs) { fs.unlinkSync(dest); throw new Error("changed"); } // 그사이 다시 쓰였으면 그대로 둠
  fs.unlinkSync(p);
  return data.length - gz.length;
}
// 지우기(휴지통을 거치지 않음) — 남은 크기(쓰는 중이라 못 지운 것)를 돌려줌
function removeAll(p, before) {
  try { fs.rmSync(p, { recursive: true, force: true, maxRetries: 0 }); return 0; } catch {}
  return fs.existsSync(p) ? Math.min(before, sizeOf(p, Date.now() + 15_000).bytes) : 0;
}
function emptyBin(drive) {
  try { execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", `Clear-RecycleBin -DriveLetter ${drive[0]} -Force -ErrorAction SilentlyContinue`], { windowsHide: true, timeout: 60_000, stdio: "ignore" }); } catch {}
}
// 고른 것 정리 — items: [{ k, paths, bytes }] · ctx: findTargets와 같은 값 · 돌려줌: { freed, skipped(바이트), archived(개수), kinds }
export function runDiskPick(items, ctx) {
  const deadline = Date.now() + (ctx.budgetMs || DPICK.runBudgetMs);
  let freed = 0, skipped = 0, archived = 0;
  for (const it of items) {
    for (const p of it.paths || []) {
      const now = Date.now();
      if (now > deadline) { skipped += sizeOf(p, now + 2000).bytes; continue; }
      if (!stillOk(it.k, p, ctx, ctx.now || now)) continue; // 그사이 쓰이기 시작했거나 자리를 벗어난 것은 건드리지 않음(건너뜀으로 안 셈 — 정리 대상이 아니게 됨)
      if (it.k === "claude") {
        try { freed += archiveOne(p, ctx); archived++; } catch { try { skipped += fs.statSync(p).size; } catch {} }
        continue;
      }
      if (it.k === "bin") {
        const before = sizeOf(p, deadline).bytes;
        emptyBin(ctx.drive);
        const after = sizeOf(p, Date.now() + 5000).bytes;
        freed += Math.max(0, before - after); skipped += Math.min(before, after);
        continue;
      }
      if (it.k === "temp") {
        const sz = sizeOf(p, deadline);
        if (!sz.done || (ctx.now || now) - sz.newest < DPICK.tempDays * DAY) continue; // 그사이 바뀌면 그대로
        const left = removeAll(p, sz.bytes);
        freed += sz.bytes - left; skipped += left;
        continue;
      }
      const before = sizeOf(p, deadline).bytes, left = removeAll(p, before);
      freed += before - left; skipped += left;
    }
  }
  return { freed, skipped, archived, kinds: items.map((x) => x.k) };
}

// 압축 보관한 대화 기록 되돌리기(hb disk-restore) — 원래 자리에 같은 이름이 없을 때만 · 돌려줌: { restored, skipped }
export function restoreArchive(home = os.homedir()) {
  const root = path.join(home, ".homebase", "archive", "claude"), proot = path.join(home, ".claude", "projects");
  let restored = 0, skipped = 0;
  const walk = (d) => {
    let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      const p = path.join(d, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) { walk(p); continue; }
      if (!/\.jsonl\.gz$/.test(e.name)) continue;
      const dest = path.join(proot, path.relative(root, p).slice(0, -3));
      if (!isUnder(dest, proot) || fs.existsSync(dest)) { skipped++; continue; }
      try {
        const st = fs.statSync(p), data = zlib.gunzipSync(fs.readFileSync(p));
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.writeFileSync(dest, data); fs.utimesSync(dest, st.atime, st.mtime); fs.unlinkSync(p); restored++;
      } catch { skipped++; }
    }
  };
  walk(root);
  return { restored, skipped };
}
export function archivedCount(home = os.homedir()) {
  let n = 0, bytes = 0;
  const walk = (d) => { let ents = []; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; } for (const e of ents) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.jsonl\.gz$/.test(e.name)) { n++; try { bytes += fs.statSync(p).size; } catch {} } } };
  walk(path.join(home, ".homebase", "archive", "claude"));
  return { n, bytes };
}

// 따로 도는 일꾼에서 돌리기 — fn: "find" | "run"
export function inWorker(fn, args) {
  return new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { dpick: fn, args } });
    w.once("message", (m) => (m && m.error ? reject(new Error(m.error)) : resolve(m)));
    w.once("error", reject);
    w.once("exit", (c) => { if (c) reject(new Error("worker exit " + c)); });
  });
}
if (!isMainThread && workerData && workerData.dpick) {
  try {
    const a = workerData.args || {};
    parentPort.postMessage(workerData.dpick === "find" ? findTargets(a.ctx) : workerData.dpick === "run" ? runDiskPick(a.items, a.ctx) : { error: "fn" });
  } catch (e) { parentPort.postMessage({ error: String(e && e.message || e).slice(0, 120) }); }
}
