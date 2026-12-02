// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 방금 보낸 것 보기 — hb sent
// · 에이전트가 /v1/heartbeat로 보낸 마지막 본문(잠근 그대로의 글자)을 메모리에만 들고 있음 — 파일·기록(agent.log)에 안 씀
// · 127.0.0.1 창구 GET /api/sent(열쇠 필요)로 hb에 줌 → hb가 보안 값을 가리고, 경로 모양 글자를 실제로 세어 보여 줌
// · 서버로 새로 보내는 것 없음 · PC 밖으로 나가는 것도 안 바뀜. Node 내장만.
import crypto from "node:crypto";

// ── 마지막 본문(메모리에만) ──
export function createSentStore() {
  let last = null;
  return {
    record(body, now = Date.now()) {
      if (typeof body !== "string") return;
      last = { at: new Date(now).toISOString(), bytes: Buffer.byteLength(body, "utf8"), body };
    },
    get: () => last,
  };
}

// 127.0.0.1 창구 열쇠 확인 — agent.mjs authed()가 씀(시험도 같은 함수로)
export function localAuthOk(header, token) {
  if (typeof token !== "string" || !token) return false;
  const h = String(header || ""), t = h.startsWith("Bearer ") ? h.slice(7) : "";
  const a = Buffer.from(t), b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// /api/sent 응답 — 본문은 보낸 글자 그대로. 연결 열쇠(원래 머리글에만)가 혹시 본문에 있으면 그 자리만 가리고 표시
export function sentView(last, secrets = []) {
  if (!last) return { none: true };
  let body = last.body, hit = false;
  for (const s of secrets) if (typeof s === "string" && s.length >= 8 && body.includes(s)) { body = body.split(s).join("(hidden)"); hit = true; }
  return { at: last.at, bytes: last.bytes, body, ...(hit ? { tokenInBody: true } : {}) };
}

// ── 가리기 ──
// 칸 이름(낱말로 쪼갬: phoneKeyFps → phone·Key·Fps)에 이 말이 있으면 그 안의 글자는 가림 — 단 이름이 딱 "key"인 칸(점검 항목 이름 sleep_ac 등)은 이름표라 그대로
const SENS_WORD = /^(d?keys?|tokens?|secrets?|sigs?|signatures?|signed|wraps?|wrapped|chain|nonce|epk|passwords?|passwd|credentials?|creds?|cookies?|authorization|bearer|private)$/i;
const words = (k) => String(k).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean);
export const sensitiveName = (k) => k !== "key" && words(k).some((w) => SENS_WORD.test(w));
// 가린 칸 안에서도 보여 주는 짧은 이름표(폰 번호·이유 코드) — 열쇠 모양이 아니고 24자 이하일 때만
const SAFE_LEAF = new Set(["id", "why", "state", "kind"]);
// 상자 모양(AES-GCM {n, c} — 이름 상자·감싼 열쇠·이어 가는 값)의 이 칸들은 가림
const BOX_KEYS = new Set(["n", "c", "epk", "fp"]);
const isTag = (s) => typeof s === "string" && /^nd\.[0-9a-f]{16}$/.test(s); // 잠금 표식 — 서버가 보는 그대로라 보여 줌
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ID_PREFIX = /^(local|cse|session|sess|task|toolu|msg|cmd|evt|req)_/i; // 세션 번호 등(보내기로 승인된 번호 — 열쇠 아님)
const mixed = (s) => /\d/.test(s) && /[A-Z]/.test(s) && /[a-z]/.test(s);
// 열쇠·토큰 모양: 32자 넘는 hex · 대소문자·숫자가 섞인 32자 넘는 base64/base64url · JWT · Bearer · PEM
export function keyShaped(s) {
  if (typeof s !== "string" || isTag(s)) return false;
  if (/^Bearer\s/i.test(s) || /-----BEGIN [A-Z ]*KEY-----/.test(s) || /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]*/.test(s)) return true;
  if (s.length < 32 || UUID.test(s) || ID_PREFIX.test(s)) return false;
  if (/^[0-9a-f]{32,}$/i.test(s)) return true;
  if (/^[A-Za-z0-9+/_-]{32,}={0,2}$/.test(s)) return mixed(s);
  // 글 속에 박힌 긴 열쇠 모양(40자↑)
  for (const m of s.match(/[A-Za-z0-9+/_-]{40,}/g) || []) if (!UUID.test(m) && !ID_PREFIX.test(m) && (/^[0-9a-f]+$/i.test(m) || mixed(m))) return true;
  return false;
}

