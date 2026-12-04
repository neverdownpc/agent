# NeverDownPC — PC 프로그램(에이전트)

[English](README.md) · **한국어**

윈도 PC에 Claude Code나 Codex를 돌려 두고 잤는데, 밤사이 윈도 업데이트·꺼진 앱·사용 한도·끊긴 Remote Control 때문에 멈춰 있어요. 아침에야 알게 되거나, 밖에서 폰으로 봐도 집에 갈 때까지 손을 못 써요.

NeverDownPC는 고칠 수 있는 건 스스로 고치고, 나머지는 폰에서 한 번 눌러 살리게 해요. 원격 명령 창은 없어요 — 폰은 정해 둔 몇 가지 조치만 보낼 수 있어요. **이 저장소는 그중 내 PC에서 도는 부분이에요.**

[![NeverDownPC — 30초 데모](https://i.ytimg.com/vi/loSw9G6qHnU/maxresdefault.jpg)](https://youtu.be/loSw9G6qHnU)

*YouTube 30초 데모(영어). 앱 화면은 실제 폰 앱에 시험 데이터를 넣은 거예요.*

## 써 보기

1. [neverdownpc.com/ko](https://neverdownpc.com/ko/)에서 가입해요 — 베타 동안 무료, 카드 등록 없음.
2. 앱이 PC의 PowerShell에 붙여 넣을 한 줄을 주거나, PC의 Claude·ChatGPT에 건넬 설치 부탁 글을 줘요(무엇을 설치할지 먼저 알려 줘요). 관리자 권한은 필요 없어요.
3. 폰에서 PC가 스스로 해도 되는 「저절로 살리기」 조치를 골라요. Claude 앱이 꺼지면 다시 켜기(ChatGPT만 쓰는 PC는 ChatGPT 앱)는 처음부터 켜져 있고, 나머지는 「예」라고 하기 전까지 꺼져 있어요. 모두 하루 한도가 있어요.

윈도 10·11 · Claude 데스크톱 앱(Code 탭)이나 ChatGPT 데스크톱 앱(Codex) · 1인 개발 · Anthropic·OpenAI와 관계없는 독립 서비스예요.

## 이 저장소에 있는 것

[NeverDownPC](https://neverdownpc.com/ko/)가 내 PC에 설치하는 윈도 프로그램이에요. PC와 그 안의 AI 앱(Claude 데스크톱 앱 · Codex)을 지켜보다가 멈추면 다시 살리고, 폰에서 볼 수 있게 짧은 상태를 NeverDownPC 서버로 보내요.

여기 있는 코드는 **설치할 때 PC에 들어가는 파일 그대로**예요 — 서명된 설치 묶음과 바이트까지 같아요. 내 컴퓨터에서 도는 것을 한 줄도 빠짐없이 읽어 볼 수 있어요.

판: **0.11.25** · 설치 묶음 `20261204T0549`

## 하는 일

- PC 상태(CPU·메모리·전원·온도·디스크·네트워크)와 윈도 사건(잠듦·깨어남·와이파이 끊김·다시 시작·전원 끊김)을 읽어요.
- Claude 데스크톱 앱과 Codex를 지켜봐요: Remote Control이 끊긴 세션 · 놓친 예약 작업 · 사용 한도나 로그인 풀림으로 멈춘 세션.
- 정해 둔 목록 안에서만 살려요(예: Claude 앱 다시 켜기). 폰에서 보내는 원격 조치는 폰 서명이 있어야 하고, PC 다시 시작·NeverDownPC 지우기는 이 PC가 직접 확인하는 패스키(지문·얼굴·PIN)까지 있어야 해요.
- 윈도 사용자 계정 안에서 **관리자 권한 없이** 돌고, [`agent/release-pub.json`](agent/release-pub.json)의 배포 열쇠로 서명된 판으로만 저절로 업데이트돼요.

## 보내는 것 — 그리고 절대 안 보내는 것

보냄: 숫자(CPU·메모리·온도·분…), 사건 종류와 시각, 프로젝트 폴더 **이름**(경로 없이), 세션·예약 작업 상태와 짧은 번호. 세션·예약 작업 제목은 「이름 보이기」를 켰을 때만 보내고, 「서버도 못 읽게 잠그기」를 켜면 이름은 잠가서 내 폰만 열어 볼 수 있어요.

안 보냄: 대화 글, 프롬프트, 파일 이름·내용, 폴더 경로, 와이파이 이름, 비밀번호, 화면·키 입력, 내가 돌리는 프로그램의 이름·경로·명령줄.

내 PC가 마지막으로 보낸 것을 그대로 보려면 PC에서 `hb sent`를 실행하세요. 전체 목록은 [개인정보 처리방침](https://neverdownpc.com/ko/privacy)에 있어요.

## 내 PC에 있는 것과 같은지 확인하기

판마다 커밋 하나와 꼬리표(`v0.11.25`)가 붙어요. 파일마다 SHA-256 값이 서명된 설치 묶음 목록 <https://neverdownpc.com/dl/manifest.json>에 있어요(서명: `manifest.sig`, `agent/release-pub.json` 열쇠의 ECDSA P-256). 그 목록의 사본은 [`release/`](release/)에 있어요.

이 폴더에서 PowerShell로:

```powershell
$m = Get-Content release\manifest.json -Raw | ConvertFrom-Json
$m.files.PSObject.Properties | ForEach-Object { $h = (Get-FileHash -Algorithm SHA256 ("agent\" + $_.Name)).Hash.ToLower(); if ($h -ne $_.Value) { "DIFFERENT: " + $_.Name } }
```

아무것도 안 나오면 모든 파일이 같아요. 설치된 사본은 `%USERPROFILE%\.homebase\app`에 있어요 — 거기서는 `$m = Get-Content $env:USERPROFILE\.homebase\app\manifest.json -Raw | ConvertFrom-Json`로 읽고 `agent\` 앞붙임을 빼고 같은 확인을 하면 돼요.

## 여기 없는 것

NeverDownPC 서버와 폰 앱은 공개하지 않아요. 에이전트는 NeverDownPC 계정이 있어야 쓸모가 있어요.

## 라이선스

PC 프로그램은 [Apache License 2.0](LICENSE)으로 공개해요. NeverDownPC 이름·로고는 그 허락에 **들어가지 않아요** — [TRADEMARK.md](TRADEMARK.md)를 보세요.

## 알려 주기

- **에이전트 버그**: 버그 양식으로 이슈를 열어 주세요(에이전트 판 · 윈도 판 · 증상 · 원하면 `hb sent` 결과).
- **기능 제안·질문**: NeverDownPC 앱 안 「모두의 의견」(<https://neverdownpc.com/app/#t=fb>).
- **보안 문제는 이슈에 쓰지 마세요** — 이 저장소 **Security** 탭의 「Report a vulnerability」로 비공개 제보해 주세요. [SECURITY.md](SECURITY.md)를 보세요.

풀 리퀘스트는 지금은 합치지 않아요. 그 밖의 것은 support@neverdownpc.com으로.
