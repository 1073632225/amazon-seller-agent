$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

# Keep an existing Ollama installation and its downloaded models.
$existing = Get-Command ollama -ErrorAction SilentlyContinue
$defaultExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
if ($existing -or (Test-Path $defaultExe)) {
    Write-Host 'Ollama is already installed; skipping.'
    exit 0
}

$installer = Join-Path $env:TEMP 'OllamaSetup.exe'
try {
    Invoke-WebRequest -Uri 'https://ollama.com/download/OllamaSetup.exe' -OutFile $installer
    $signature = Get-AuthenticodeSignature -FilePath $installer
    if ($signature.Status -ne 'Valid') {
        throw "Ollama installer signature verification failed: $($signature.Status)"
    }

    $process = Start-Process -FilePath $installer -ArgumentList '/VERYSILENT', '/NORESTART', '/SUPPRESSMSGBOXES' -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        throw "Ollama setup exited with code $($process.ExitCode)"
    }
    exit 0
}
catch {
    Write-Error $_
    exit 1
}
finally {
    Remove-Item $installer -Force -ErrorAction SilentlyContinue
}
