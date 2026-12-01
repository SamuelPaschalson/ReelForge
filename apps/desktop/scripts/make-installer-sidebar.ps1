$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

$root = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$sourcePath = Join-Path $root 'apps\web\images\campaign\RinDrow Creator Studio Poster.png'
$targetPath = Join-Path $root 'apps\desktop\assets\installer-sidebar.bmp'
$source = [System.Drawing.Image]::FromFile($sourcePath)
$target = [System.Drawing.Bitmap]::new(164, 314, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$graphics = [System.Drawing.Graphics]::FromImage($target)
try {
    $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
    $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
    $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality

    $ratio = 164.0 / 314.0
    if (($source.Width / [double]$source.Height) -gt $ratio) {
        $cropHeight = [double]$source.Height
        $cropWidth = $cropHeight * $ratio
        $cropX = ($source.Width - $cropWidth) / 2
        $cropY = 0.0
    } else {
        $cropWidth = [double]$source.Width
        $cropHeight = $cropWidth / $ratio
        $cropX = 0.0
        $cropY = ($source.Height - $cropHeight) / 2
    }
    $src = [System.Drawing.Rectangle]::new([int][Math]::Round($cropX), [int][Math]::Round($cropY), [int][Math]::Round($cropWidth), [int][Math]::Round($cropHeight))
    $dst = [System.Drawing.Rectangle]::new(0, 0, 164, 314)
    $graphics.DrawImage($source, $dst, $src, [System.Drawing.GraphicsUnit]::Pixel)
    $shade = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(34, 11, 7, 32))
    try { $graphics.FillRectangle($shade, 0, 0, 164, 314) } finally { $shade.Dispose() }
    $target.Save($targetPath, [System.Drawing.Imaging.ImageFormat]::Bmp)
} finally {
    $graphics.Dispose()
    $target.Dispose()
    $source.Dispose()
}
Write-Output "Created $targetPath"
