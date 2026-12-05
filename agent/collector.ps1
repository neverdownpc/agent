# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
param([int]$Interval = 5)
# Homebase collector: prints one JSON line per sample (no admin, no driver).
# Keep this file ASCII-only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

$want = [ordered]@{
  cpu        = '\Processor Information(_Total)\% Processor Utility'
  pkgPowerMw = '\Energy Meter(rapl_package0_pkg)\Power'
  memAvailMb = '\Memory\Available MBytes'
  diskBytes  = '\PhysicalDisk(_Total)\Disk Bytes/sec'
  diskIdle   = '\PhysicalDisk(_Total)\% Idle Time'
  netBytes   = '\Network Interface(*)\Bytes Total/sec'
  gpuEng     = '\GPU Engine(*)\Utilization Percentage'
  gpuDed     = '\GPU Adapter Memory(*)\Dedicated Usage'
  gpuShr     = '\GPU Adapter Memory(*)\Shared Usage'
}

function Norm([string]$p) {
  $x = $p -replace '^\\\\[^\\]+', ''
  $x = $x -replace '\([^)]*\)', ''
  return $x.ToLowerInvariant()
}

$paths = @(); $map = @{}
foreach ($k in $want.Keys) {
  $p = $want[$k]
  try { $null = Get-Counter -Counter $p -MaxSamples 1 -ErrorAction Stop; $paths += $p; $map[(Norm $p)] = $k } catch {}
}
if (-not $paths.Count) { [Console]::Out.WriteLine('{"error":"no_counters"}'); exit 2 }

$memTotalMb = [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1MB)
$info = [ordered]@{ hello = 1; counters = @($map.Values); memTotalMb = $memTotalMb; cpuName = ((Get-CimInstance Win32_Processor | Select-Object -First 1).Name).Trim() }
[Console]::Out.WriteLine(($info | ConvertTo-Json -Compress)); [Console]::Out.Flush()

# NVMe health log, no admin needed (drive opened with zero access rights, read-only query).
# Reads temperature, minutes the SSD itself counted above its warning/critical temperature, wear. Numbers only - no serial numbers.
$nvme = @()
try {
  Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class NvmeHealth {
  [DllImport("kernel32.dll", SetLastError=true, CharSet=CharSet.Unicode)]
  static extern SafeFileHandle CreateFile(string n, uint access, uint share, IntPtr sa, uint disp, uint flags, IntPtr tpl);
  [DllImport("kernel32.dll", SetLastError=true)]
  static extern bool DeviceIoControl(SafeFileHandle h, uint code, byte[] inBuf, int inLen, byte[] outBuf, int outLen, out int ret, IntPtr ov);
  static byte[] Query(int drive, int dataType, int reqValue, int len) {
    using (var h = CreateFile("\\\\.\\PhysicalDrive" + drive, 0, 3, IntPtr.Zero, 3, 0, IntPtr.Zero)) {
      if (h.IsInvalid) return null;
      int hdr = 48; var buf = new byte[hdr + len];
      BitConverter.GetBytes(50).CopyTo(buf, 0); BitConverter.GetBytes(0).CopyTo(buf, 4);
      BitConverter.GetBytes(3).CopyTo(buf, 8); BitConverter.GetBytes(dataType).CopyTo(buf, 12);
      BitConverter.GetBytes(reqValue).CopyTo(buf, 16); BitConverter.GetBytes(40).CopyTo(buf, 24); BitConverter.GetBytes(len).CopyTo(buf, 28);
      int ret;
      if (!DeviceIoControl(h, 0x2D1400, buf, buf.Length, buf, buf.Length, out ret, IntPtr.Zero)) return null;
      var o = new byte[len]; Array.Copy(buf, hdr, o, 0, len); return o;
    }
  }
  // tempC, spare%, used%, warnMin, critMin
  public static int[] Health(int d) {
    var b = Query(d, 2, 2, 512); if (b == null) return null;
    int k = BitConverter.ToUInt16(b, 1);
    return new int[] { k > 0 ? k - 273 : -999, b[3], b[5], (int)BitConverter.ToUInt32(b, 192), (int)BitConverter.ToUInt32(b, 196) };
  }
  // warning / critical temperature the SSD itself declares
  public static int[] Limits(int d) {
    var c = Query(d, 1, 1, 4096); if (c == null) return null;
    int w = BitConverter.ToUInt16(c, 266), cr = BitConverter.ToUInt16(c, 268);
    return new int[] { w > 0 ? w - 273 : 0, cr > 0 ? cr - 273 : 0 };
  }
}
'@
  foreach ($pd in (Get-PhysicalDisk | Where-Object { [string]$_.BusType -eq 'NVMe' -or [int]$_.BusType -eq 17 })) {
    $n = [int]$pd.DeviceId
    if ($null -eq [NvmeHealth]::Health($n)) { continue }
    $lim = [NvmeHealth]::Limits($n)
    $nvme += [ordered]@{ n = $n; model = ([string]$pd.FriendlyName).Trim(); sizeGb = [math]::Round($pd.Size / 1GB); warnC = if ($lim) { $lim[0] } else { 0 }; critC = if ($lim) { $lim[1] } else { 0 } }
  }
} catch {}
$every = [math]::Max(1, [int](60 / $Interval)); $tick = 0
# External drives (USB, 1394/Thunderbolt, SD, MMC): decided here by bus type only - no model, serial or bus name leaves this script
$extMap = @{}; $extKeys = ''
function Get-ExtMap {
  $m = @{}
  try {
    foreach ($p in @(Get-Partition -ErrorAction Stop | Where-Object { $_.DriveLetter })) {
      $dk = $null; try { $dk = $p | Get-Disk -ErrorAction Stop } catch {}
      if ($dk -and @('USB', '1394', 'SD', 'MMC') -contains [string]$dk.BusType) { $m[([string]$p.DriveLetter).ToUpper() + ':'] = $true }
    }
  } catch {}
  return $m
}

