param(
    [string]$InputJson = 'D:\English\cet6-app\dist\data\words.json',
    [string]$OutputDirectory = 'C:\Users\Administrator\AppData\Local\Temp\cet6-audio-assets',
    [string]$Ffmpeg = 'D:\develop\Python\Scripts\ffmpeg.exe'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Speech
$voiceName = 'Microsoft Zira Desktop'
$startedUtc = [DateTime]::UtcNow
$source = Get-Content -LiteralPath $InputJson -Raw -Encoding UTF8 | ConvertFrom-Json
$words = @($source.words)
$waveDirectory = Join-Path $OutputDirectory 'wav'
New-Item -ItemType Directory -Path $OutputDirectory, $waveDirectory -Force | Out-Null
$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer
$synth.SelectVoice($voiceName)
$synth.Rate = -1
$synth.Volume = 100
$audioFormat = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(22050, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$uniqueWords = New-Object 'System.Collections.Generic.Dictionary[string,int]' ([StringComparer]::Ordinal)
$pending = New-Object System.Collections.ArrayList
$entries = New-Object System.Collections.ArrayList

function Complete-ReadyEncoders([bool]$WaitForAll) {
    do {
        for ($index = $pending.Count - 1; $index -ge 0; $index--) {
            $job = $pending[$index]
            if ($job.Process.HasExited) {
                $errorText = $job.Process.StandardError.ReadToEnd()
                $exitCode = $job.Process.ExitCode
                $job.Process.Dispose()
                if ($exitCode -ne 0) { throw "ffmpeg failed for ID $($job.Id): $errorText" }
                $pending.RemoveAt($index)
            }
        }
        if (($WaitForAll -and $pending.Count -gt 0) -or $pending.Count -ge 4) {
            Start-Sleep -Milliseconds 20
        }
    } while (($WaitForAll -and $pending.Count -gt 0) -or $pending.Count -ge 4)
}

try {
    foreach ($entry in $words) {
        $id = [int]$entry.id
        $word = [string]$entry.word
        $reuseId = $null
        if ($uniqueWords.ContainsKey($word)) {
            $reuseId = $uniqueWords[$word]
        } else {
            $uniqueWords.Add($word, $id)
            $wavPath = Join-Path $waveDirectory "$id.wav"
            $mp3Path = Join-Path $OutputDirectory "$id.mp3"
            $synth.SetOutputToWaveFile($wavPath, $audioFormat)
            $synth.Speak($word)
            $synth.SetOutputToNull()
            Complete-ReadyEncoders $false
            $processInfo = New-Object System.Diagnostics.ProcessStartInfo
            $processInfo.FileName = $Ffmpeg
            $processInfo.Arguments = '-hide_banner -loglevel error -nostdin -y -i "' + $wavPath + '" -map_metadata -1 -ac 1 -ar 22050 -codec:a libmp3lame -b:a 64k "' + $mp3Path + '"'
            $processInfo.UseShellExecute = $false
            $processInfo.CreateNoWindow = $true
            $processInfo.RedirectStandardError = $true
            $process = New-Object System.Diagnostics.Process
            $process.StartInfo = $processInfo
            if (-not $process.Start()) { throw "Could not start ffmpeg for ID $id" }
            $null = $pending.Add([pscustomobject]@{ Id = $id; Process = $process })
        }
        $null = $entries.Add([ordered]@{ id = $id; text = $word; file = "$id.mp3"; reusedFromId = $reuseId })
        if (($entries.Count % 50) -eq 0) {
            Write-Output "Synthesized $($entries.Count)/$($words.Count) entries"
        }
    }
    Complete-ReadyEncoders $true
    foreach ($entry in $entries) {
        if ($null -ne $entry.reusedFromId) {
            Copy-Item -LiteralPath (Join-Path $OutputDirectory "$($entry.reusedFromId).mp3") -Destination (Join-Path $OutputDirectory $entry.file) -Force
        }
    }
} finally {
    $synth.Dispose()
}

$manifest = [ordered]@{
    generatedAtUtc = [DateTime]::UtcNow.ToString('o')
    generationMethod = 'Offline Windows System.Speech.Synthesis.SpeechSynthesizer; lossless WAV source encoded to MP3 using FFmpeg libmp3lame'
    voice = $voiceName
    language = 'en-US'
    rate = -1
    volume = 100
    sampleRateHz = 22050
    channels = 1
    bitrateBps = 64000
    inputJson = $InputJson
    sourceJsonSha256 = (Get-FileHash -LiteralPath $InputJson -Algorithm SHA256).Hash.ToLowerInvariant()
    wordCount = $words.Count
    uniqueTextCount = $uniqueWords.Count
    generationElapsedSeconds = [Math]::Round(([DateTime]::UtcNow - $startedUtc).TotalSeconds, 2)
    entries = $entries.ToArray()
}
$manifest | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath (Join-Path $OutputDirectory 'manifest.json') -Encoding UTF8
Write-Output "DONE: $($words.Count) MP3 files from $($uniqueWords.Count) distinct texts. Manifest saved."
