#Requires -Version 5.1
<#
.SYNOPSIS
    打包「星云工具箱」浏览器扩展（Edge / Chrome，MV3）。

.DESCRIPTION
    产物（默认落在 tools\nebula-toolbox\release-ext\）：
      nebula-toolbox-<version>.zip   解压态分发包（给别人「加载解压」用）
      nebula-toolbox-<version>.crx   签名包（企业策略安装 / 真自动更新用；需要本机有 Edge 或 Chrome）
      updates.xml                    自更新清单（codebase 指向你服务器上的 crx）
      latest.json                    版本探测文件（扩展每 6 小时拉它判断有没有新版）

.EXAMPLE
    pwsh -File scripts\pack-extension.ps1
    pwsh -File scripts\pack-extension.ps1 -BaseUrl http://192.168.2.165/plugin -SkipCrx
    pwsh -File scripts\pack-extension.ps1 -SkipBuild      # 复用已有 dist-ext
#>
[CmdletBinding()]
param(
    # 服务器上放 crx / updates.xml / latest.json 的目录（写进 updates.xml 的 codebase）
    [string]$BaseUrl = 'http://192.168.2.165/plugin',
    # 输出目录（相对 scripts 的上一级）
    [string]$OutDir = '',
    # 扩展 ID：装过一次 crx 之后在 edge://extensions 能看到，填进来才对（留空则写占位符）
    [string]$AppId = '',
    # 复用已有 dist-ext，不重新构建
    [switch]$SkipBuild,
    # 不生成 crx（没有 Edge/Chrome 或只是想拿 zip 时用）
    [switch]$SkipCrx
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot          # tools\nebula-toolbox
if (-not $OutDir) { $OutDir = Join-Path $root 'release-ext' }

function Say($msg, $color = 'Gray') { Write-Host "  $msg" -ForegroundColor $color }

# ---------- ① 版本号（唯一真相：package.json） ----------
$pkgPath = Join-Path $root 'package.json'
$pkg = Get-Content $pkgPath -Raw -Encoding UTF8 | ConvertFrom-Json
$version = [string]$pkg.version
if (-not $version) { throw "package.json 里没有 version" }
Say "版本号：$version" 'Cyan'

# ---------- ② 构建 ----------
$dist = Join-Path $root 'dist-ext'
if (-not $SkipBuild) {
    Say '构建扩展（tsc 类型检查 + vite build -c vite.config.extension.ts）…'
    Push-Location $root
    try {
        # ★ 直接调 node + 本地 bin：不依赖 pnpm 在 PATH 里（沙箱/别的机器上常常没有），
        #   也不把原生命令接进管道（PS 5.1 下 `2>&1 |` 会抛 NativeCommandError）
        if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
            throw '找不到 node.exe —— 把 node 加进 PATH 再跑'
        }
        $tscBin = Join-Path $root 'node_modules\typescript\bin\tsc'
        $viteBin = Join-Path $root 'node_modules\vite\bin\vite.js'
        if (-not (Test-Path $viteBin)) { throw "缺 vite（$viteBin）—— 先 pnpm install" }

        if (Test-Path $tscBin) {
            & node $tscBin --noEmit -p tsconfig.json
            if ($LASTEXITCODE -ne 0) { throw "类型检查失败（exit $LASTEXITCODE）" }
        } else {
            Say '没装 typescript，跳过类型检查' 'Yellow'
        }

        & node $viteBin build -c vite.config.extension.ts
        if ($LASTEXITCODE -ne 0) { throw "构建失败（exit $LASTEXITCODE）" }
    } finally { Pop-Location }
} else {
    Say '跳过构建（-SkipBuild），复用 dist-ext' 'Yellow'
}

if (-not (Test-Path (Join-Path $dist 'manifest.json'))) {
    throw "dist-ext\manifest.json 不存在，先去掉 -SkipBuild 跑一次构建"
}

# 校验产物里的版本号与 package.json 一致（防止「改了代码忘改版本」导致自更新失效）
$mf = Get-Content (Join-Path $dist 'manifest.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if ([string]$mf.version -ne $version) {
    throw "manifest.version=$($mf.version) 与 package.json=$version 不一致 —— 构建注入没生效？"
}
Say "manifest.version = $($mf.version) ✓" 'Green'

# ---------- ③ zip（解压态分发） ----------
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$zipPath = Join-Path $OutDir "nebula-toolbox-$version.zip"
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Compress-Archive -Path (Join-Path $dist '*') -DestinationPath $zipPath -CompressionLevel Optimal
Say "zip → $zipPath（$([math]::Round((Get-Item $zipPath).Length / 1KB)) KB）" 'Green'

