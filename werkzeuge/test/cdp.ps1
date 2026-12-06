# Mini-Steuerung für Headless-Chrome über das DevTools-Protokoll (nur PowerShell, kein Node nötig).
$script:CdpPort = 9333

function Start-TestChrome([int]$Port = 9333) {
  $script:CdpPort = $Port
  $chrome = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
  $profil = Join-Path $env:TEMP ("sq-test-" + [guid]::NewGuid().ToString('N').Substring(0,8))
  $args = @('--headless=new', "--remote-debugging-port=$Port", "--user-data-dir=$profil", '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--disable-features=IntensiveWakeUpThrottling',
    '--autoplay-policy=no-user-gesture-required', '--window-size=1400,1000', 'about:blank')
  $p = Start-Process -FilePath $chrome -ArgumentList $args -PassThru
  for ($i = 0; $i -lt 50; $i++) { try { Invoke-RestMethod "http://127.0.0.1:$Port/json/version" | Out-Null; return $p } catch { Start-Sleep -Milliseconds 200 } }
  throw 'Chrome startet nicht'
}

function Open-Tab([string]$Url, [int]$W = 1400, [int]$H = 1000, [switch]$Handy) {
  $t = Invoke-RestMethod -Method Put "http://127.0.0.1:$($script:CdpPort)/json/new?about:blank"
  $ws = New-Object System.Net.WebSockets.ClientWebSocket
  $ws.ConnectAsync([Uri]$t.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait()
  $tab = @{ ws = $ws; id = 0; targetId = $t.id }
  Send-Cdp $tab 'Page.enable' @{} | Out-Null
  Send-Cdp $tab 'Page.addScriptToEvaluateOnNewDocument' @{ source = "window.__fehler=[];addEventListener('error',function(e){__fehler.push(String(e.message))});addEventListener('unhandledrejection',function(e){__fehler.push('promise: '+String(e.reason))});window.confirm=function(){return true};window.alert=function(m){__fehler.push('alert: '+m)};" } | Out-Null
  if ($Handy) {
    Send-Cdp $tab 'Emulation.setDeviceMetricsOverride' @{ width = $W; height = $H; deviceScaleFactor = 2; mobile = $true } | Out-Null
    Send-Cdp $tab 'Emulation.setTouchEmulationEnabled' @{ enabled = $true; maxTouchPoints = 5 } | Out-Null
  } else {
    Send-Cdp $tab 'Emulation.setDeviceMetricsOverride' @{ width = $W; height = $H; deviceScaleFactor = 1; mobile = $false } | Out-Null
  }
  Send-Cdp $tab 'Page.navigate' @{ url = $Url } | Out-Null
  Wait-Js $tab "document.readyState === 'complete'" 20 | Out-Null
  return $tab
}

function Receive-Msg($tab, [int]$TimeoutSec = 60) {
  $buf = New-Object byte[] 1048576
  $ms = New-Object System.IO.MemoryStream
  $cts = New-Object System.Threading.CancellationTokenSource([TimeSpan]::FromSeconds($TimeoutSec))
  do {
    $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $buf)
    $r = $tab.ws.ReceiveAsync($seg, $cts.Token).GetAwaiter().GetResult()
    $ms.Write($buf, 0, $r.Count)
  } while (-not $r.EndOfMessage)
  return [System.Text.Encoding]::UTF8.GetString($ms.ToArray())
}

function Send-Cdp($tab, [string]$Method, $Params = @{}, [int]$TimeoutSec = 60) {
  $tab.id++
  $id = $tab.id
  $json = @{ id = $id; method = $Method; params = $Params } | ConvertTo-Json -Depth 20 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $seg = New-Object System.ArraySegment[byte] -ArgumentList @(, $bytes)
  $tab.ws.SendAsync($seg, [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [Threading.CancellationToken]::None).Wait()
  while ($true) {
    $txt = Receive-Msg $tab $TimeoutSec
    $m = $txt | ConvertFrom-Json
    if ($m.method -eq 'Page.javascriptDialogOpening') {
      $tab.id++
      $j2 = @{ id = $tab.id; method = 'Page.handleJavaScriptDialog'; params = @{ accept = $true } } | ConvertTo-Json -Compress
      $b2 = [System.Text.Encoding]::UTF8.GetBytes($j2)
      $tab.ws.SendAsync((New-Object System.ArraySegment[byte] -ArgumentList @(, $b2)), [System.Net.WebSockets.WebSocketMessageType]::Text, $true, [Threading.CancellationToken]::None).Wait()
      continue
    }
    if ($m.id -eq $id) { return $m }
  }
}

function Js($tab, [string]$Expr) {
  $r = Send-Cdp $tab 'Runtime.evaluate' @{ expression = "(async () => { return ($Expr); })()"; awaitPromise = $true; returnByValue = $true }
  if ($r.result.exceptionDetails) { return "EXCEPTION: " + $r.result.exceptionDetails.exception.description }
  return $r.result.result.value
}

function Wait-Js($tab, [string]$Expr, [int]$TimeoutSec = 20) {
  $ende = (Get-Date).AddSeconds($TimeoutSec)
  while ((Get-Date) -lt $ende) {
    try { $v = Js $tab "!!($Expr)"; if ($v -eq $true) { return $true } } catch { }
    Start-Sleep -Milliseconds 300
  }
  return $false
}

function Save-Shot($tab, [string]$Datei) {
  $r = Send-Cdp $tab 'Page.captureScreenshot' @{ format = 'png' }
  [System.IO.File]::WriteAllBytes($Datei, [Convert]::FromBase64String($r.result.data))
}

function Reload-Tab($tab) {
  Send-Cdp $tab 'Page.reload' @{ ignoreCache = $true } | Out-Null
  Start-Sleep -Milliseconds 500
  Wait-Js $tab "document.readyState === 'complete'" 20 | Out-Null
}

$script:fehlerZahl = 0; $script:okZahl = 0
function Check([string]$Name, $Ok, $Info = '') {
  if ($Ok) { $script:okZahl++; Write-Host ("OK      " + $Name + $(if ($Info) { "  -> $Info" } else { '' })) }
  else { $script:fehlerZahl++; Write-Host ("FEHLER  " + $Name + $(if ($Info) { "  -> $Info" } else { '' })) -ForegroundColor Red }
}
