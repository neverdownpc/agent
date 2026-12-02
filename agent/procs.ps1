# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# NeverDownPC: per-process snapshot for the "wasteful program" check (2026-11-25).
# Keep this file ASCII-only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
# Output JSON: { cores, procs: [ { id, pp, name, path, cmd, sid, io, start, cpuS, wsMb, win } ] (io = read+write KB so far; sid = claude-code --resume id), gpu: { "<pid>": mb } }
# Stays on this PC: the agent reads it locally. Only counts and numbers are sent to the relay (never names, paths or command lines).
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$cores = [Environment]::ProcessorCount
$gp = @{}
foreach ($p in (Get-Process)) { $gp[[int]$p.Id] = $p }
$out = New-Object System.Collections.ArrayList
foreach ($w in (Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,ExecutablePath,CommandLine,CreationDate,ReadTransferCount,WriteTransferCount)) {
  $id = [int]$w.ProcessId
  if ($id -le 4) { continue }
  $p = $gp[$id]
  $cpu = 0; $ws = 0; $win = 0
  if ($p) {
    try { $cpu = [math]::Round($p.TotalProcessorTime.TotalSeconds, 1) } catch {}
    $ws = [math]::Round($p.WorkingSet64 / 1MB)
    if ($p.MainWindowHandle -ne [IntPtr]::Zero) { $win = 1 }
  }
  $cmd = [string]$w.CommandLine
  $sid = $null
  if ($w.Name -eq 'claude.exe' -and $cmd -match '--resume[=\s]+"?([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})') { $sid = $Matches[1] }
  if ($cmd.Length -gt 400) { $cmd = $cmd.Substring(0, 400) }
  $io = 0
  try { $io = [math]::Round(([double]$w.ReadTransferCount + [double]$w.WriteTransferCount) / 1KB) } catch {}
  $st = $null
  if ($w.CreationDate) { try { $st = $w.CreationDate.ToUniversalTime().ToString('o') } catch {} }
  [void]$out.Add([ordered]@{ id = $id; pp = [int]$w.ParentProcessId; name = [string]$w.Name; path = [string]$w.ExecutablePath; cmd = $cmd; sid = $sid; io = $io; start = $st; cpuS = $cpu; wsMb = [int]$ws; win = $win })
}
$gpu = @{}
try {
  $cs = (Get-Counter -Counter @('\GPU Process Memory(*)\Local Usage', '\GPU Process Memory(*)\Shared Usage') -MaxSamples 1 -ErrorAction Stop).CounterSamples
  foreach ($c in $cs) {
    if ($c.InstanceName -match '^pid_(\d+)_') {
      $k = $Matches[1]
      if (-not $gpu.ContainsKey($k)) { $gpu[$k] = 0 }
      $gpu[$k] += [math]::Round($c.CookedValue / 1MB)
    }
  }
} catch {}
[ordered]@{ cores = $cores; procs = $out; gpu = $gpu } | ConvertTo-Json -Compress -Depth 4