// ── 경로·파일 이름 모양 세기(칸 이름까지 모두 훑음) ──
const PATH_RES = [
  /[A-Za-z]:[\\/]/, // C:\ · C:/
  /\\/, // 역슬래시(윈도 경로·\\서버\공유)
  /(^|[^\w.])\/(Users|home|mnt|var|tmp|etc|opt|root|private|Volumes|usr|srv|data)\//i,
  /(^|[\s"'(=])~[\\/]/,
  /%[A-Za-z_]+%[\\/]?/, // %USERPROFILE% 같은 것
];
const FILE_RE = /[\w\-가-힣)\]]\.(exe|dll|sys|bat|cmd|ps1|psm1|vbs|sh|js|mjs|cjs|ts|tsx|py|rb|go|rs|java|cs|cpp|json|jsonl|ya?ml|toml|ini|cfg|conf|env|log|txt|md|csv|tsv|xml|html?|css|docx?|xlsx?|pptx?|hwpx?|pdf|png|jpe?g|gif|webp|svg|bmp|zip|7z|rar|tar|gz|mp3|mp4|mov|wav|pem|pfx|crt|db|sqlite|lnk)\b/i;
export const pathLike = (s) => typeof s === "string" && (PATH_RES.some((r) => r.test(s)) || FILE_RE.test(s));
// 폴더 없는 프로그램 이름(예: codex.exe · winlogon.exe — 다른 AI 앱 켜짐 · 윈도 다시 시작 요청한 프로그램): 경로·파일 이름과 따로 세어 그대로 알려요(2026-11-27 실제 PC에서 확인)
export const progName = (s) => typeof s === "string" && /^[\w .()-]{1,60}\.exe$/i.test(s) && !PATH_RES.some((r) => r.test(s));

// 본문(글자) → { obj: 가린 사본, hidden: 가린 개수, paths: 경로 모양이 있던 자리 목록 } · JSON이 아니면 null
export function inspectSent(bodyStr, { secrets = [], mark = "(hidden)" } = {}) {
  let obj; try { obj = JSON.parse(bodyStr); } catch { return null; }
  const sec = secrets.filter((x) => typeof x === "string" && x.length >= 8);
  const isSecret = (s) => sec.some((x) => s.includes(x)) || s.includes("(hidden)"); // "(hidden)" = 에이전트가 본문 속 연결 열쇠를 가린 자리
  let hidden = 0;
  const paths = [], progs = [];
  const walk = (v, where, sens, leafKey) => {
    if (typeof v === "string") {
      if (progName(v)) progs.push(where + " = " + v); else if (pathLike(v)) paths.push(where);
      const safe = SAFE_LEAF.has(leafKey) && v.length <= 24 && !keyShaped(v) && !isSecret(v);
      if ((sens && !safe) || keyShaped(v) || isSecret(v)) { hidden++; return mark; }
      return v;
    }
    if (Array.isArray(v)) return v.map((x, i) => walk(x, `${where}[${i}]`, sens, leafKey));
    if (v && typeof v === "object") {
      const box = typeof v.c === "string" && typeof v.n === "string";
      const out = {};
      let kn = 0;
      for (const [k, x] of Object.entries(v)) {
        let nk = k;
        if (keyShaped(k) || isSecret(k)) { nk = `${mark}#${++kn}`; hidden++; }
        const at = where ? `${where}.${nk}` : nk;
        if (pathLike(k)) paths.push(at + " (#)"); // 칸 이름 자체가 경로 모양
        out[nk] = walk(x, at, sens || sensitiveName(k) || (box && BOX_KEYS.has(k)) || (!where && k === "names"), k); // names: 잠금 켠 PC의 이름 상자(암호문)
      }
      return out;
    }
    return v;
  };
  return { obj: walk(obj, "", false, ""), hidden, paths, progs };
}

