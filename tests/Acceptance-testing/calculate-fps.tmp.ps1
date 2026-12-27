$tempCsv = Join-Path $env:TEMP 'sprint6-counts.csv'
$containerCounts = 'uth-seatsense-cv-1:/tmp/sprint6-output-fps/9e11668e-108f-405b-a590-f0921cb86e61/counts.csv'
docker cp $containerCounts $tempCsv
if ($LASTEXITCODE -ne 0) { throw 'Could not copy temporary CV counts for aggregation' }

$frameRows = Import-Csv $tempCsv
$firstFrame = [DateTimeOffset]::Parse($frameRows[0].recorded_at).ToUniversalTime()
$measureStart = $firstFrame.AddSeconds(60)
$measureEnd = $measureStart.AddSeconds(60)
$perSecond = @{}
for ($second = 0; $second -lt 60; $second++) { $perSecond[$second] = 0 }
foreach ($frameRow in $frameRows) {
    $recorded = [DateTimeOffset]::Parse($frameRow.recorded_at).ToUniversalTime()
    if ($recorded -ge $measureStart -and $recorded -lt $measureEnd) {
        $bucket = [int][Math]::Floor(($recorded - $measureStart).TotalSeconds)
        if ($bucket -ge 0 -and $bucket -lt 60) { $perSecond[$bucket]++ }
    }
}

$fpsValues = @(0..59 | ForEach-Object { $perSecond[$_] })
$sortedFps = @($fpsValues | Sort-Object)
$medianFps = ($sortedFps[29] + $sortedFps[30]) / 2
$fpsRows = @('bin,bin_start_utc,frames_completed,fps')
for ($second = 0; $second -lt 60; $second++) {
    $binTime = $measureStart.AddSeconds($second).ToString('o')
    $fpsRows += "$($second + 1),$binTime,$($perSecond[$second]),$($perSecond[$second])"
}
Set-Content -Encoding utf8 'docs/test-reports/sprint6-fps-1s.csv' $fpsRows
[pscustomobject]@{
    first_frame_utc = $firstFrame.ToString('o')
    measurement_start_utc = $measureStart.ToString('o')
    measurement_end_utc = $measureEnd.ToString('o')
    bins = $fpsValues.Count
    total_frames = ($fpsValues | Measure-Object -Sum).Sum
    median_fps = $medianFps
    min_fps = ($fpsValues | Measure-Object -Minimum).Minimum
    max_fps = ($fpsValues | Measure-Object -Maximum).Maximum
} | ConvertTo-Json -Compress
Remove-Item -LiteralPath $tempCsv -Force
