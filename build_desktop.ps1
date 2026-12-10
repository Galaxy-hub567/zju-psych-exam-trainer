# Build UniSprint Studio standalone Windows Desktop Software (.exe) on D: drive
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $Root

$VenvPy = Join-Path $Root ".venv-desktop\Scripts\python.exe"
if (!(Test-Path $VenvPy)) {
    throw "Desktop venv not found at $VenvPy"
}

Write-Host "[1/4] Generating multi-res Windows icon..."
& $VenvPy (Join-Path $Root "scripts\generate_app_icon.py")
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

Write-Host "[2/4] Cleaning previous build/release output (preserving UserData)..."
$BuildWork = Join-Path $Root "build_desktop"
$ReleaseDir = Join-Path $Root "release"
$AppOutDir = Join-Path $ReleaseDir "UniSprintStudio"
$UserDataDir = Join-Path $AppOutDir "UserData"
$UserDataBackup = Join-Path $ReleaseDir "_UserData_Preserve"
if (Test-Path $UserDataDir) {
    if (Test-Path $UserDataBackup) { Remove-Item -Recurse -Force $UserDataBackup }
    Move-Item -Path $UserDataDir -Destination $UserDataBackup -Force
    Write-Host "  Preserved existing UserData (DB + saved preferences)!"
}

try {
    if (Test-Path $BuildWork) { Remove-Item -Recurse -Force $BuildWork }
    New-Item -ItemType Directory -Force -Path $ReleaseDir | Out-Null
    $StageDist = Join-Path $BuildWork "dist"
    $StageAppDir = Join-Path $StageDist "UniSprintStudio"

    Write-Host "[3/4] Packaging UniSprintStudio.exe via PyInstaller (--onedir --windowed)..."
    $env:PYINSTALLER_CONFIG_DIR = "D:\AntigravityProjects\.pyinstaller-cache"
    $ArgsList = @(
        "-m", "PyInstaller",
        "--noconfirm",
        "--clean",
        "--onedir",
        "--windowed",
        "--name", "UniSprintStudio",
        "--icon", (Join-Path $Root "assets\icon.ico"),
        "--distpath", $StageDist,
        "--workpath", $BuildWork,
        "--specpath", $BuildWork,
        "--add-data", "$Root\frontend\dist;frontend\dist",
        "--add-data", "$Root\data\seed.json;data",
        "--add-data", "$Root\data\micro_lessons.json;data",
        "--add-data", "$Root\data\glossary.json;data",
        "--add-data", "$Root\data\exam_papers.json;data",
        "--add-data", "$Root\data\slides_catalog.json;data",
        "--add-data", "$Root\data\past_exams_archive.json;data",
        "--add-data", "$Root\data\cheatsheets.json;data",
        "--add-data", "$Root\data\videos_seed.json;data",
        "--add-data", "$Root\data\generated_videos.json;data",
        "--add-data", "$Root\data\lecture_transcripts.json;data",
        "--add-data", "$Root\data\senior_vault.json;data",
        "--add-data", "$Root\data\senior_docs;data\senior_docs",
        "--add-data", "$Root\static;static",
        "--add-data", "$Root\assets\icon.ico;assets",
        "--add-data", "D:\AntigravityProjects\.tts-models\matcha-icefall-zh-baker;tts_models\matcha-icefall-zh-baker",
        "--add-data", "D:\AntigravityProjects\.tts-models\vocos-22khz-univ.onnx;tts_models",
        "--hidden-import", "webview.platforms.edgechromium",
        "--hidden-import", "webview.platforms.winforms",
        "--hidden-import", "clr",
        "--hidden-import", "pymupdf",
        "--hidden-import", "fitz",
        "--hidden-import", "docx",
        "--hidden-import", "pptx",
        "--hidden-import", "video_engine",
        "--hidden-import", "deck_engine",
        "--collect-all", "webview",
        "--collect-all", "pythonnet",
        "--collect-all", "clr_loader",
        "--collect-all", "sherpa_onnx",
        "--collect-all", "imageio_ffmpeg",
        "--exclude-module", "tkinter",
        "--exclude-module", "unittest",
        "--exclude-module", "pytest",
        "--exclude-module", "matplotlib",
        "--exclude-module", "scipy",
        (Join-Path $Root "desktop_app.py")
    )

    & $VenvPy @ArgsList
    if ($LASTEXITCODE -ne 0) { throw "PyInstaller exited with code $LASTEXITCODE" }

    Write-Host "[4/4] Installing staged bundle into release & creating Portable ZIP..."
    $ShortcutHelper = @'
$WshShell = New-Object -ComObject WScript.Shell
$Desktop = [Environment]::GetFolderPath("Desktop")
$Shortcut = $WshShell.CreateShortcut((Join-Path $Desktop "UniSprint Studio.lnk"))
$ExePath = Join-Path $PSScriptRoot "UniSprintStudio.exe"
$Shortcut.TargetPath = $ExePath
$Shortcut.WorkingDirectory = $PSScriptRoot
$Shortcut.IconLocation = "$ExePath,0"
$Shortcut.Description = "UniSprint Studio - 大学专业课速通工作台（离线独立桌面版）"
$Shortcut.Save()
Write-Host "已成功在桌面创建 UniSprint Studio 快捷方式！"
'@
    Set-Content -Path (Join-Path $StageAppDir "创建桌面快捷方式.ps1") -Value $ShortcutHelper -Encoding UTF8

    $ZipPath = Join-Path $ReleaseDir "UniSprintStudio-Windows-Portable.zip"
    if (Test-Path $ZipPath) { Remove-Item -Force $ZipPath }
    Compress-Archive -Path $StageAppDir -DestinationPath $ZipPath -CompressionLevel Optimal

    New-Item -ItemType Directory -Force -Path $AppOutDir | Out-Null
    Get-ChildItem -Path $AppOutDir -Force -ErrorAction SilentlyContinue | Where-Object { $_.Name -ne "UserData" } | Remove-Item -Recurse -Force
    Get-ChildItem -Path $StageAppDir -Force | ForEach-Object {
        Move-Item -Path $_.FullName -Destination (Join-Path $AppOutDir $_.Name) -Force
    }
} finally {
    if (Test-Path $UserDataBackup) {
        New-Item -ItemType Directory -Force -Path $AppOutDir | Out-Null
        if (!(Test-Path $UserDataDir)) {
            Move-Item -Path $UserDataBackup -Destination $UserDataDir -Force
            Write-Host "  Restored preserved UserData back into $UserDataDir"
        }
    }
}

Write-Host "BUILD COMPLETE: $AppOutDir\UniSprintStudio.exe"
Write-Host "PORTABLE ZIP:   $ZipPath"
