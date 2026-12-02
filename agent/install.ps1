# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
param([string]$Node = '', [switch]$Migrate)
# Registers the Homebase agent to start at logon (current user, no admin).
# Also starts it now. ASCII-only (Windows PowerShell 5.1).
# No VBScript (Windows turns VBScript off by default from about 2027): the tasks run their program through
# "conhost.exe --headless", which gives it a console with no window - no flash, no admin, built into Windows 10 1809+.
# -Migrate: only if the tasks still use the old wscript.exe + .vbs launchers, register them again the new way
# (the agent runs this once after each start; it does not start or stop anything).
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$conhost = Join-Path $env:SystemRoot 'System32\conhost.exe'
$build = [Environment]::OSVersion.Version.Build
# the old launchers are not needed any more - removed only when no Homebase task still points at them
# (the wake task is registered again by the agent itself, right after it starts)
function Remove-OldLaunchers {
  $still = Get-ScheduledTask -TaskName 'Homebase*' -ErrorAction SilentlyContinue | Where-Object { $_.Actions | Where-Object { $_.Execute -like '*wscript*' } }
  if (-not $still) { foreach ($f in 'start-hidden.vbs', 'watchdog-hidden.vbs', 'wake-noop.vbs') { Remove-Item -LiteralPath (Join-Path $here $f) -Force -ErrorAction SilentlyContinue } }
}
if ($Migrate) {
  $old = @('Homebase Agent', 'Homebase Watchdog') | ForEach-Object { Get-ScheduledTask -TaskName $_ -ErrorAction SilentlyContinue } | Where-Object { $_ -and ($_.Actions | Where-Object { $_.Execute -like '*wscript*' }) }
  if (-not $old) { Remove-OldLaunchers; 'migrate: nothing to do'; exit 0 }
  if ($build -lt 17763 -or -not (Test-Path -LiteralPath $conhost)) { 'migrate: skipped (Windows build ' + $build + ' has no conhost --headless)'; exit 0 }
} elseif ($build -lt 17763 -or -not (Test-Path -LiteralPath $conhost)) { throw ('Windows 10 version 1809 or newer is needed (this PC: build ' + $build + ').') }
if (-not $Node) {
  $c = Get-Command node.exe -ErrorAction SilentlyContinue
  if ($c) { $Node = $c.Source } elseif (Test-Path "$env:USERPROFILE\tools\node\node.exe") { $Node = "$env:USERPROFILE\tools\node\node.exe" } else { throw 'node.exe not found. Pass -Node <path>.' }
}
# The task keeps running while the agent runs, so "Parallel" lets the self-restart and the watchdog start a new
# copy next to the old one (the new copy waits for the port, as before).
$action = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless "{0}" "{1}"' -f $Node, (Join-Path $here 'agent.mjs'))
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1) -StartWhenAvailable -MultipleInstances Parallel
Register-ScheduledTask -TaskName 'Homebase Agent' -Action $action -Trigger $trigger -Settings $settings -Description 'Homebase: home PC status for remote AI work' -Force | Out-Null
if (-not $Migrate) {
  $running = $false
  try { $null = Invoke-RestMethod -Uri 'http://127.0.0.1:47800/health' -TimeoutSec 2; $running = $true } catch {}
  if (-not $running) { Start-ScheduledTask -TaskName 'Homebase Agent' }
}
# Watchdog: every 5 minutes, restart the agent if it stopped and tell the relay the PC is on.
$waction = New-ScheduledTaskAction -Execute $conhost -Argument ('--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -File "{0}"' -f (Join-Path $here 'watchdog.ps1'))
$wtrigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 5)
$wsettings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 2) -StartWhenAvailable -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName 'Homebase Watchdog' -Action $waction -Trigger $wtrigger -Settings $wsettings -Description 'Homebase: restart the agent if it stopped' -Force | Out-Null
Remove-OldLaunchers
if ($Migrate) { 'migrated: Homebase Agent + Homebase Watchdog now start through conhost --headless (no VBScript)' }
else { 'installed: Homebase Agent (at logon) + Homebase Watchdog (every 5 min)' }
