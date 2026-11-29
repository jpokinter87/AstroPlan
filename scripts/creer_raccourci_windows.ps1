# Crée sous Windows un raccourci « AstroPlan » (Bureau + menu Démarrer) avec son icône.
# À exécuter une seule fois depuis le dossier AstroPlan (PowerShell) :
#   powershell -ExecutionPolicy Bypass -File scripts\creer_raccourci_windows.ps1

$ErrorActionPreference = "Stop"

$RepoDir = Split-Path -Parent $PSScriptRoot
if (-not (Test-Path (Join-Path $RepoDir "pyproject.toml"))) {
    Write-Error "Dossier AstroPlan introuvable ($RepoDir)."
    exit 1
}

$IconPath = Join-Path $RepoDir "src\astroplan\assets\icons\astroplan.ico"
$LaunchDir = Join-Path $env:LOCALAPPDATA "AstroPlan"
$LaunchCmd = Join-Path $LaunchDir "lancer_astroplan.cmd"

New-Item -ItemType Directory -Force -Path $LaunchDir | Out-Null

# Doubler les % éventuels dans le chemin pour l'interpréteur cmd.exe
$RepoDirBatch = $RepoDir.Replace("%", "%%")

$CmdContent = @"
@echo off
chcp 65001 >nul
title AstroPlan
set "URL=http://127.0.0.1:8765"

curl.exe -s -o nul --max-time 2 "%URL%/api/health"
if %errorlevel%==0 (
    echo AstroPlan tourne deja : ouverture du navigateur.
    start "" "%URL%"
    exit /b 0
)

cd /d "$RepoDirBatch" || (
    echo Dossier AstroPlan introuvable : "$RepoDirBatch"
    pause
    exit /b 1
)

where uv >nul 2>&1
if errorlevel 1 (
    echo uv est introuvable. Installez-le ^(voir README^), puis relancez.
    pause
    exit /b 1
)

uv run astroplan
if errorlevel 1 (
    echo.
    echo AstroPlan s'est arrete avec une erreur.
    pause
)
"@

# UTF-8 sans BOM : compatible avec chcp 65001 et les chemins contenant des accents
[System.IO.File]::WriteAllText($LaunchCmd, $CmdContent, [System.Text.UTF8Encoding]::new($false))

$WshShell = New-Object -ComObject WScript.Shell
$Targets = @(
    (Join-Path ([Environment]::GetFolderPath("Desktop")) "AstroPlan.lnk"),
    (Join-Path ([Environment]::GetFolderPath("Programs")) "AstroPlan.lnk")
)

foreach ($ShortcutPath in $Targets) {
    $Shortcut = $WshShell.CreateShortcut($ShortcutPath)
    $Shortcut.TargetPath = $LaunchCmd
    $Shortcut.WorkingDirectory = $RepoDir
    $Shortcut.Description = "Planificateur d'astrophotographie en ciel profond"
    if (Test-Path $IconPath) {
        $Shortcut.IconLocation = "$IconPath,0"
    }
    $Shortcut.Save()
    Write-Host "Raccourci cree : $ShortcutPath"
}

Write-Host "Double-cliquez sur l'icone AstroPlan sur votre bureau pour lancer l'application."
