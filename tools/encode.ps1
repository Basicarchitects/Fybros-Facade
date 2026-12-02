# Encodes a PNG frame sequence (frame_00001.png …) to an H.264 MP4 that plays in VLC and on phones.
# Usage:  powershell -ExecutionPolicy Bypass -File tools/encode.ps1 -Frames out/walkthrough/tour_10s [-Out walkthrough_1080p.mp4] [-Fps 30]
# ffmpeg: from PATH, else the copy bundled with imageio-ffmpeg in .venv (pip install -r tools/requirements.txt).
param(
  [Parameter(Mandatory = $true)][string]$Frames,
  [string]$Out = '',
  [int]$Fps = 30
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$ff = (Get-Command ffmpeg -ErrorAction SilentlyContinue).Source
if (-not $ff) {
  $ff = Get-ChildItem (Join-Path $root '.venv\Lib\site-packages\imageio_ffmpeg\binaries') -Filter 'ffmpeg*.exe' -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $ff) { throw 'ffmpeg not found (install it, or: .venv\Scripts\python -m pip install imageio-ffmpeg)' }
$Frames = (Resolve-Path $Frames).Path
if (-not $Out) { $Out = Join-Path $Frames 'walkthrough_1080p.mp4' }
$n = (Get-ChildItem $Frames -Filter 'frame_*.png').Count
if ($n -eq 0) { throw "no frame_*.png in $Frames" }
Write-Host "encoding $n frames @ $Fps fps -> $Out"
# -map_metadata -1 / bitexact: no title, encoder or creation tags; filter_units drops the x264 settings SEI
& $ff -hide_banner -loglevel error -y `
  -framerate $Fps -start_number 1 -i (Join-Path $Frames 'frame_%05d.png') `
  -c:v libx264 -preset veryfast -crf 18 -pix_fmt yuv420p -movflags +faststart `
  -map_metadata -1 -fflags +bitexact -flags:v +bitexact -bsf:v filter_units=remove_types=6 `
  $Out
if ($LASTEXITCODE -ne 0) { throw "ffmpeg failed ($LASTEXITCODE)" }
Write-Host "wrote $Out"