Get-Counter -Counter $paths -SampleInterval $Interval -Continuous | ForEach-Object {
  $v = @{}; $g3 = 0.0; $gc = 0.0; $gseen = $false
  foreach ($s in $_.CounterSamples) {
    $k = $map[(Norm $s.Path)]
    if (-not $k) { continue }
    # GPU engines: add up 3D and Compute separately (the busier one is the GPU load); skip video/copy engines
    if ($k -eq 'gpuEng') { $gseen = $true; if ($s.InstanceName -match 'engtype_3d') { $g3 += [double]$s.CookedValue } elseif ($s.InstanceName -match 'engtype_compute') { $gc += [double]$s.CookedValue }; continue }
    if ($v.ContainsKey($k)) { $v[$k] += [double]$s.CookedValue } else { $v[$k] = [double]$s.CookedValue }
  }
  # refresh the external map every 10 minutes or when the drive letters change
  $keysNow = (@([System.IO.DriveInfo]::GetDrives() | Where-Object { $_.IsReady -and $_.DriveType -eq 'Fixed' } | ForEach-Object { $_.Name }) -join ',')
  if (($tick % ($every * 10)) -eq 0 -or $keysNow -ne $extKeys) { $extMap = Get-ExtMap; $extKeys = $keysNow }
  $disks = @()
  foreach ($d in [System.IO.DriveInfo]::GetDrives()) {
    if ($d.IsReady -and $d.DriveType -eq 'Fixed') { $dn = $d.Name.TrimEnd('\'); $e = [ordered]@{ name = $dn; totalGb = [math]::Round($d.TotalSize / 1GB, 1); freeGb = [math]::Round($d.AvailableFreeSpace / 1GB, 1) }; if ($extMap[$dn.ToUpper()]) { $e['ext'] = $true }; $disks += $e }
  }
  $row = [ordered]@{
    t          = $_.Timestamp.ToUniversalTime().ToString('o')
    cpu        = if ($v.ContainsKey('cpu')) { [math]::Round([math]::Min(100, $v['cpu']), 1) } else { $null }
    powerW     = if ($v.ContainsKey('pkgPowerMw')) { [math]::Round($v['pkgPowerMw'] / 1000, 1) } else { $null }
    memAvailMb = if ($v.ContainsKey('memAvailMb')) { [math]::Round($v['memAvailMb']) } else { $null }
    memTotalMb = $memTotalMb
    diskMBps   = if ($v.ContainsKey('diskBytes')) { [math]::Round($v['diskBytes'] / 1MB, 2) } else { $null }
    diskBusy   = if ($v.ContainsKey('diskIdle')) { [math]::Round([math]::Max(0, 100 - $v['diskIdle']), 1) } else { $null }
    netMbps    = if ($v.ContainsKey('netBytes')) { [math]::Round($v['netBytes'] * 8 / 1MB, 2) } else { $null }
    gpu        = if ($gseen) { [math]::Round([math]::Min(100, [math]::Max($g3, $gc)), 1) } else { $null }
    gpuMemMb   = if ($v.ContainsKey('gpuDed') -or $v.ContainsKey('gpuShr')) { [math]::Round(([double]$v['gpuDed'] + [double]$v['gpuShr']) / 1MB) } else { $null }
    disks      = $disks
  }
  # NVMe: first sample, then once a minute
  if ($nvme.Count -and ($tick % $every) -eq 0) {
    $list = @(); $hot = $null
    foreach ($d in $nvme) {
      $h = [NvmeHealth]::Health($d.n)
      if ($null -eq $h) { continue }
      $t = if ($h[0] -gt -50 -and $h[0] -lt 150) { $h[0] } else { $null }
      if ($null -ne $t -and ($null -eq $hot -or $t -gt $hot)) { $hot = $t }
      $list += [ordered]@{ model = $d.model; sizeGb = $d.sizeGb; tempC = $t; warnC = $d.warnC; critC = $d.critC; spare = $h[1]; wearPct = $h[2]; warnMin = $h[3]; critMin = $h[4] }
    }
    if ($list.Count) { $row['nvme'] = $list; if ($null -ne $hot) { $row['ssdTemp'] = $hot } }
  }
  $tick++
  [Console]::Out.WriteLine(($row | ConvertTo-Json -Compress -Depth 4)); [Console]::Out.Flush()
}
