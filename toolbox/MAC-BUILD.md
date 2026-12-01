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