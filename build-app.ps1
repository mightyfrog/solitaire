# Build script for standalone single-file Solitaire.exe (Windows WinForms + WebView2)
$ErrorActionPreference = "Stop"
$dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"

if (-not (Test-Path $csc)) {
  throw ".NET Framework C# compiler not found at $csc"
}

# Auto-fetch Microsoft.Web.WebView2 SDK DLLs from NuGet if missing
$coreDll = Join-Path $dir "Microsoft.Web.WebView2.Core.dll"
$winFormsDll = Join-Path $dir "Microsoft.Web.WebView2.WinForms.dll"
$loaderDll = Join-Path $dir "WebView2Loader.dll"

if (-not ((Test-Path $coreDll) -and (Test-Path $winFormsDll) -and (Test-Path $loaderDll))) {
  Write-Host "Downloading Microsoft.Web.WebView2 SDK from NuGet..."
  $nupkg = Join-Path $env:TEMP "Microsoft.Web.WebView2.1.0.2903.40.nupkg"
  Invoke-WebRequest -Uri "https://www.nuget.org/api/v2/package/Microsoft.Web.WebView2/1.0.2903.40" -OutFile $nupkg

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $zip = [System.IO.Compression.ZipFile]::OpenRead($nupkg)
  try {
    $targets = @(
      "lib/net462/Microsoft.Web.WebView2.Core.dll",
      "lib/net462/Microsoft.Web.WebView2.WinForms.dll",
      "runtimes/win-x64/native/WebView2Loader.dll"
    )
    foreach ($entryPath in $targets) {
      $entry = $zip.GetEntry($entryPath)
      $outPath = Join-Path $dir ([System.IO.Path]::GetFileName($entryPath))
      [System.IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $outPath, $true)
    }
  } finally {
    $zip.Dispose()
    Remove-Item $nupkg -ErrorAction SilentlyContinue
  }
}

& $csc `
  /nologo `
  /target:winexe `
  /platform:x64 `
  /optimize+ `
  "/win32icon:$dir\solitaire.ico" `
  "/out:$dir\Solitaire.exe" `
  "/resource:$coreDll,Microsoft.Web.WebView2.Core.dll" `
  "/resource:$winFormsDll,Microsoft.Web.WebView2.WinForms.dll" `
  "/resource:$loaderDll,WebView2Loader.dll" `
  "/resource:$dir\index.html,index.html" `
  "/resource:$dir\style.css,style.css" `
  "/resource:$dir\cards-art.js,cards-art.js" `
  "/resource:$dir\solitaire.js,solitaire.js" `
  "/resource:$dir\solitaire.ico,solitaire.ico" `
  /r:System.dll `
  /r:System.Drawing.dll `
  /r:System.Web.Extensions.dll `
  /r:System.Windows.Forms.dll `
  "/r:$coreDll" `
  "/r:$winFormsDll" `
  "$dir\SolitaireApp.cs"

if ($LASTEXITCODE -ne 0) {
  exit $LASTEXITCODE
}

$exeSize = (Get-Item "$dir\Solitaire.exe").Length
Write-Host "Built standalone $dir\Solitaire.exe successfully ($exeSize bytes)."
