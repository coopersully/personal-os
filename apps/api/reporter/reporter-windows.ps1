# nohmi's reporter for a PC. A scheduled task runs it every minute. It reads vitals, sends them to
# nohmi, and does only what settings.json on this PC allows. nohmi can never send it a command: an
# order names an action, and what it runs is written here. It never reads the contents of a file.
$ErrorActionPreference = 'Stop'
# What went wrong last, for whoever looks at this PC. One small file that is written over.
trap {
  [IO.File]::WriteAllText("$PSScriptRoot\last-error.txt", "$(Get-Date -Format o) $_")
  break
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$version = '1'
$api = '__NOHMI_API__'
$folder = $PSScriptRoot

function Read-Json($name) {
  try { Get-Content "$folder\$name" -Raw -Encoding UTF8 | ConvertFrom-Json } catch { $null }
}
function Write-Json($name, $value) {
  [IO.File]::WriteAllText("$folder\$name.new", (ConvertTo-Json $value -Depth 8 -Compress))
  Move-Item -Force "$folder\$name.new" "$folder\$name"
}
function Get-Iso($date) { $date.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ') }
function Try-Get([scriptblock]$block) { try { & $block } catch { $null } }

# Where a wake-up could reach it: real network cards with a home-network address.
function Get-WakeAddresses {
  $found = @()
  foreach ($card in Get-NetAdapter -Physical | Where-Object Status -eq 'Up') {
    $address = Get-NetIPAddress -InterfaceIndex $card.ifIndex -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object { $_.IPAddress -notlike '169.254.*' } | Select-Object -First 1
    if (-not $address) { continue }
    $bytes = ([Net.IPAddress]$address.IPAddress).GetAddressBytes()
    $hosts = 32 - $address.PrefixLength
    for ($bit = 0; $bit -lt $hosts; $bit++) {
      $at = 3 - [math]::Floor($bit / 8)
      $bytes[$at] = $bytes[$at] -bor (1 -shl ($bit % 8))
    }
    $found += @{ mac = $card.MacAddress.Replace('-', ':').ToLower(); broadcast = ($bytes -join '.') }
  }
  $found | Select-Object -First 6
}

# Looking for updates takes a while, so it happens twice a day and is remembered.
function Update-Updates($state) {
  $now = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
  if (-not $state.updatesAt -or $now - $state.updatesAt -gt 43200) {
    $titles = Try-Get {
      $searcher = (New-Object -ComObject Microsoft.Update.Session).CreateUpdateSearcher()
      # Driver and definition updates come and go by themselves.
      , @($searcher.Search("IsInstalled=0 and IsHidden=0 and Type='Software'").Updates |
          Where-Object { $_.Title -notmatch 'Defender|Security Intelligence' } |
          ForEach-Object { $_.Title.Substring(0, [math]::Min(80, $_.Title.Length)) } | Select-Object -First 20)
    }
    $state.updatesAt = $now
    $state.updates = $titles
  }
}

function Get-Reading($state) {
  $os = Get-CimInstance Win32_OperatingSystem
  $disk = Get-CimInstance Win32_LogicalDisk -Filter "DeviceID='$env:SystemDrive'"
  $battery = Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object -First 1
  # Whether it is plugged in. A battery's own status can't tell, so it only counts when Windows can't.
  $line = Try-Get {
    Add-Type -AssemblyName System.Windows.Forms
    [string][System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus
  }
  $plugged = $(if ($line -in 'Online', 'Offline') { $line -eq 'Online' } else { $battery.BatteryStatus -in 2, 6, 7, 8, 9 })
  $load = (Get-CimInstance Win32_Processor | Measure-Object LoadPercentage -Average).Average
  $total = [long]$os.TotalVisibleMemorySize * 1024
  $used = $total - [long]$os.FreePhysicalMemory * 1024
  Update-Updates $state
  # An empty list means up to date, and nothing at all means it couldn't tell.
  $updates = $null
  if ($null -ne $state.updates) { $updates = @($state.updates) }
  @{
    osVersion = ('{0} {1}' -f ($os.Caption -replace '^Microsoft ', ''), $os.BuildNumber).Trim()
    uptimeSeconds = [long]((Get-Date) - $os.LastBootUpTime).TotalSeconds
    processorPercent = $(if ($null -eq $load) { $null } else { [math]::Round($load) })
    memory = @{ usedBytes = $used; totalBytes = $total; tight = ($used / $total -gt 0.92) }
    disk = @{ totalBytes = [long]$disk.Size; freeBytes = [long]$disk.FreeSpace }
    heat = $null
    battery = $(if ($battery) {
        @{ percent = [math]::Min(100, [int]$battery.EstimatedChargeRemaining); onPower = $plugged; healthPercent = $null }
      } else { $null })
    updates = $updates
    copy = $null
    nohmi = $null
  }
}

function Send-WakeUp($order) {
  # Only this PC's own networks. An address from somewhere else gets the local one instead.
  $near = @(Try-Get { Get-WakeAddresses } | ForEach-Object { $_.broadcast })
  foreach ($to in $order.wake) {
    if ($to.mac -notmatch '^([0-9a-f]{2}:){5}[0-9a-f]{2}$') { continue }
    $where = $(if ($to.broadcast -in $near) { $to.broadcast } else { '255.255.255.255' })
    [byte[]]$mac = $to.mac.Split(':') | ForEach-Object { [Convert]::ToByte($_, 16) }
    [byte[]]$packet = (, [byte]255 * 6) + ($mac * 16)
    $udp = New-Object Net.Sockets.UdpClient
    $udp.EnableBroadcast = $true
    1..3 | ForEach-Object { [void]$udp.Send($packet, $packet.Length, $where, 9) }
    $udp.Close()
  }
}

$state = @{ results = @() }
$saved = Read-Json 'state.json'
if ($saved) { $saved.PSObject.Properties | ForEach-Object { $state[$_.Name] = $_.Value } }
$settings = Read-Json 'settings.json'
$can = @($settings.can | Where-Object { $_ -in 'wake', 'restart' })
$token = (Get-Content "$folder\token" -Raw).Trim()

# A second round only tells nohmi what came of the first.
foreach ($round in 1..3) {
  $report = @{
    reporter = $version
    reading = Get-Reading $state
    can = $can
    wake = @(Try-Get { Get-WakeAddresses } | Where-Object { $_ })
    results = @($state.results | Where-Object { $_ })
  }
  Write-Json 'state.json' $state
  $body = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $report -Depth 8 -Compress))
  $reply = Invoke-RestMethod -Method Post -TimeoutSec 25 -ContentType 'application/json' -Body $body `
    -Headers @{ Authorization = "Computer $token" } "$api/v1/computer-reports"
  $state.results = @()
  Write-Json 'state.json' $state
  $orders = @($reply.orders | Where-Object { $_ })
  if (-not $orders) { break }
  foreach ($order in $orders) {
    $result = @{ id = $order.id; ok = $true }
    try {
      if ($order.kind -notin $can) { throw "This PC isn't set up to do that." }
      if ($order.kind -eq 'wake') { Send-WakeUp $order }
      if ($order.kind -eq 'restart') {
        & shutdown.exe /r /t 5
        if ($LASTEXITCODE -ne 0) { throw 'Windows refused to restart.' }
        exit
      }
    } catch {
      $result.ok = $false
      $result.reason = "$_".Substring(0, [math]::Min(200, "$_".Length))
    }
    $state.results = @($state.results) + $result
    Write-Json 'state.json' $state
  }
}
