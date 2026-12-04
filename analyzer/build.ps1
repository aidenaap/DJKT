# Builds analyzer/dist/audio-analyzer/audio-analyzer.exe, which electron-builder ships in resources/analyzer.
# Needs Python 3.13 x64. Run from the repository root: powershell -File analyzer/build.ps1
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
  if (-not (Test-Path .venv)) { py -3.13 -m venv .venv }
  .\.venv\Scripts\python -m pip install --disable-pip-version-check -q -r requirements.txt
  .\.venv\Scripts\python -m unittest discover -s tests
  .\.venv\Scripts\pyinstaller audio-analyzer.spec --noconfirm
} finally {
  Pop-Location
}
