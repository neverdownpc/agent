# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Homebase: read (and optionally fix) "Allow the computer to turn off this device to save power" for Wi-Fi adapters.
# Runs ELEVATED only after a person clicks Yes on the Windows admin prompt on this PC.
# Changes only that one setting, only when -Fix is given. Writes the result as JSON to -Out.
param([Parameter(Mandatory = $true)][string]$Out, [switch]$Fix, [switch]$Restore)
$ErrorActionPreference = 'Continue'
$res = [ordered]@{ at = (Get-Date).ToUniversalTime().ToString('o'); fixed = $false; adapters = @(); error = $null }
try {
  $wifi = Get-NetAdapter -Physical | Where-Object { ($_.PhysicalMediaType -match '802\.11') -or ($_.InterfaceDescription -match 'Wi-?Fi|Wireless|WLAN|802\.11') }
  foreach ($a in $wifi) {
    $before = [string](Get-NetAdapterPowerManagement -Name $a.Name).AllowComputerToTurnOffDevice
    $after = $before
    if ($Restore -and $before -eq 'Disabled') {
      Set-NetAdapterPowerManagement -Name $a.Name -AllowComputerToTurnOffDevice Enabled -ErrorAction Stop
      $after = [string](Get-NetAdapterPowerManagement -Name $a.Name).AllowComputerToTurnOffDevice
      $res.restored = $true
    }
    if ($Fix -and $before -eq 'Enabled') {
      Set-NetAdapterPowerManagement -Name $a.Name -AllowComputerToTurnOffDevice Disabled -ErrorAction Stop
      $after = [string](Get-NetAdapterPowerManagement -Name $a.Name).AllowComputerToTurnOffDevice
      $res.fixed = $true
    }
    $res.adapters += [ordered]@{ before = $before; after = $after }
  }
} catch { $res.error = $_.Exception.Message }
$res | ConvertTo-Json -Compress -Depth 4 | Set-Content -Path $Out -Encoding UTF8
