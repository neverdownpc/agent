# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Homebase: PC specs for "My PC" and upgrade advice. Read-only, no admin. Prints one JSON object.
# No serial numbers, no user names, no file names.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$o = [ordered]@{}
$cs = Get-CimInstance Win32_ComputerSystem
$o.maker = [string]$cs.Manufacturer
$o.model = [string]$cs.Model
$o.ramVisibleMb = [int64]([math]::Round($cs.TotalPhysicalMemory / 1MB))
$bb = Get-CimInstance Win32_BaseBoard
$o.board = ("{0} {1}" -f $bb.Manufacturer, $bb.Product).Trim()
$bi = Get-CimInstance Win32_BIOS
$o.bios = [string]$bi.SMBIOSBIOSVersion
$o.biosDate = if ($bi.ReleaseDate) { $bi.ReleaseDate.ToString('yyyy-MM-dd') } else { $null }
$cpu = Get-CimInstance Win32_Processor | Select-Object -First 1
$o.cpu = ([string]$cpu.Name).Trim()
$o.cores = [int]$cpu.NumberOfCores
$o.threads = [int]$cpu.NumberOfLogicalProcessors
$o.cpuMaxMhz = [int]$cpu.MaxClockSpeed
$o.gpus = @(Get-CimInstance Win32_VideoController | ForEach-Object { [string]$_.Name })
$arr = Get-CimInstance Win32_PhysicalMemoryArray | Select-Object -First 1
$o.ramSlots = [int]$arr.MemoryDevices
$o.ramMaxGb = if ($arr.MaxCapacityEx) { [int]([math]::Round($arr.MaxCapacityEx / 1MB)) } else { $null }
$mods = @()
foreach ($m in (Get-CimInstance Win32_PhysicalMemory)) {
  $mods += [ordered]@{ gb = [int]([math]::Round($m.Capacity / 1GB)); speed = [int]$m.Speed; type = [int]$m.SMBIOSMemoryType; form = [int]$m.FormFactor; maker = ([string]$m.Manufacturer).Trim(); part = ([string]$m.PartNumber).Trim() }
}
$o.ramModules = $mods
$disks = @()
foreach ($d in (Get-PhysicalDisk)) {
  $disks += [ordered]@{ name = ([string]$d.FriendlyName).Trim(); gb = [int]([math]::Round($d.Size / 1GB)); media = [string]$d.MediaType; bus = [string]$d.BusType; health = [string]$d.HealthStatus }
}
$o.disks = $disks
$vols = @()
foreach ($v in (Get-Volume | Where-Object { $_.DriveLetter -and $_.DriveType -eq 'Fixed' })) {
  $vols += [ordered]@{ letter = [string]$v.DriveLetter; usedGb = [int]([math]::Round(($v.Size - $v.SizeRemaining) / 1GB)); totalGb = [int]([math]::Round($v.Size / 1GB)) }
}
$o.volumes = $vols
$os = Get-CimInstance Win32_OperatingSystem
$o.os = ([string]$os.Caption).Trim()
$o.osBuild = [string]$os.BuildNumber
$pf = Get-CimInstance Win32_PageFileUsage | Select-Object -First 1
$o.pagefileMb = if ($pf) { [int]$pf.AllocatedBaseSize } else { $null }
$o.pagefilePeakMb = if ($pf) { [int]$pf.PeakUsage } else { $null }
$nets = @()
foreach ($a in (Get-NetAdapter -Physical)) {
  $nets += [ordered]@{ wired = [bool](($a.PhysicalMediaType -match '802\.3') -or ($a.InterfaceDescription -match 'Ethernet|GbE|2\.5G')); up = ($a.Status -eq 'Up'); mbps = if ($a.Status -eq 'Up') { [int]($a.ReceiveLinkSpeed / 1e6) } else { $null } }
}
$o.nets = $nets
# PC kind for the power-capacity guide: laptop (battery or laptop case), mini (mobile-platform PC without battery, or mini/stick case), desktop
$ct = @((Get-CimInstance Win32_SystemEnclosure).ChassisTypes | ForEach-Object { [int]$_ })
$bat = (Get-CimInstance Win32_Battery | Measure-Object).Count
$pst = [int](Get-CimInstance Win32_ComputerSystem).PCSystemType
$o.pcKind = if ($bat -gt 0 -or ($ct | Where-Object { @(8,9,10,11,12,14,18,21,31,32) -contains $_ })) { "laptop" } elseif (($ct | Where-Object { @(35,36) -contains $_ }) -or $pst -eq 2) { "mini" } elseif ($ct | Where-Object { @(3,4,5,6,7,13,15,16,24) -contains $_ }) { "desktop" } else { $null }
# First diagnosis: battery present (yes/no) and, on laptops, the lid-close action on AC power (0 do nothing, 1 sleep, 2 hibernate, 3 shut down). Read only.
$o.battery = ($bat -gt 0)
$o.lidAc = $null
if ($o.pcKind -eq 'laptop') {
  $lq = (powercfg /q SCHEME_CURRENT SUB_BUTTONS LIDACTION 2>$null) -join "`n"
  $lm = [regex]::Matches($lq, '0x([0-9a-fA-F]{8})')
  if ($lm.Count -ge 1) { $o.lidAc = [Convert]::ToInt32($lm[0].Groups[1].Value, 16) }
}
$o | ConvertTo-Json -Compress -Depth 4
