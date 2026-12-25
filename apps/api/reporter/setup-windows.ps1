# Adds this PC to nohmi. It needs an administrator PowerShell, because the reporter runs before
# anyone signs in. It opens nothing to the network. To undo it:
#   Unregister-ScheduledTask nohmi-reporter; Remove-Item -Recurse "$env:ProgramFiles\nohmi-reporter"
& {
  $ErrorActionPreference = 'Stop'
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $api = '__NOHMI_API__'
  $code = $env:NOHMI_CODE
  $env:NOHMI_CODE = $null
  if ($code -notmatch '^add_[A-Za-z0-9_-]{20,}$') { throw 'Copy the whole line from nohmi.' }
  $me = New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Open PowerShell with "Run as administrator" and paste the line again.'
  }

  # Only an administrator can make a folder here, so nobody else can own it first.
  $folder = Join-Path $env:ProgramFiles 'nohmi-reporter'
  New-Item -ItemType Directory -Force $folder | Out-Null
  # Only the system and administrators can read the token or change what runs.
  & icacls $folder /inheritance:r /grant '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'The reporter folder could not be locked.' }
  Invoke-WebRequest -UseBasicParsing "$api/v1/computer-reports/reporter/windows" -OutFile "$folder\reporter.ps1"

  $laptop = [bool](Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue)
  $uuid = (Get-CimInstance Win32_ComputerSystemProduct).UUID
  $sha = [Security.Cryptography.SHA256]::Create()
  $machine = -join ($sha.ComputeHash([Text.Encoding]::UTF8.GetBytes($uuid)) | ForEach-Object { $_.ToString('x2') })
  $body = @{
    code = $code; name = 'Windows PC'; platform = 'windows'; machine = $machine
    kind = $(if ($laptop) { 'laptop' } else { 'desktop' })
  } | ConvertTo-Json -Compress
  try {
    $token = (Invoke-RestMethod -Method Post -ContentType 'application/json' -Body $body "$api/v1/computer-reports/pair").token
  } catch { throw "nohmi didn't accept the code. It works once, for 30 minutes. Get a new one." }
  [IO.File]::WriteAllText("$folder\token", $token)
  if (-not (Test-Path "$folder\settings.json")) {
    [IO.File]::WriteAllText("$folder\settings.json", '{"can":["restart"]}')
  }

  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$folder\reporter.ps1`""
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1)
  $startup = New-ScheduledTaskTrigger -AtStartup
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 20)
  Register-ScheduledTask 'nohmi-reporter' -Force -User 'SYSTEM' -RunLevel Highest -Action $action -Trigger $trigger, $startup -Settings $settings | Out-Null
  Start-ScheduledTask 'nohmi-reporter'
  'Done. This PC shows up in nohmi within a minute.'
}
