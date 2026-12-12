# Convert build/icon-src.png into a multi-size Windows icon.ico
# Uses only System.Drawing (.NET built-in) - no npm packages, no ImageMagick.
# Keep this file ASCII-only: Windows PowerShell 5.1 reads scripts as GBK by default,
# and non-ASCII comments would corrupt the parser.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = Split-Path -Parent $PSScriptRoot
$src  = Join-Path $root 'build\icon-src.png'
$dst  = Join-Path $root 'build\icon.ico'

if (-not (Test-Path $src)) { throw "Source image not found: $src" }

$sizes = @(16, 24, 32, 48, 64, 128, 256)
$images = @()

$orig = [System.Drawing.Image]::FromFile($src)
Write-Host ("Source: {0}x{1}" -f $orig.Width, $orig.Height)

foreach ($s in $sizes) {
  $bmp = New-Object System.Drawing.Bitmap $s, $s
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
  $g.SmoothingMode     = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
  $g.PixelOffsetMode   = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
  $g.Clear([System.Drawing.Color]::Transparent)
  $g.DrawImage($orig, 0, 0, $s, $s)
  $g.Dispose()

  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png)
  $bmp.Dispose()
  $images += ,@{ Size = $s; Data = $ms.ToArray() }
  $ms.Dispose()
}
$orig.Dispose()

# ICO layout: 6-byte header + 16-byte entry per image + payloads (PNG embedded, Vista+)
$fs = [System.IO.File]::Create($dst)
$bw = New-Object System.IO.BinaryWriter($fs)

$bw.Write([UInt16]0)
$bw.Write([UInt16]1)
$bw.Write([UInt16]$images.Count)

$offset = 6 + (16 * $images.Count)
foreach ($img in $images) {
  $s = $img.Size
  $dim = if ($s -ge 256) { 0 } else { $s }
  $bw.Write([Byte]$dim)
  $bw.Write([Byte]$dim)
  $bw.Write([Byte]0)
  $bw.Write([Byte]0)
  $bw.Write([UInt16]1)
  $bw.Write([UInt16]32)
  $bw.Write([UInt32]$img.Data.Length)
  $bw.Write([UInt32]$offset)
  $offset += $img.Data.Length
}
foreach ($img in $images) { $bw.Write($img.Data) }

$bw.Flush(); $bw.Dispose(); $fs.Dispose()

$fi = Get-Item $dst
Write-Host ("Written: {0} ({1} KB, {2} sizes: {3})" -f $fi.FullName, [math]::Round($fi.Length/1KB,1), $images.Count, ($sizes -join '/'))
