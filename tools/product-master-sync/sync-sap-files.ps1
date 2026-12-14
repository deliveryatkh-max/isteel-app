# iSteel Stock Count: send the SAP exports from OneDrive to the app (Kim, 3 Dec 2026).
# The team saves the daily MB51 / MB52 / EWM files in OneDrive ...\00. Data Warehouse\SAP Report Raw Data.
# MB51, MB52 and EWM: one file per date (the date in the file name, YYYY-MM-DD or DD-MM-YYYY, else the day it was saved),
# last 62 days, so the app can pick the file of that day.
# A file with "Final" in its name wins over others of the same date. Each file is saved as CSV with Excel, zipped (gzip) and
# posted to the Stock Count Apps Script (action sapFilePush). Runs every hour from Task Scheduler (install.cmd); a file is sent
# only when it changed. Same sync-key.txt as the Product Master sync.
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
Add-Type -AssemblyName System.IO.Compression
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Join-Path $env:USERPROFILE 'OneDrive - ISI GROUP\01. ISI STEEL-WH&LOG\00. Data Warehouse\SAP Report Raw Data'
$url = 'https://script.google.com/macros/s/AKfycbyMaGBBMaMfGmb0FWnEMc-RK9mCochRZ45S_wcM2RUiZDXaptE0VW1KJHGFQgm1M_H-/exec'
$log = Join-Path $here 'sap-sync-log.txt'
function Log($m) { Add-Content -Path $log -Value ("{0:yyyy-MM-dd HH:mm}  {1}" -f (Get-Date), $m) -Encoding UTF8 }
# Folder names as they are in OneDrive now (Kim, 14 Dec 2026); the old names still work.
$kinds = @(
  @{ kind = 'mb51'; folders = @('MB51 - Material Movement Data', 'Material Movement Data MB51'); filter = '*MB51*'; daily = $true },
  @{ kind = 'mb52'; folders = @('MB52 - Stock On Hand', 'MB5B - Stock On Posting Date', 'Stock Reports MB52'); filter = '*MB5*'; daily = $true },
  @{ kind = 'ewm';  folders = @('EWM Stock Report'); filter = '*'; daily = $true }
)
$force = $args -contains '-force'
$key = (Get-Content (Join-Path $here 'sync-key.txt') -Raw).Trim()

