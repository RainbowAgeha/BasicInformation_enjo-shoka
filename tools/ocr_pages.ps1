# Windows built-in OCR (Japanese): reads <work_dir>\<exam id>\pNN.png and writes line positions to ocr.json
# usage: powershell -ExecutionPolicy Bypass -File ocr_pages.ps1 <work_dir>
param([Parameter(Mandatory = $true)][string]$WorkDir)

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    })[0]
function Wait-WinRt($op, $type) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    $task.Wait() | Out-Null
    $task.Result
}

$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language 'ja'))
if (-not $engine) { throw 'Japanese OCR is not available. Add Japanese optical character recognition in Windows language settings.' }

foreach ($dir in Get-ChildItem -Directory $WorkDir) {
    $pngs = Get-ChildItem $dir.FullName -Filter 'p*.png' | Sort-Object Name
    if (-not $pngs) { continue }
    $pages = New-Object System.Collections.ArrayList
    foreach ($png in $pngs) {
        $file = Wait-WinRt ([Windows.Storage.StorageFile]::GetFileFromPathAsync($png.FullName)) ([Windows.Storage.StorageFile])
        $stream = Wait-WinRt ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
        $decoder = Wait-WinRt ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
        $bitmap = Wait-WinRt ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
        $result = Wait-WinRt ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
        $stream.Dispose()
        $lines = New-Object System.Collections.ArrayList
        foreach ($line in $result.Lines) {
            $x = 1e9; $y = 1e9
            foreach ($w in $line.Words) {
                $r = $w.BoundingRect
                if ($r.X -lt $x) { $x = $r.X }
                if ($r.Y -lt $y) { $y = $r.Y }
            }
            [void]$lines.Add([ordered]@{ t = $line.Text; x = [math]::Round($x); y = [math]::Round($y) })
        }
        $pageNo = [int]($png.BaseName.Substring(1))
        [void]$pages.Add([ordered]@{ page = $pageNo; lines = $lines })
    }
    $json = ConvertTo-Json -InputObject $pages -Depth 6 -Compress
    [IO.File]::WriteAllText((Join-Path $dir.FullName 'ocr.json'), $json, (New-Object Text.UTF8Encoding $false))
    "{0}: {1} pages" -f $dir.Name, $pages.Count
}