// ── 글(ko·en·ja) ──
const TX = {
  ko: {
    mark: "(가림)", none: "아직 보낸 게 없어요 — 에이전트가 켜진 뒤 첫 소식(1분 안)을 보낸 다음 다시 해 보세요.",
    old: "에이전트가 옛 판이라 이 기능이 아직 없어요 — hb update 뒤 다시 해 보세요.",
    bad: "보낸 본문을 읽지 못했어요(JSON이 아님) — 그대로 찍지 않아요.",
    clean: "대화 글자 · 파일 이름 · 폴더 경로는 없어요 — 경로 모양 글자 0개",
    dirty: (n) => `경로·파일 이름 모양 글자 ${n}개가 있어요 — 아래 자리에서 확인해 보세요`,
    at: (t, ago, b) => `보낸 시각: ${t} (${ago} 전) · 크기: ${b.toLocaleString("en-US")}바이트`,
    sec: (s) => `${s}초`, min: (m) => `${m}분`,
    hidden: (n) => `가린 값 ${n}개 — 복제 알아채기 값 · 감싼 열쇠 · 열쇠 모양 값(보안 값이라 화면에도 안 찍어요)`,
    token: "연결 열쇠가 본문에 있었어요 — 가렸어요(원래 머리글로만 가야 해요)", tokenOk: "연결 열쇠: 본문에 없음(머리글로만 가요)",
    sealOn: "이름 잠금: 켜짐 — 이름은 nd. 표식과 잠긴 상자로만 가요", sealOff: "이름 잠금: 꺼짐 — 이름이 글자 그대로 가요(폰 앱 설정에서 켤 수 있어요)",
    nothingNew: "이건 PC 안에서 다시 보여 주기만 해요 — 서버로 새로 보내는 건 없어요.",
    progs: (n) => `프로그램 이름 ${n}개 — 폴더 경로 없이 이름만(다른 AI 앱 켜짐 · 윈도 다시 시작을 요청한 프로그램 등):`,
    fields: "칸 목록:", items: (n) => ` (${n}개)`, full: "전체 내용(보낸 그대로 · 보안 값만 가림):", more: (n) => `… 그 밖 ${n}곳`,
  },
  en: {
    mark: "(hidden)", none: "Nothing sent yet — try again after the agent sends its first report (within a minute of starting).",
    old: "The agent is an older version without this — run hb update, then try again.",
    bad: "Couldn't read the sent body (not JSON) — not printing it.",
    clean: "No chat text, file names or folder paths — 0 path-like strings",
    dirty: (n) => `${n} path- or file-name-like strings found — check the places below`,
    at: (t, ago, b) => `Sent: ${t} (${ago} ago) · Size: ${b.toLocaleString("en-US")} bytes`,
    sec: (s) => `${s}s`, min: (m) => `${m} min`,
    hidden: (n) => `${n} values hidden — clone-check values · wrapped keys · key-shaped values (security values are never printed)`,
    token: "The connection key was in the body — hidden (it should only go in the header)", tokenOk: "Connection key: not in the body (header only)",
    sealOn: "Name sealing: on — names go only as nd. tags and sealed boxes", sealOff: "Name sealing: off — names go as plain text (you can turn it on in the phone app settings)",
    nothingNew: "This only shows it again on this PC — nothing new is sent to the server.",
    progs: (n) => `${n} program names — names only, no folder paths (other AI apps running · the program that asked Windows to restart, etc.):`,
    fields: "Fields:", items: (n) => ` (${n})`, full: "Full content (exactly as sent · only security values hidden):", more: (n) => `… ${n} more`,
  },
  ja: {
    mark: "(非表示)", none: "まだ何も送っていません — エージェントが起動して最初の報告(1分以内)を送ってから、もう一度試してください。",
    old: "エージェントが古いバージョンのため、この機能はまだありません — hb update のあと、もう一度試してください。",
    bad: "送った本文を読めませんでした(JSON ではありません) — そのままは表示しません。",
    clean: "会話の文字 · ファイル名 · フォルダーのパスはありません — パスのような文字 0個",
    dirty: (n) => `パス・ファイル名のような文字が ${n}個あります — 下の場所で確認してください`,
    at: (t, ago, b) => `送信時刻: ${t} (${ago}前) · サイズ: ${b.toLocaleString("en-US")}バイト`,
    sec: (s) => `${s}秒`, min: (m) => `${m}分`,
    hidden: (n) => `非表示にした値 ${n}個 — 複製検知の値 · 包んだ鍵 · 鍵の形の値(セキュリティの値なので画面にも出しません)`,
    token: "接続キーが本文にありました — 非表示にしました(本来はヘッダーだけで送ります)", tokenOk: "接続キー: 本文になし(ヘッダーだけで送ります)",
    sealOn: "名前のロック: オン — 名前は nd. タグとロックした箱だけで送ります", sealOff: "名前のロック: オフ — 名前はそのままの文字で送ります(スマホアプリの設定でオンにできます)",
    nothingNew: "これはPC内でもう一度見せるだけです — サーバーに新しく送るものはありません。",
    progs: (n) => `プログラム名 ${n}個 — フォルダーのパスなしで名前だけ(ほかのAIアプリの起動 · Windows に再起動を求めたプログラムなど):`,
    fields: "項目一覧:", items: (n) => ` (${n}個)`, full: "全体の内容(送ったまま · セキュリティの値だけ非表示):", more: (n) => `… ほか ${n}か所`,
  },
};
export const sentText = (lang) => TX[lang] || TX.en;