function StockDate($f) {
  if ($f.BaseName -match '(20\d\d)[-_.](\d\d)[-_.](\d\d)') { return "$($matches[1])-$($matches[2])-$($matches[3])" }
  if ($f.BaseName -match '(\d\d)[-_.](\d\d)[-_.](20\d\d)') { return "$($matches[3])-$($matches[2])-$($matches[1])" }
  # A month file ("MB51 - ... - 2026-07") = the last day of that month (Kim, 4 Dec).
  if ($f.BaseName -match '(20\d\d)[-_.](\d\d)(?!\d)') { return (Get-Date -Year ([int]$matches[1]) -Month ([int]$matches[2]) -Day 1).AddMonths(1).AddDays(-1).ToString('yyyy-MM-dd') }
  return $f.LastWriteTime.ToString('yyyy-MM-dd')
}
function Pick($list) {
  $final = @($list | Where-Object { $_.BaseName -match 'Final' })
  $pool = if ($final.Count) { $final } else { $list }
  $mb52 = @($pool | Where-Object { $_.BaseName -match 'MB52' })   # MB52 wins over MB5B of the same date
  if ($mb52.Count) { $pool = $mb52 }
  return ($pool | Sort-Object LastWriteTime -Descending | Select-Object -First 1)
}
function SendFile($kind, $file, $date) {
  $xl = $null; $wb = $null
  $id = [guid]::NewGuid().ToString()
  $tmp = Join-Path $env:TEMP ('sap-' + $id + $file.Extension)
  $csv = Join-Path $env:TEMP ('sap-' + $id + '.csv')
  Copy-Item $file.FullName $tmp   # a copy, so it works while the file is open in Excel
  try {
    if ($file.Extension -eq '.csv') { Copy-Item $tmp $csv }
    else {
      $xl = New-Object -ComObject Excel.Application; $xl.Visible = $false; $xl.DisplayAlerts = $false
      $wb = $xl.Workbooks.Open($tmp, 0, $true)
      $ws = $wb.Worksheets.Item(1)
      # Kim, 3 Dec ("loading time is too long"): keep only the columns the app reads, so the file is several times smaller.
      $keep = @{ mb51 = '^(material|batch|reference|material document|purchase order|order|movement type|mvt.*|posting date|storage location|sloc|quantity|qty in unit of entry|base unit of measure|unit of entry|material description|time of entry|user name|movement type text|name 1|plant|material number|material document number|batch number|base unit|reference document|purchasing document|order number|entry time|entered by|debit credit indicator)$';
                 mb52 = '^(material|material description|plant|storage location|batch|unrestricted|base unit of measure|storage bin|material group.*|closing stock|opening stock|total receipt.*|total issue.*|from date|to date|special stock|material number|batch number|base unit|unrestricted stock)$' }[$kind]
      if ($keep) {
        $ur0 = $ws.UsedRange; $hr = 0
        for ($r = 1; $r -le [Math]::Min(15, $ur0.Rows.Count) -and -not $hr; $r++) { for ($c = 1; $c -le $ur0.Columns.Count; $c++) { if ("$($ur0.Cells.Item($r, $c).Value2)".Trim() -match '(?i)^material( number)?$') { $hr = $r; break } } }
        if ($hr) { for ($c = $ur0.Columns.Count; $c -ge 1; $c--) { $h = "$($ur0.Cells.Item($hr, $c).Value2)".Trim(); if ($h -notmatch "(?i)$keep") { [void]$ur0.Columns.Item($c).EntireColumn.Delete() } } }
      }
      # Dates as yyyy-mm-dd and times as hh:mm:ss, so the CSV is the same on every PC (no dd/mm vs mm/dd mix-up).
      $ur = $ws.UsedRange; $nc = $ur.Columns.Count; $top = [Math]::Min(15, $ur.Rows.Count)
      for ($r = 1; $r -le $top; $r++) { for ($c = 1; $c -le $nc; $c++) {
        $h = "$($ur.Cells.Item($r, $c).Value2)".Trim()
        if ($h -match '(?i)date$|^date') { $ur.Columns.Item($c).NumberFormat = 'yyyy-mm-dd' }
        elseif ($h -match '(?i)^time') { $ur.Columns.Item($c).NumberFormat = 'hh:mm:ss' } } }
      [void]$ws.Activate(); [void]$wb.SaveAs($csv, 62)   # 62 = CSV UTF-8
      $wb.Close($false); $wb = $null
    }
  } finally {
    if ($wb) { $wb.Close($false) }
    if ($xl) { $xl.Quit(); [void][Runtime.InteropServices.Marshal]::ReleaseComObject($xl) }
    Remove-Item $tmp -ErrorAction SilentlyContinue
  }
  # Kim, 3 Dec (daily auto-check): MB51 / MB52 keep only the SLocs set in the app (SAP check > Setup), so the files are small.
  if ($slocs.Count -and $kind -ne 'ewm') {
    $lines = [IO.File]::ReadAllLines($csv, [Text.Encoding]::UTF8)
    $cells = { param($l) @($l -split ',(?=(?:[^"]*"[^"]*")*[^"]*$)' | ForEach-Object { $_.Trim().Trim('"').Trim() }) }
    $hi = -1; $si = -1
    for ($i = 0; $i -lt [Math]::Min(15, $lines.Count) -and $hi -lt 0; $i++) {
      $h = & $cells $lines[$i]
      if ($h -contains 'Material' -or $h -contains 'Material Number') { $hi = $i; for ($c = 0; $c -lt $h.Count; $c++) { if ($h[$c] -match '(?i)^(storage location|sloc|s\.?loc)$') { $si = $c; break } } } }
    if ($hi -ge 0 -and $si -ge 0) {
      $set = New-Object 'System.Collections.Generic.HashSet[string]' ([StringComparer]::OrdinalIgnoreCase)
      foreach ($x in $slocs) { [void]$set.Add("$x") }
      $out = New-Object 'System.Collections.Generic.List[string]'
      for ($i = 0; $i -lt $lines.Count; $i++) {
        if ($i -le $hi) { $out.Add($lines[$i]); continue }
        $v = & $cells $lines[$i]
        if ($v.Count -gt $si -and $set.Contains($v[$si])) { $out.Add($lines[$i]) } }
      [IO.File]::WriteAllLines($csv, $out, (New-Object Text.UTF8Encoding($true)))
    }
  }
  $raw = [IO.File]::ReadAllBytes($csv); Remove-Item $csv -ErrorAction SilentlyContinue
  $ms = New-Object IO.MemoryStream
  $gz = New-Object IO.Compression.GZipStream($ms, [IO.Compression.CompressionMode]::Compress)
  $gz.Write($raw, 0, $raw.Length); $gz.Close()
  $b64 = [Convert]::ToBase64String($ms.ToArray())
  $body = @{ action = 'sapFilePush'; key = $key; kind = $kind; date = $date; file = $file.Name; modified = $file.LastWriteTime.ToString('yyyy-MM-dd HH:mm'); gz = $b64 } | ConvertTo-Json -Compress
  $res = Invoke-RestMethod -Uri $url -Method Post -Body ([Text.Encoding]::UTF8.GetBytes($body)) -ContentType 'text/plain; charset=utf-8'
  if (-not $res.ok) { throw "App said: $($res.error)" }
  return [long]$ms.Length
}

