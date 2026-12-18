# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Homebase watchdog - runs every 5 minutes (scheduled task "Homebase Watchdog", current user, no admin).
# 1) If the agent does not answer (three tries, 20 s apart), start the "Homebase Agent" task again -
#    but only when no agent process of this folder is running. A slow agent (busy PC, low memory) is left alone:
#    two agents with the same link key make the relay pause this PC as a copied key.
#    Just after the PC wakes up (the last watchdog run is more than 11 minutes ago) it waits longer before asking again.
#    If the agent process runs but has not answered for 3 runs in a row (not right after waking), it is stopped and started again.
#    Same rules as watchdogStep in single.mjs (store watchdog.mjs).
# 2) Tell the relay "this PC is on" plus whether the agent answered, so the phone can show
#    "PC is on, only the agent stopped" instead of "PC disconnected".
# Sends no personal data: only true/false values.
# HOMEBASE_WD_DRY=1 (tests): write what it would do to watchdog.log, start and stop nothing. HOMEBASE_WD_FAST=1: short waits.
$ErrorActionPreference = 'SilentlyContinue'
$dataDir = if ($env:HOMEBASE_DATA) { $env:HOMEBASE_DATA } else { Join-Path $env:USERPROFILE '.homebase' }
$cfg = Get-Content (Join-Path $dataDir 'config.json') -Raw | ConvertFrom-Json
if (-not $cfg) { exit 0 }
$dry = ($env:HOMEBASE_WD_DRY -eq '1')
$fast = ($env:HOMEBASE_WD_FAST -eq '1')
$pfx = if ($dry) { '(dry) ' } else { '' }
$logF = Join-Path $dataDir 'watchdog.log'
function Write-WdLog([string]$m) { Add-Content -Path $logF -Value ((Get-Date).ToUniversalTime().ToString('o') + ' ' + $pfx + $m) }
$port = if ($cfg.port) { $cfg.port } else { 47800 }
function Test-Agent {
  try { $null = Invoke-RestMethod -Uri ('http://127.0.0.1:{0}/health' -f $port) -TimeoutSec $(if ($fast) { 2 } else { 8 }); return $true } catch { return $false }
}
# last run and "running but not answering" count
$stateF = Join-Path $dataDir 'watchdog-state.json'
$st = $null
try { $st = Get-Content $stateF -Raw | ConvertFrom-Json } catch {}
$strikes = 0
if ($st -and $st.strikes) { $strikes = [int]$st.strikes }
$woke = $false
if ($st -and $st.last) {
  try { $gap = ((Get-Date).ToUniversalTime() - ([datetime]::Parse([string]$st.last)).ToUniversalTime()).TotalMinutes; if ($gap -gt 11) { $woke = $true } } catch {}
}
$nowIso = (Get-Date).ToUniversalTime().ToString('o')
$ok = Test-Agent
if (-not $ok) {
  if ($woke) { Write-WdLog 'PC just woke (last watchdog run over 11 minutes ago) - waiting longer before asking the agent again' }
  Start-Sleep -Seconds $(if ($fast) { 1 } elseif ($woke) { 45 } else { 20 })
  $ok = Test-Agent
}
if (-not $ok) { Start-Sleep -Seconds $(if ($fast) { 1 } else { 20 }); $ok = Test-Agent }
$restarted = $false
if ($ok) { $strikes = 0 }
else {
  # is an agent of this folder still running? (own processes only - no admin needed)
  $procAlive = $null; $agentPids = @()
  try {
    $me = (Join-Path $PSScriptRoot 'agent.mjs').ToLowerInvariant()
    $agentPids = @(Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction Stop | Where-Object { $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($me) } | ForEach-Object { $_.ProcessId })
    $procAlive = ($agentPids.Count -gt 0)
  } catch { $procAlive = $null }
  if ($procAlive -ne $true) {
    $strikes = 0
    if (-not $dry) { Start-ScheduledTask -TaskName 'Homebase Agent' }
    $restarted = $true
    Write-WdLog 'started Homebase Agent task (agent did not answer and no agent process was running)'
  } else {
    $strikes = $strikes + 1
    if ((-not $woke) -and $strikes -ge 3) {
      $strikes = 0
      if (-not $dry) { foreach ($p in $agentPids) { Stop-Process -Id $p -Force }; Start-Sleep -Seconds 2 }
      Write-WdLog ('stopped the agent that did not answer for 3 runs in a row (pid ' + ($agentPids -join ',') + ')')
      if (-not $dry) { Start-ScheduledTask -TaskName 'Homebase Agent' }
      $restarted = $true
      Write-WdLog 'started Homebase Agent task'
    } else {
      Write-WdLog ('agent did not answer, but its process is running (' + $strikes + '/3' + $(if ($woke) { ', just woke' } else { '' }) + ') - not starting a second copy')
    }
  }
}
try { Set-Content -Path $stateF -Value (@{ last = $nowIso; strikes = $strikes } | ConvertTo-Json -Compress) } catch {}
# 3) The agent answers, but has heard nothing back from the relay for a while (a send that never finished).
#    Only if the relay answers from here (so the internet works) ask the agent to restart itself.
#    The agent checks again and allows it 3 times a day; a paused or unlinked PC is never restarted.
if ($ok -and $cfg.token -and $cfg.relay -and $cfg.relay.url) {
  $hdr = @{ authorization = ('Bearer ' + [string]$cfg.token) }
  $stale = $false
  try { $stale = [bool]((Invoke-RestMethod -Uri ('http://127.0.0.1:{0}/api/relay-stale' -f $cfg.port) -Headers $hdr -TimeoutSec 5).stale) } catch {}
  if ($stale) {
    $net = $false
    try { $null = Invoke-RestMethod -Uri ($cfg.relay.url.TrimEnd('/') + '/health') -TimeoutSec 10; $net = $true } catch {}
    if ($net) {
      try {
        $rr = Invoke-RestMethod -Method Post -Uri ('http://127.0.0.1:{0}/api/relay-restart' -f $cfg.port) -Headers $hdr -TimeoutSec 5
        if ($rr.restarting) {
          $ok = $false; $restarted = $true
          Add-Content -Path (Join-Path $dataDir 'watchdog.log') -Value ((Get-Date).ToUniversalTime().ToString('o') + ' agent answered but sent nothing to the relay - asked it to restart')
        }
      } catch {}
    }
  }
}
# relay link key: plain (old) or wrapped with Windows DPAPI for this Windows user (deviceTokenDp) - unwrap in memory only
$devTok = $null
if ($cfg.relay) {
  if ($cfg.relay.deviceToken) { $devTok = [string]$cfg.relay.deviceToken }
  elseif ($cfg.relay.deviceTokenDp) {
    try {
      Add-Type -AssemblyName System.Security
      $dpb = [Convert]::FromBase64String([string]$cfg.relay.deviceTokenDp)
      $dpe = [Text.Encoding]::UTF8.GetBytes('NeverDownPC|relay|v1')
      $devTok = [Text.Encoding]::UTF8.GetString([Security.Cryptography.ProtectedData]::Unprotect($dpb, $dpe, [Security.Cryptography.DataProtectionScope]::CurrentUser))
    } catch { $devTok = $null }
  }
}
if ($cfg.relay -and $cfg.relay.url -and $devTok) {
  $body = @{ agentOk = $ok; restarted = $restarted } | ConvertTo-Json -Compress
  try {
    Invoke-RestMethod -Method Post -Uri ($cfg.relay.url.TrimEnd('/') + '/v1/watchdog') -Headers @{ authorization = ('Bearer ' + $devTok) } -ContentType 'application/json' -Body $body -TimeoutSec 10 | Out-Null
  } catch {}
}
