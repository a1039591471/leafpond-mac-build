# 上游来源

- Codeup：`https://leafpond-cn-hangzhou.devops.aliyuncs.com/codeup/leafpond/yuanhaolong/leafpond`
- Gitee 镜像：`https://gitee.com/yuanhaolong/leafpond.git`
- 提交：`30b9710bc412b8b2292c040fe5ee6f2f0e6bf239`（`add LICENSE.`）

Mac 适配改动见 `mac-support.patch`：

- `electron-desktop/package.json`：新增 `dist:mac`、`build.mac`（dmg + zip、arm64、图标）
- `electron-desktop/main.js`：非 Windows 禁用自动更新、保留 macOS 应用菜单、支持 `--windowed` 调试参数
- `electron-desktop/build/icon.icns`：本次生成的应用图标
