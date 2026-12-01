# 把工具箱整理成一个「能推到 GitHub 的最小仓库」。
#
# 为什么需要这一步：
#   1. `tools/nebula-toolbox/ffmpeg/ffmpeg.exe` 有 **100.5 MB**，超过 GitHub 单文件 100 MB 硬上限，
#      直接推会被拒；macOS 包本来也不需要它（mac 用 brew 的 ffmpeg）。
#   2. 工具箱目前只有一小部分文件进了 git（electron/*.cjs 等都是未跟踪状态），
#      直接把整个 leafpond 仓库推去 GitHub，Actions 上会缺文件、构建失败。
#
# 用法（在工程根目录）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File "tools\nebula-toolbox\scripts\make-mac-repo.ps1"
#   默认输出到 <仓库根>\runtime\github-toolbox
#
# 之后：
#   cd runtime\github-toolbox
#   git init -b main
#   git add -A ; git commit -m "鲤鱼池工具箱 · macOS 构建"
#   git remote add origin https://github.com/<你>/<仓库>.git
#   git push -u origin main
#   然后 仓库页 → Actions → Build macOS (Toolbox) → Run workflow

param(
  [string]$OutDir = '',
  [switch]$Force
)

$ErrorActionPreference = 'Stop'

$here = Split-Path -Parent $PSScriptRoot          # tools/nebula-toolbox
$repoRoot = Resolve-Path (Join-Path $here '..\..')
if (-not $OutDir) { $OutDir = Join-Path $repoRoot 'runtime\github-toolbox' }
$OutDir = [IO.Path]::GetFullPath($OutDir)

if (Test-Path $OutDir) {
  if (-not $Force) {
    Write-Host "输出目录已存在：$OutDir" -ForegroundColor Yellow
    Write-Host "加 -Force 覆盖（会先删掉它）" -ForegroundColor Yellow
    exit 1
  }
  Remove-Item $OutDir -Recurse -Force
}

$files = @(
  'package.json', 'pnpm-lock.yaml', '.npmrc', 'tsconfig.json', 'index.html',
  'vite.config.ts', 'electron-builder.yml', '.gitignore'
)
$dirs = @('src', 'electron', 'workers', 'scripts', 'public', 'build', 'docs', '.github')

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null

$copied = 0
foreach ($f in $files) {
  $src = Join-Path $here $f
  if (-not (Test-Path $src)) { Write-Host "  跳过（不存在）: $f" -ForegroundColor DarkGray; continue }
  Copy-Item $src (Join-Path $OutDir $f) -Force
  $copied++
}
$exclude = @('node_modules', 'dist', 'release', '.cache', '.pnpm-store', 'release-ext', 'dist-ext')
foreach ($d in $dirs) {
  $src = Join-Path $here $d
  if (-not (Test-Path $src)) { Write-Host "  跳过（不存在）: $d\" -ForegroundColor DarkGray; continue }
  $target = Join-Path $OutDir $d
  New-Item -ItemType Directory -Force -Path $target | Out-Null
  Get-ChildItem $src -Force | Where-Object { $exclude -notcontains $_.Name } | ForEach-Object {
    Copy-Item $_.FullName (Join-Path $target $_.Name) -Recurse -Force
  }
  $copied++
}

$readmeText = @'
# 鲤鱼池工具箱 · macOS 构建仓库

这个目录由 `scripts/make-mac-repo.ps1` 生成，只含**构建 macOS 包需要的东西**：

- 不带 `ffmpeg/ffmpeg.exe`（100.5 MB，超过 GitHub 单文件上限，且 mac 用 brew 的 ffmpeg）
- 不带 `diskmark/*.exe`（Windows 专用 DiskMark，mac 上跑不了）
- 不带 `node_modules` / `dist` / `release` / `.cache`

## 在 GitHub 上打包

1. 推上去：`git init -b main` → `git add -A` → `git commit -m "toolbox"` → `git push`
2. 仓库页 → **Actions** → 左侧 **Build macOS (Toolbox)** → **Run workflow**
3. 跑完在 **Artifacts** 下载：
   - `LiyuchiToolbox-macos-arm64`：Apple 芯片（M1~M4）
   - `LiyuchiToolbox-macos-x64`：Intel 芯片
   每个里面都有 `.dmg`（拖进「应用程序」）和 `.zip`（解压即用）

## 首次在 Mac 上打开（未签名）

没有 Apple 开发者证书，包是**未签名**的，macOS 会拦一次：

- 方式一：「访达」里 **右键** app → **打开** → 再点「打开」
- 方式二：终端 `xattr -cr "/Applications/鲤鱼池工具箱.app"`

## macOS 上哪些功能能用

工具箱原本是 Windows 优先的，mac 版属于「能跑、部分功能弱化」：

| 功能 | macOS |
|---|---|
| 笔记 / 搜索 / 标签 / 命令面板 / 脚本编排 UI | 正常 |
| 全盘文件索引（better-sqlite3） | 正常（CI 会为 Electron ABI 重新编译） |
| 视频处理（ffmpeg） | 需 `brew install ffmpeg`（程序会自动在 /opt/homebrew/bin 等处找） |
| 磁盘扫描（CIM/PowerShell） | Windows 专用 |
| DiskMark 测速 | Windows 专用 exe |
| 全局热键钩子（hotkey-hook.ps1） | Windows 专用，mac 上自动跳过 |
'@
[IO.File]::WriteAllText((Join-Path $OutDir 'MAC-BUILD.md'), ($readmeText -replace "`r?`n", "`r`n"), (New-Object System.Text.UTF8Encoding($false)))

$all = Get-ChildItem $OutDir -Recurse -File
$total = ($all | Measure-Object Length -Sum).Sum
$big = $all | Where-Object { $_.Length -gt 50MB }
Write-Host ""
Write-Host "输出：$OutDir"
Write-Host "文件数：$($all.Count)   总大小：$([Math]::Round($total/1MB,2)) MB"
if ($big) {
  Write-Host "有超过 50MB 的文件（GitHub 单文件上限 100MB）：" -ForegroundColor Yellow
  $big | ForEach-Object { Write-Host ("   " + $_.FullName.Replace($OutDir, '') + "  " + [Math]::Round($_.Length/1MB,2) + " MB") }
}
Write-Host "下一步：cd `"$OutDir`" → git init -b main → git add -A → git commit → git push" -ForegroundColor Cyan
