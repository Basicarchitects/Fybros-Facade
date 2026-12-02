# Creates the Python tooling venv and installs the browser used by tools/compare.py.
# Usage (from the project root):  powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path $PSScriptRoot -Parent)
$py = (Get-Command py -ErrorAction SilentlyContinue)
if ($py) { py -3.12 -m venv .venv } else { python -m venv .venv }
& .\.venv\Scripts\python.exe -m pip install --upgrade pip
& .\.venv\Scripts\python.exe -m pip install -r tools/requirements.txt
& .\.venv\Scripts\python.exe -m playwright install chromium
Write-Host "Tooling ready. Next: npm install; npm run dev"
