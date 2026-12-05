# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Homebase watchdog - runs every 5 minutes (scheduled task "Homebase Watchdog", current user, no admin).
# 1) If the agent does not answer twice (20 s apart), start the "Homebase Agent" task again.
# 2) Tell the relay "this PC is on" plus whether the agent answered, so the phone can show
#    "PC is on, only the agent stopped" instead of "PC disconnected".
# Sends no personal data: only true/false values.
$ErrorActionPreference = 'SilentlyContinue'
$dataDir = if ($env:HOMEBASE_DATA) { $env:HOMEBASE_DATA } else { Join-Path $env:USERPROFILE '.homebase' }
$cfg = Get-Content (Join-Path $dataDir 'config.json') -Raw | ConvertFrom-Json
if (-not $cfg) { exit 0 }
function Test-Agent {
  try { $null = Invoke-RestMethod -Uri ('http://127.0.0.1:{0}/health' -f $cfg.port) -TimeoutSec 5; return $true } catch { return $false }
}
$ok = Test-Agent
if (-not $ok) { Start-Sleep -Seconds 20; $ok = Test-Agent }
$restarted = $false
if (-not $ok) {
  Start-ScheduledTask -TaskName 'Homebase Agent'
  $restarted = $true
  Add-Content -Path (Join-Path $dataDir 'watchdog.log') -Value ((Get-Date).ToUniversalTime().ToString('o') + ' agent did not answer - started Homebase Agent task')
}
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
