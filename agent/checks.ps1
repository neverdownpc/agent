# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Homebase PC checklist - read-only. Prints one JSON object.
# No passwords, no Wi-Fi names, no file names. Only on/off values and timeouts.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$o = [ordered]@{}

function Get-AcSeconds($sub, $setting) {
  $lines = powercfg /q SCHEME_CURRENT $sub $setting | Where-Object { $_ -match ':\s*0x[0-9a-fA-F]{8}\s*$' } | Select-Object -Last 2
  if ($lines.Count -lt 2) { return $null }
  return [Convert]::ToInt64(($lines[0] -replace '.*0x', ''), 16)
}
$o.sleepAc = Get-AcSeconds 'SUB_SLEEP' 'STANDBYIDLE'
$o.screenAc = Get-AcSeconds 'SUB_VIDEO' 'VIDEOIDLE'
$o.hibernateAc = Get-AcSeconds 'SUB_SLEEP' 'HIBERNATEIDLE'

$ads = @()
foreach ($a in (Get-NetAdapter -Physical)) {
  $wired = ($a.PhysicalMediaType -match '802\.3') -or ($a.InterfaceDescription -match 'Ethernet|GbE|2\.5G|Realtek PCIe')
  $wifi = ($a.PhysicalMediaType -match '802\.11') -or ($a.InterfaceDescription -match 'Wi-?Fi|Wireless|WLAN|802\.11')
  $ads += [ordered]@{ wired = [bool]$wired; wifi = [bool]$wifi; up = ($a.Status -eq 'Up') }
}
$o.adapters = $ads

$pm = @()
foreach ($p in (Get-NetAdapterPowerManagement -Name * )) { $pm += [string]$p.AllowComputerToTurnOffDevice }
$o.wifiPowerReadable = ($pm.Count -gt 0)

$o.autoLogon = [string](Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\Windows NT\CurrentVersion\Winlogon' -Name AutoAdminLogon).AutoAdminLogon

$st = Get-ItemProperty 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\Claude_pzs8sxrjxfjjc\ClaudeStartup' -Name State
$o.claudeStartupState = if ($st) { [int]$st.State } else { $null }
# Codex (ChatGPT desktop app) startup task: 2/4 = on, 0/1/3 = off (checked 2026-11-26)
$cst = Get-ItemProperty 'HKCU:\Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\SystemAppData\OpenAI.Codex_2p2nqsd0c76g0\App' -Name State
$o.codexStartupState = if ($cst) { [int]$cst.State } else { $null }

$ux = Get-ItemProperty 'HKLM:\SOFTWARE\Microsoft\WindowsUpdate\UX\Settings'
$o.activeHoursStart = if ($ux) { $ux.ActiveHoursStart } else { $null }
$o.activeHoursEnd = if ($ux) { $ux.ActiveHoursEnd } else { $null }
$au = Get-ItemProperty 'HKLM:\SOFTWARE\Policies\Microsoft\Windows\WindowsUpdate\AU' -Name NoAutoRebootWithLoggedOnUsers
$o.noAutoReboot = if ($au) { [int]$au.NoAutoRebootWithLoggedOnUsers } else { $null }

$o.agentTask = [bool](Get-ScheduledTask -TaskName 'Homebase Agent')

$o | ConvertTo-Json -Compress -Depth 4
