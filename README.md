# Leafpond macOS build

GitHub Actions 私有构建仓库，用于在 **macOS 15 arm64** runner 上把「鲤鱼池捡落叶」Electron 桌面端打包成未签名的 macOS `.app` / `.dmg` / `.zip`。

## 来源

- 云效 Codeup：`leafpond/yuanhaolong/leafpond`
- 上游提交：`master@30b9710 add LICENSE.`
- H5：由 HBuilderX 5.34 从 `clients/liyuchi-app` 源码构建，已保存为 `electron-desktop/web.zip`（约 53 MB）
- 桌面壳：`electron-desktop`，Electron 31.7.7 / electron-builder 24.13.3，已加入 macOS target 和 ad-hoc 签名配置

## 云端构建

GitHub Actions 工作流：`.github/workflows/build-macos.yml`

- Runner：`macos-15`（arm64）
- 解压 `web.zip` → `npm ci` → `electron-builder --mac --arm64`
- ad-hoc 签名 → 生成 DMG / ZIP → 上传 artifact `leafpond-mac-arm64`
- 不需要本地 Mac，不需要 Apple Developer 证书

在 Actions 页面点击 **Run workflow**，或向 `main` 推送提交即可触发。构建完成后在 run 的 **Artifacts** 下载。

## 已知边界

- 没有 Apple Developer ID 签名，也没有公证；其他 Mac 首次打开可能需要右键打开或清除 quarantine。
- 只构建 arm64，Intel Mac 不适用。
- Windows 专用系统 OCR 在 macOS 上回退到 Tesseract.js；macOS 自动更新已关闭。
- H5 是作为构建产物输入的，不在这个 workflow 里重新执行 HBuilderX（HBuilderX 约 4 GB）。如要 H5 也云端构建，需要单独准备 HBuilderX 构建节点或改用 uni-app CLI。
