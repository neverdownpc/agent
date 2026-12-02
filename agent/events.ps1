# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
param([string]$Since = '')
# Homebase events: power, boot, network events since a time, as one JSON array.
# ASCII-only on purpose (Windows PowerShell 5.1).
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
if ($Since) { $s = ([DateTimeOffset]::Parse($Since)).LocalDateTime } else { $s = (Get-Date).AddHours(-48) }
$out = New-Object System.Collections.ArrayList

function Add-Ev($e, [string]$kind, $detail) {
  [void]$out.Add([ordered]@{ t = $e.TimeCreated.ToUniversalTime().ToString('o'); kind = $kind; id = $e.Id; detail = $detail })
}

$kp = @{ 506 = 'standby_start'; 507 = 'standby_end'; 41 = 'power_lost'; 42 = 'sleep_start'; 107 = 'sleep_end' }
# Sleep / standby reasons: only the reason number (506: entry reason = property 0, 507: exit reason = property 9, 42: reason = property 2)
Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-Power'; Id = 506, 507, 41, 42, 107; StartTime = $s } | ForEach-Object {
  $p = $_.Properties; $r = $null
  try { if ($_.Id -eq 506 -and $p.Count -gt 0) { $r = [int64]$p[0].Value } elseif ($_.Id -eq 507 -and $p.Count -gt 9) { $r = [int64]$p[9].Value } elseif ($_.Id -eq 42 -and $p.Count -gt 2) { $r = [int64]$p[2].Value } } catch {}
  if ($r -ne $null) { Add-Ev $_ $kp[$_.Id] ([ordered]@{ reason = $r }) } else { Add-Ev $_ $kp[$_.Id] $null }
}
Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'Microsoft-Windows-Kernel-General'; Id = 12, 13; StartTime = $s } | ForEach-Object { Add-Ev $_ $(if ($_.Id -eq 12) { 'boot' } else { 'shutdown' }) $null }
Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'EventLog'; Id = 6008; StartTime = $s } | ForEach-Object { Add-Ev $_ 'unexpected_shutdown' $null }
Get-WinEvent -FilterHashtable @{ LogName = 'System'; ProviderName = 'User32'; Id = 1074; StartTime = $s } | ForEach-Object {
  $p = $_.Properties
  $proc = ''; $type = ''
  if ($p.Count -gt 0) { $proc = [System.IO.Path]::GetFileName(([string]$p[0].Value -replace '\s*\(.*$', '')) }
  if ($p.Count -gt 4) { $type = [string]$p[4].Value }
  Add-Ev $_ 'restart_request' ([ordered]@{ by = $proc; type = $type })
}
# Network adapter driver errors and warnings (Wi-Fi / Ethernet vendors)
Get-WinEvent -FilterHashtable @{ LogName = 'System'; Level = 1, 2, 3; StartTime = $s } | Where-Object { $_.ProviderName -match '(?i)^(rtw|netwtw|athw|bcm|mtk|mt76|e2f|e1|rt640|rtl|iwl)' } | ForEach-Object {
  Add-Ev $_ 'net_adapter' ([ordered]@{ provider = $_.ProviderName; level = $_.Level })
}
$wl = @{ 8001 = 'wifi_connected'; 8002 = 'wifi_failed'; 8003 = 'wifi_disconnected' }
Get-WinEvent -FilterHashtable @{ LogName = 'Microsoft-Windows-WLAN-AutoConfig/Operational'; Id = 8001, 8002, 8003; StartTime = $s } | ForEach-Object { Add-Ev $_ $wl[$_.Id] $null }

$sorted = @($out | Sort-Object { $_.t })
[Console]::Out.WriteLine((ConvertTo-Json -InputObject $sorted -Compress -Depth 4))
