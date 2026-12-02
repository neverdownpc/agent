# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Windows Security check. Normal user rights, read only.
# Output: one JSON line with numbers, true/false and times only.
# Threat names, file paths and antivirus product names are read inside this script only and never printed.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$o = [ordered]@{ ok = $false; av = $null; rt = $null; active = 0; det = @(); other = $false }
try {
  $s = Get-MpComputerStatus -ErrorAction Stop
  $o.av = [bool]$s.AntivirusEnabled
  $o.rt = [bool]$s.RealTimeProtectionEnabled
  $o.ok = $true
} catch {}
try { $o.active = @(Get-MpThreat -ErrorAction Stop | Where-Object { $_.IsActive -eq $true }).Count } catch {}
$since = (Get-Date).AddDays(-30)
$det = New-Object System.Collections.ArrayList
try {
  foreach ($d in @(Get-MpThreatDetection -ErrorAction Stop)) {
    if ($d.InitialDetectionTime -and $d.InitialDetectionTime -ge $since -and $det.Count -lt 50) {
      [void]$det.Add([ordered]@{ at = $d.InitialDetectionTime.ToUniversalTime().ToString('o'); st = [int]$d.ThreatStatusID; ex = [int]$d.CurrentThreatExecutionStatusID; done = [bool]$d.ActionSuccess })
    }
  }
} catch {}
$o.det = @($det)
# Another antivirus that Windows reports as on (productState bit 12) - only true/false leaves this script
try {
  foreach ($p in @(Get-CimInstance -Namespace root/SecurityCenter2 -ClassName AntiVirusProduct -ErrorAction Stop)) {
    if ([string]$p.displayName -notmatch 'Defender') { if (((([int]$p.productState) -shr 12) -band 1) -eq 1) { $o.other = $true } }
  }
} catch {}
[Console]::Out.Write((ConvertTo-Json $o -Compress -Depth 4))
