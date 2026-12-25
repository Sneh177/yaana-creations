# Exports PNGs + favicon.ico from the SVG masters in design/brand/yaana-seal/svg (run make-kit.mjs first).
# Uses headless Edge to render (transparent background) and System.Drawing to resize. No extra software.
# Edge writes harmless noise to stderr; failures are caught by the Test-Path checks below.
Add-Type -AssemblyName System.Drawing
$kit = Join-Path $PSScriptRoot 'yaana-seal'
$svgDir = Join-Path $kit 'svg'; $png = Join-Path $kit 'png'
New-Item -ItemType Directory -Force $png | Out-Null
$tmp = Join-Path $env:TEMP 'yc-brand-export'; New-Item -ItemType Directory -Force $tmp | Out-Null
$edge = "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
if (-not (Test-Path $edge)) { $edge = "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe" }

function Render($svg, $w, $h, $outFile) {
  # Edge will not lay out narrower than ~500 px, so small sizes are rendered large and resized below.
  $src = ([Uri](Join-Path $svgDir $svg)).AbsoluteUri
  $html = Join-Path $tmp 'wrap.html'
  Set-Content $html -Encoding utf8 "<!DOCTYPE html><style>html,body{margin:0;background:transparent;overflow:hidden}img{width:${w}px;height:${h}px;display:block}</style><img src='$src'>"
  & $edge --headless=new --disable-gpu --hide-scrollbars --default-background-color=00000000 --allow-file-access-from-files `
    --user-data-dir="$tmp\profile" --window-size="$w,$h" --virtual-time-budget=2000 --screenshot="$outFile" ([Uri]$html).AbsoluteUri 2>$null | Out-Null
  if (-not (Test-Path $outFile)) { throw "render failed: $svg" }
}
function Resize($inFile, $size, $outFile) {
  $src = [Drawing.Image]::FromFile($inFile)
  $bmp = New-Object Drawing.Bitmap $size, $size
  $g = [Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'; $g.PixelOffsetMode = 'HighQuality'; $g.CompositingQuality = 'HighQuality'
  $g.DrawImage($src, 0, 0, $size, $size)
  $bmp.Save($outFile, [Drawing.Imaging.ImageFormat]::Png)
  $g.Dispose(); $bmp.Dispose(); $src.Dispose()
}

# Large masters
Render 'symbol.svg' 512 512 "$png\symbol-512.png"
Render 'symbol-dark.svg' 512 512 "$png\symbol-dark-512.png"
Render 'logo-horizontal.svg' 1320 512 "$png\logo-horizontal-1320.png"
Render 'logo-horizontal-dark.svg' 1320 512 "$png\logo-horizontal-dark-1320.png"
Render 'logo-stacked.svg' 512 704 "$png\logo-stacked-512.png"
Render 'logo-receipt.svg' 1320 512 "$png\logo-receipt-1320.png"
Render 'app-icon.svg' 512 512 "$png\icon-512.png"
Copy-Item "$png\icon-512.png" "$png\icon-maskable-512.png"   # full-bleed square with an 80% safe zone = maskable
Render 'favicon.svg' 512 512 "$tmp\favicon-512.png"

# Sizes
Resize "$png\icon-512.png" 192 "$png\icon-192.png"
Resize "$png\icon-512.png" 180 "$png\apple-touch-icon.png"
foreach ($s in 16, 32, 48) { Resize "$tmp\favicon-512.png" $s "$png\favicon-$s.png" }

# favicon.ico with PNG-compressed 16/32/48 entries (supported by every current browser)
$imgs = 16, 32, 48 | ForEach-Object { , [IO.File]::ReadAllBytes("$png\favicon-$_.png") }
$ms = New-Object IO.MemoryStream; $bw = New-Object IO.BinaryWriter $ms
$bw.Write([uint16]0); $bw.Write([uint16]1); $bw.Write([uint16]3)
$offset = 6 + 16 * 3; $sizes = 16, 32, 48
for ($i = 0; $i -lt 3; $i++) {
  $bw.Write([byte]$sizes[$i]); $bw.Write([byte]$sizes[$i]); $bw.Write([byte]0); $bw.Write([byte]0)
  $bw.Write([uint16]1); $bw.Write([uint16]32); $bw.Write([uint32]$imgs[$i].Length); $bw.Write([uint32]$offset)
  $offset += $imgs[$i].Length
}
foreach ($b in $imgs) { $bw.Write($b) }
[IO.File]::WriteAllBytes((Join-Path $kit 'favicon.ico'), $ms.ToArray())
Copy-Item (Join-Path $svgDir 'favicon.svg') (Join-Path $kit 'favicon.svg')

Get-ChildItem $png, (Join-Path $kit 'favicon.ico') | ForEach-Object {
  if ($_.Extension -eq '.png') { $i = [Drawing.Image]::FromFile($_.FullName); $d = "$($i.Width)x$($i.Height)"; $i.Dispose() } else { $d = 'ico 16/32/48' }
  '{0,-30} {1,-12} {2,7:N0} B' -f $_.Name, $d, $_.Length
}