# ---------- ④ crx（企业策略安装 / 真自动更新） ----------
$crxPath = Join-Path $OutDir 'nebula-toolbox.crx'
$keyPath = Join-Path $OutDir 'nebula-toolbox.pem'
$browser = $null
if (-not $SkipCrx) {
    foreach ($cand in @(
            "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
            "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
            "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
            "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe")) {
        if (Test-Path $cand) { $browser = $cand; break }
    }
}
if ($browser) {
    Say "用 $(Split-Path -Leaf $browser) 打 crx…"

    # ★ 必须开一个**独立的临时 profile** 并 headless 跑：直接调浏览器主进程时，命令会被
    #   转发给已经在运行的实例，于是什么都不发生、也没有任何输出（第一次就是这么失败的）。
    #   另外打包前把 dist-ext 复制到临时目录，因为 crx/pem 会生成在「被打包目录的同级」。
    $work = Join-Path $env:TEMP ("ext-pack-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
    $unpacked = Join-Path $work 'unpacked'
    $prof = Join-Path $work 'profile'
    New-Item -ItemType Directory -Force -Path $work | Out-Null
    Copy-Item $dist $unpacked -Recurse

    $args2 = @("--pack-extension=$unpacked", '--no-message-box', "--user-data-dir=$prof", '--no-first-run', '--no-default-browser-check', '--headless=new')
    if (Test-Path $keyPath) { $args2 += "--pack-extension-key=$keyPath" }
    $proc = Start-Process -FilePath $browser -ArgumentList $args2 -PassThru -Wait -WindowStyle Hidden

    $producedCrx = Join-Path $work 'unpacked.crx'
    $producedPem = Join-Path $work 'unpacked.pem'
    if (Test-Path $producedCrx) {
        Move-Item $producedCrx $crxPath -Force
        Say "crx → $crxPath" 'Green'
        if (Test-Path $producedPem) {
            if (-not (Test-Path $keyPath)) { Move-Item $producedPem $keyPath -Force }
            Say "签名密钥 → $keyPath（★ 保住它：换了它扩展 ID 就变，旧安装收不到更新）" 'Yellow'
        }
    } else {
        Say "⚠ crx 没生成（浏览器退出码 $($proc.ExitCode)）—— zip 仍可用" 'Yellow'
    }
    Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
} elseif (-not $SkipCrx) {
    Say '没找到 Edge/Chrome，跳过 crx（要的话用 -SkipCrx 明确跳过）' 'Yellow'
}

# ---------- ⑤ updates.xml（自更新清单） ----------
$idForXml = if ($AppId) { $AppId } else { 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' }
$xml = @"
<?xml version='1.0' encoding='UTF-8'?>
<!-- 由 scripts\pack-extension.ps1 生成于 $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') -->
<!-- 注意：Windows 上非商店扩展的 update_url 只对「企业策略安装」生效；
     "加载已解压" 永远不会自动更新（Chromium 限制）。 -->
<gupdate xmlns='http://www.google.com/update2/response' protocol='2.0'>
  <app appid='$idForXml'>
    <updatecheck codebase='$BaseUrl/nebula-toolbox.crx' version='$version' />
  </app>
</gupdate>
"@
$xmlPath = Join-Path $OutDir 'updates.xml'
[IO.File]::WriteAllText($xmlPath, ($xml -replace "`r?`n", "`r`n"), (New-Object Text.UTF8Encoding($false)))
Say "updates.xml → $xmlPath" 'Green'
if (-not $AppId) { Say '（appid 是占位符：装一次 crx 后在 edge://extensions 拷 ID，用 -AppId 重新生成）' 'Yellow' }

# ---------- ⑥ latest.json（版本探测，扩展每 6 小时拉） ----------
$latest = [ordered]@{
    version = $version
    notes   = ''
    zip     = "$BaseUrl/nebula-toolbox-$version.zip"
    crx     = "$BaseUrl/nebula-toolbox.crx"
}
$latestPath = Join-Path $OutDir 'latest.json'
[IO.File]::WriteAllText($latestPath, ($latest | ConvertTo-Json), (New-Object Text.UTF8Encoding($false)))
Say "latest.json → $latestPath" 'Green'

# ---------- ⑦ 收尾提示 ----------
Write-Host ''
Write-Host '  下一步：' -ForegroundColor Cyan
Write-Host "  1) 把 zip / crx / updates.xml / latest.json 传到服务器 $BaseUrl/" -ForegroundColor Gray
Write-Host '  2) 解压态安装：edge://extensions → 开发人员模式 → 加载解压缩 → 选 dist-ext' -ForegroundColor Gray
Write-Host '  3) 真自动更新：crx + updates.xml + 企业策略 ExtensionInstallForcelist（见 docs\浏览器扩展.md）' -ForegroundColor Gray
Write-Host '  4) 发新版：改 package.json 的 version → 重跑本脚本 → 覆盖服务器上的文件' -ForegroundColor Gray
Write-Host ''
Say "完成（$version）" 'Green'
