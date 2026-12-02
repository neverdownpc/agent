# SPDX-License-Identifier: Apache-2.0
# Copyright 2026 CL. The NeverDownPC name and logo are not covered by this license - see TRADEMARK.md
param([int]$ParentPid = 0)
# Homebase: keep Windows awake while AI sessions are working or waiting.
# Started and stopped by the Homebase agent. The request ends when this process ends.
# ES_CONTINUOUS | ES_SYSTEM_REQUIRED | ES_DISPLAY_REQUIRED = 0x80000003 (display too: on this kind of PC
# the screen turning off is what starts standby). Current user only, no admin. ASCII only.
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -Namespace HB -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint esFlags);'
$flags = [uint32]2147483651
[void][HB.Power]::SetThreadExecutionState($flags)
while ($true) {
  Start-Sleep -Seconds 30
  if ($ParentPid -and -not (Get-Process -Id $ParentPid -ErrorAction SilentlyContinue)) { break }
  [void][HB.Power]::SetThreadExecutionState($flags)
}
