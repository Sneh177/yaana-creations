# Captures preview PNGs of every prototype screen with headless Edge (local review only).
# Needs the prototype server running: node design/serve.mjs
# Phone widths are checked in a real browser: headless Edge will not lay out narrower than ~500 px.
param([string[]]$Only)
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { $edge = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }
$out = Join-Path $PSScriptRoot 'previews'
New-Item -ItemType Directory -Force $out | Out-Null
$profile = Join-Path $env:TEMP 'yc-edge-shot'
$shots = @()
foreach ($o in 'a', 'b', 'c') { foreach ($s in 'pos', 'dashboard', 'products', 'login', 'brand') { $shots += , @("$o-$s", "option-$o.html#$s", 1440, 934) } }
$shots += , @('b-pos-tablet', 'option-b.html#pos', 1024, 768)
$shots += , @('index', 'index.html', 1440, 1900)
foreach ($s in $shots) {
  if ($Only -and ($Only -notcontains $s[0])) { continue }
  $file = Join-Path $out "$($s[0]).png"
  & $edge --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$profile" --window-size="$($s[2]),$($s[3])" --virtual-time-budget=5000 --screenshot="$file" "http://127.0.0.1:5178/prototypes/$($s[1])" 2>$null | Out-Null
  $ok = 'FAILED'; if (Test-Path $file) { $ok = 'ok' }
  "{0,-18} {1}" -f $s[0], $ok
}
