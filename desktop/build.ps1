$ErrorActionPreference = "Stop"
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
    & npm run desktop:build
    if ($LASTEXITCODE -ne 0) { throw "Electron Builder packaging failed." }
} finally { Pop-Location }
