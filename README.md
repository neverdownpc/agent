# NeverDownPC — PC agent

**English** · [한국어](README.ko.md)

You leave Claude Code or Codex working on your Windows PC. Overnight a Windows update, a closed app, a usage limit or a dropped Remote Control session stops it — and you find out in the morning, or on your phone with no way back in until you're home.

NeverDownPC fixes what it can on its own and lets you rescue the rest with one tap on your phone. No remote shell: your phone can only send a short, fixed list of actions. **This repository is the part that runs on your PC.**

[![NeverDownPC — 30-second demo](https://i.ytimg.com/vi/loSw9G6qHnU/maxresdefault.jpg)](https://youtu.be/loSw9G6qHnU)

*30-second demo on YouTube. The app screens are the real phone app showing test data.*

## Try it

1. Sign up at [neverdownpc.com](https://neverdownpc.com) — free during beta, no card.
2. The app gives you one line to paste into PowerShell on the PC, or a message to hand to Claude or ChatGPT on the PC (it tells you what it will install first). No administrator rights.
3. From your phone, choose which auto-rescue actions the PC may take on its own. Restarting the Claude app when it closes (or the ChatGPT app, on a PC that only uses ChatGPT) is on by default; the other actions stay off until you say yes, and each has a daily limit.

Windows 10/11 · Claude desktop app (Code tab) and/or ChatGPT desktop app (Codex) · built by one developer · not affiliated with Anthropic or OpenAI.

## What's in this repository

This is the Windows program that [NeverDownPC](https://neverdownpc.com) installs on your PC. It watches the PC and the AI apps running on it (Claude desktop app, Codex), brings them back when they stop, and sends a small status report to the NeverDownPC server so your phone can show it.

The code here is **exactly the files the installer puts on your PC** — the same bytes as the signed install bundle. You can read every line of what runs on your computer.

Version: **0.11.30** · install bundle `20261204T0750`

## What it does

- Reads PC status (CPU, memory, power, temperature, disk, network) and Windows events (sleep, wake, Wi-Fi drop, restart, power loss).
- Watches the Claude desktop app and Codex: sessions that dropped Remote Control, missed scheduled tasks, sessions stopped by a usage limit or a login expiry.
- Restores what it can, only from a fixed list (for example relaunching the Claude app). Remote actions from your phone need your phone's signature; restarting the PC or removing NeverDownPC also needs a passkey check that this PC verifies itself.
- Runs inside your Windows account **without administrator rights**, and updates itself only to versions signed with the release key in [`agent/release-pub.json`](agent/release-pub.json).

## What it sends — and what it never sends

Sent: numbers (CPU, memory, temperatures, minutes…), event kinds and times, project folder **names** (no paths), session and scheduled-task states and short IDs. Session and task titles are sent only if you turn on "Show names", and with "Lock so even the server can't read" on, names are encrypted so only your phone can open them.

Never sent: conversation text, prompts, file names or contents, folder paths, Wi-Fi network names, passwords, screen contents or keystrokes, names, paths or command lines of the programs you run.

To see exactly what your PC sent last, run `hb sent` on the PC. The full list is in the [privacy policy](https://neverdownpc.com/privacy).

## Check that this matches what's on your PC

Every version is one commit with a tag (`v0.11.30`). Each file's SHA-256 is listed in the signed bundle list at <https://neverdownpc.com/dl/manifest.json> (signature: `manifest.sig`, ECDSA P-256 with the key in `agent/release-pub.json`). A copy of that list is in [`release/`](release/).

In PowerShell, from this folder:

```powershell
$m = Get-Content release\manifest.json -Raw | ConvertFrom-Json
$m.files.PSObject.Properties | ForEach-Object { $h = (Get-FileHash -Algorithm SHA256 ("agent\" + $_.Name)).Hash.ToLower(); if ($h -ne $_.Value) { "DIFFERENT: " + $_.Name } }
```

No output means every file matches. The installed copy lives in `%USERPROFILE%\.homebase\app` — run the same check there with `$m = Get-Content $env:USERPROFILE\.homebase\app\manifest.json -Raw | ConvertFrom-Json` and the `agent\` prefix removed.

## What's not here

The NeverDownPC server and the phone app are not open source. The agent needs a NeverDownPC account to be useful.

## License

The PC agent is licensed under the [Apache License 2.0](LICENSE). The NeverDownPC name and logo are **not** covered by that license — see [TRADEMARK.md](TRADEMARK.md).

## Reporting

- **Bugs in the agent**: open an issue with the bug template (agent version · Windows version · what happened · optionally `hb sent` output).
- **Ideas and questions**: "Community feedback" in the NeverDownPC app (<https://neverdownpc.com/app/#t=fb>).
- **Security problems: don't put them in an issue** — report them privately in this repository's **Security** tab ("Report a vulnerability"). See [SECURITY.md](SECURITY.md).

Pull requests aren't merged for now. Anything else: support@neverdownpc.com.
