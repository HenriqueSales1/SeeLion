param(
    [string]$Version,
    [string]$TargetDir,
    [ValidatePattern('^[0-9A-Fa-f]{40}$')]
    [string]$SigningThumbprint
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$app = Join-Path $root 'src-tauri'
$config = Get-Content -LiteralPath (Join-Path $app 'tauri.distribution.conf.json') -Raw | ConvertFrom-Json
if (-not $Version) { $Version = $config.version }
if ($Version -notmatch '^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$') { throw 'Versão inválida.' }
if (-not $TargetDir) { $TargetDir = Join-Path $PSScriptRoot 'build/tauri-target' }
$TargetDir = [IO.Path]::GetFullPath($TargetDir)

$iscc = @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
    "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 não encontrado. Instale com: winget install JRSoftware.InnoSetup' }

function Set-SeeLionSignature([string]$File) {
    $argsSign = @('sign', '/sha1', $SigningThumbprint, '/fd', 'SHA256',
        '/tr', 'http://timestamp.digicert.com', '/td', 'SHA256')
    if ($machineStore) { $argsSign += '/sm' }
    & $signTool @argsSign $File
    if ($LASTEXITCODE -ne 0) { throw "Falha ao assinar $File" }
    $verified = Get-AuthenticodeSignature -LiteralPath $File
    if ($verified.Status -ne 'Valid' -or !$verified.TimeStamperCertificate -or
        $verified.SignerCertificate.Thumbprint -ne $SigningThumbprint) {
        throw "Não foi possível validar a assinatura de $File"
    }
}

if ($SigningThumbprint) {
    $cert = Get-ChildItem Cert:\CurrentUser\My, Cert:\LocalMachine\My -CodeSigningCert |
        Where-Object { $_.Thumbprint -eq $SigningThumbprint -and $_.HasPrivateKey } |
        Select-Object -First 1
    if (!$cert -or $cert.NotAfter -le (Get-Date) -or $cert.NotBefore -gt (Get-Date)) {
        throw 'Certificado de assinatura válido com chave privada não encontrado.'
    }
    $machineStore = $cert.PSParentPath -like '*\LocalMachine\My'
    $sdk = Join-Path ([Environment]::GetFolderPath('ProgramFilesX86')) 'Windows Kits\10\bin'
    $signTool = Get-ChildItem "$sdk\*\x64\signtool.exe" -ErrorAction SilentlyContinue |
        Sort-Object FullName -Descending | Select-Object -First 1 -ExpandProperty FullName
    if (!$signTool) { throw 'Instale o SignTool do Windows SDK.' }
} else {
    Write-Warning 'Build sem assinatura digital. Para assinar, informe -SigningThumbprint.'
}

$cache = Join-Path $PSScriptRoot '.cache'
[void](New-Item -ItemType Directory -Path $cache -Force)
$bootstrapper = Join-Path $cache 'MicrosoftEdgeWebview2Setup.exe'
if (-not (Test-Path -LiteralPath $bootstrapper -PathType Leaf)) {
    Write-Host 'Obtendo o bootstrapper oficial do Microsoft Edge WebView2...'
    Invoke-WebRequest -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrapper
}
$signature = Get-AuthenticodeSignature -LiteralPath $bootstrapper
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'CN=Microsoft Corporation(?:,|$)') {
    throw "A assinatura do bootstrapper não é válida ($($signature.Status)). Verifique o arquivo em $cache."
}

$previousVersion = $env:SYSMON_PACKAGE_VERSION
try {
    $env:SYSMON_PACKAGE_VERSION = $Version
    Write-Host "Compilando SeeLion $Version para distribuição..."
    cargo build --manifest-path (Join-Path $app 'Cargo.toml') --release --features distribution --locked --target-dir $TargetDir
    if ($LASTEXITCODE -ne 0) { throw 'cargo build falhou' }
} finally {
    $env:SYSMON_PACKAGE_VERSION = $previousVersion
}

$binary = Join-Path $TargetDir 'release/seelion.exe'
if (-not (Test-Path -LiteralPath $binary -PathType Leaf)) { throw 'Executável Tauri não encontrado.' }
$outputDir = Join-Path $PSScriptRoot 'output'
$stage = $outputDir
if ($SigningThumbprint) {
    $stage = Join-Path $cache ([guid]::NewGuid().ToString('N'))
    [void](New-Item -ItemType Directory -Path $stage)
    Copy-Item -LiteralPath $binary -Destination $stage
    $binary = Join-Path $stage 'seelion.exe'
    Set-SeeLionSignature $binary
}
Write-Host "Gerando instalador $Version..."
& $iscc "/O$stage" "/DAppVersion=$Version" "/DAppBinary=$binary" "/DWebViewBootstrapper=$bootstrapper" (Join-Path $PSScriptRoot 'seelion.iss')
if ($LASTEXITCODE -ne 0) { throw 'ISCC falhou' }
$setup = Join-Path $stage "SeeLion-Setup-$Version.exe"
if (!(Test-Path -LiteralPath $setup -PathType Leaf)) { throw 'Instalador não encontrado.' }
if ($SigningThumbprint) {
    Set-SeeLionSignature $setup
    [void](New-Item -ItemType Directory -Path $outputDir -Force)
    Move-Item -LiteralPath $setup -Destination $outputDir -Force
    Remove-Item -LiteralPath $binary
    Remove-Item -LiteralPath $stage
}
Write-Host "Pronto: installer\output\SeeLion-Setup-$Version.exe"