const p2 = (n) => String(n).padStart(2, "0");
const localTime = (iso) => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}` : String(iso); };

// /api/sent 응답 → 찍을 줄들(맨 위 한 줄 요약)
export function formatSent(resp, { lang = "en", secrets = [], now = Date.now() } = {}) {
  const T = sentText(lang);
  if (!resp || resp.old) return [T.old];
  if (resp.none || typeof resp.body !== "string") return [T.none];
  const r = inspectSent(resp.body, { secrets, mark: T.mark });
  if (!r) return [T.bad];
  const out = [];
  out.push(r.paths.length ? T.dirty(r.paths.length) : T.clean);
  for (const p of r.paths.slice(0, 10)) out.push("  - " + p);
  if (r.paths.length > 10) out.push("  " + T.more(r.paths.length - 10));
  if (r.progs.length) { out.push(T.progs(r.progs.length)); for (const p of r.progs.slice(0, 10)) out.push("  - " + p); if (r.progs.length > 10) out.push("  " + T.more(r.progs.length - 10)); }
  const s = Math.max(0, Math.round((now - Date.parse(resp.at)) / 1000));
  out.push(T.at(localTime(resp.at), s < 120 ? T.sec(s) : T.min(Math.round(s / 60)), Number(resp.bytes) || 0));
  out.push(T.hidden(r.hidden));
  out.push(resp.tokenInBody ? T.token : T.tokenOk);
  const o = r.obj && typeof r.obj === "object" ? r.obj : {};
  if (o.status && o.status.prefs && typeof o.status.prefs.seal === "boolean") out.push(o.status.prefs.seal ? T.sealOn : T.sealOff);
  out.push(T.nothingNew);
  out.push("");
  out.push(T.fields);
  for (const [k, v] of Object.entries(o)) {
    out.push(`- ${k}${Array.isArray(v) ? T.items(v.length) : ""}`);
    if ((k === "status" || k === "agents") && v && typeof v === "object" && !Array.isArray(v)) out.push("    " + Object.keys(v).join(", "));
  }
  out.push("");
  out.push(T.full);
  out.push(JSON.stringify(r.obj, null, 2));
  return out;
}