# SLocs to keep, from the app (SAP check > Setup; blank there = the SLocs in Stock On Hand). A change sends the files again.
$slocs = @()
try {
  $sr = Invoke-RestMethod -Uri $url -Method Post -Body ([Text.Encoding]::UTF8.GetBytes((@{ action = 'sapSlocs'; key = $key } | ConvertTo-Json -Compress))) -ContentType 'text/plain; charset=utf-8'
  if ($sr.ok) { $slocs = @($sr.data.slocs | Where-Object { "$_".Trim() }) }
} catch { Log ("WARN  SLoc list: {0}" -f $_.Exception.Message) }
$slocSig = ($slocs -join ',')
$since = (Get-Date).AddDays(-62).ToString('yyyy-MM-dd')
foreach ($k in $kinds) {
  try {
    $files = @()
    foreach ($fd in $k.folders) {
      $dir = Join-Path $root $fd
      if (Test-Path $dir) { $files += @(Get-ChildItem $dir -Recurse -File -Filter $k.filter | Where-Object { $_.Name -notlike '~$*' -and $_.Extension -match '^\.(xlsx|xlsm|xls|csv)$' }) } }
    if (-not $files.Count) { continue }
    $jobs = @()
    if ($k.daily) {
      $groups = $files | Group-Object { StockDate $_ }
      $newest = ($groups | Sort-Object Name -Descending | Select-Object -First 1).Name
      foreach ($g in $groups) { if ($g.Name -ge $since -or $g.Name -eq $newest) { $jobs += ,@($g.Name, (Pick $g.Group)) } }
    } else { $f = Pick $files; $jobs += ,@((StockDate $f), $f) }
    foreach ($j in $jobs) {
      $date = $j[0]; $file = $j[1]
      try {
        $stamp = Join-Path $here ('last-' + $k.kind + '-' + $date + '.txt')
        if (-not $k.daily) { $stamp = Join-Path $here ('last-' + $k.kind + '.txt') }
        $sig = "$($file.FullName)|$($file.LastWriteTimeUtc.Ticks)|$slocSig"
        if ((Test-Path $stamp) -and ((Get-Content $stamp -Raw).Trim() -eq $sig) -and -not $force) { continue }
        $n = @(SendFile $k.kind $file $date)[-1]
        Set-Content $stamp $sig -Encoding UTF8
        Log ("OK  {0} {1}  sent {2} ({3:N0} KB zipped)" -f $k.kind.ToUpper(), $date, $file.Name, ($n / 1KB))
      } catch { Log ("ERROR  {0} {1}  {2}" -f $k.kind.ToUpper(), $date, $_.Exception.Message) }
    }
  } catch { Log ("ERROR  {0}  {1}" -f $k.kind.ToUpper(), $_.Exception.Message) }
}
