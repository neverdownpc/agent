# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
# Homebase: memory use by program group (only when RAM is high). Prints JSON [{g, mb, n}].
# Groups only - no window titles, no file names, no command lines.
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$groups = @{}
foreach ($p in (Get-Process)) {
  $path = [string]$p.Path
  $g = 'other'
  if ($path -match '\\WindowsApps\\Claude_|\\AnthropicClaude\\') { $g = 'claude_app' }
  elseif ($path -match '\\claude-code\\') { $g = 'claude_code' }
  elseif ($p.ProcessName -eq 'node') { $g = 'node' }
  elseif ($p.ProcessName -eq 'chrome') { $g = 'chrome' }
  elseif ($p.ProcessName -eq 'msedge' -or $p.ProcessName -eq 'msedgewebview2') { $g = 'edge' }
  elseif ($p.ProcessName -eq 'Code') { $g = 'vscode' }
  elseif ($p.ProcessName -match '^(firefox|whale|brave)$') { $g = 'browser_other' }
  elseif ($p.ProcessName -match '^(MsMpEng|svchost|System|Memory Compression|explorer|dwm|Registry|csrss|lsass|services|SearchHost|StartMenuExperienceHost|RuntimeBroker)$') { $g = 'windows' }
  if (-not $groups.ContainsKey($g)) { $groups[$g] = @{ mb = 0; n = 0 } }
  $groups[$g].mb += [math]::Round($p.WorkingSet64 / 1MB)
  $groups[$g].n += 1
}
$out = @()
foreach ($k in $groups.Keys) { $out += [ordered]@{ g = $k; mb = [int]$groups[$k].mb; n = [int]$groups[$k].n } }
$out | Sort-Object { -$_.mb } | ConvertTo-Json -Compress
