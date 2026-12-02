// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 CL (씨엘). NeverDownPC 이름·로고는 이 허락에 들어가지 않아요 — TRADEMARK.md
// 폰을 연결할 6자리 코드를 냅니다(10분 동안 한 번). 폰의 홈베이스 화면에서 이 숫자를 넣으면 됩니다.
// 코드는 이 PC의 홈베이스 에이전트를 거쳐서 냅니다 — 에이전트가 「이 PC가 낸 코드」를 기억해야
// 그 폰의 원격 조치 열쇠를 믿을 수 있기 때문입니다(에이전트가 꺼져 있으면 코드를 낼 수 없음).
// 사용: node agent/phone-code.mjs
import { K } from "./i18n.mjs";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const DATA = process.env.HOMEBASE_DATA || path.join(os.homedir(), ".homebase");
const cfg = JSON.parse(fs.readFileSync(path.join(DATA, "config.json"), "utf8"));
if (!cfg.relay?.url || !(cfg.relay?.deviceToken || cfg.relay?.deviceTokenDp)) { console.error(K("이 PC가 아직 중계 서버에 등록되지 않았습니다(agent/pair.mjs 먼저).", "This PC isn't registered with the relay yet (run agent/pair.mjs first).")); process.exit(2); }
let j;
try {
  const r = await fetch(`http://127.0.0.1:${cfg.port}/api/phone-code`, { method: "POST", headers: { authorization: `Bearer ${cfg.token}` }, signal: AbortSignal.timeout(20_000) });
  j = await r.json();
} catch { console.error(K("NeverDownPC 에이전트가 응답하지 않습니다(꺼져 있거나 다시 켜지는 중 — 잠시 뒤 다시).", "The NeverDownPC agent isn't responding (off or restarting — try again shortly).")); process.exit(1); }
if (!j.shown) { console.error(K("코드를 내지 못했습니다:", "Couldn't create a code:"), j.error || "?"); process.exit(1); }
console.log(K(`PC 화면에 폰 연결 코드 창을 띄웠어요(숫자는 여기 찍지 않아요). 10분 안에 한 번, 주소 ${j.url}`, `Showed the phone link code on this PC's screen (not printed here). Works once within 10 minutes — ${j.url}`));
