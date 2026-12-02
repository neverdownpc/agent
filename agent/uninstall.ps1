# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# NeverDownPC uninstall: removes the two scheduled tasks, the program files in %USERPROFILE%\.homebase,
# the Claude helper skill and the Start menu shortcut. Operator keys (relay-cloud.key, relay-vapid.json,
# release-key.json, relay-local.key) are kept if present - they only exist on the operator's PC.
# Run by a person (Start menu "Uninstall NeverdownPC", "hb uninstall") or by the agent after a signed phone request (-Quiet).
# Keep this file ASCII-only.
# -StorePackage <name>: Microsoft Store version - after the clean-up, remove the app package itself (Windows then stops its processes)
param([switch]$Quiet, [string]$StorePackage = '')
$ErrorActionPreference = 'SilentlyContinue'
$hb = Join-Path $env:USERPROFILE '.homebase'
if (-not $Quiet) {
  Write-Output 'This removes NeverDownPC from this PC (tasks, files, Claude skill).'
  $r = Read-Host 'Type y and press Enter to continue'
  if ($r -ne 'y') { Write-Output 'Canceled.'; exit 1 }
}
Start-Sleep -Seconds 3
foreach ($t in 'Homebase Agent', 'Homebase Watchdog', 'Homebase SSD Health', 'Homebase Wake') {
  Stop-ScheduledTask -TaskName $t
  Unregister-ScheduledTask -TaskName $t -Confirm:$false
}
# put Claude's status line back the way it was (only if NeverDownPC "Claude usage" had set it)
$node = Join-Path $hb 'node\node.exe'
$um = Join-Path $hb 'app\usage.mjs'
if ((Test-Path -LiteralPath $node) -and (Test-Path -LiteralPath $um)) { & $node $um --off }
# stop the agent and its helper processes that run from the NeverDownPC folder
Get-CimInstance Win32_Process | Where-Object { $_.ProcessId -ne $PID -and (($_.ExecutablePath -like ($hb + '\*')) -or ($_.CommandLine -like ('*' + $hb + '\app\*') -and $_.CommandLine -notlike '*uninstall.ps1*')) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
Start-Sleep -Seconds 1
$keep = @('relay-cloud.key', 'relay-vapid.json', 'release-key.json', 'relay-local.key')
Get-ChildItem -LiteralPath $hb -Force | Where-Object { $keep -notcontains $_.Name } | Remove-Item -Recurse -Force
if (-not (Get-ChildItem -LiteralPath $hb -Force)) { Remove-Item -LiteralPath $hb -Force }
Remove-Item -LiteralPath (Join-Path $env:USERPROFILE '.claude\skills\homebase') -Recurse -Force
Remove-Item -LiteralPath (Join-Path $env:USERPROFILE '.codex\skills\neverdownpc') -Recurse -Force
Remove-Item -LiteralPath (Join-Path $env:APPDATA 'Microsoft\Windows\Start Menu\Programs\Uninstall NeverdownPC.lnk') -Force
Write-Output 'NeverDownPC was removed from this PC.'
if ($StorePackage -match '^[A-Za-z0-9.-]+$') { Get-AppxPackage -Name $StorePackage | Remove-AppxPackage }
if (-not $Quiet) { Start-Sleep -Seconds 3 }
