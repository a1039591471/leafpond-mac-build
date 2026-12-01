#!/bin/bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"

echo "== 解压 H5 产物 =="
rm -rf electron-desktop/web
ditto -x -k electron-desktop/web.zip electron-desktop
test -f electron-desktop/web/index.html

echo "== 安装 Electron 依赖 =="
cd electron-desktop
npm ci --no-audit --no-fund

echo "== electron-builder 构建 arm64 =="
CSC_IDENTITY_AUTO_DISCOVERY=false npx electron-builder --mac --arm64 --publish never

APP="release/mac-arm64/鲤鱼池捡落叶.app"
test -d "$APP"

echo "== ad-hoc 签名 =="
codesign --force --deep --sign - "$APP"
codesign --verify --deep --strict --verbose=1 "$APP"

VERSION="$(node -p "require('./package.json').version")"
echo "版本: $VERSION"

echo "== 生成 DMG / ZIP =="
rm -rf "$ROOT/dist" "$ROOT/dmg-staging"
mkdir -p "$ROOT/dist" "$ROOT/dmg-staging"
ditto "$APP" "$ROOT/dmg-staging/鲤鱼池捡落叶.app"
ln -s /Applications "$ROOT/dmg-staging/Applications"
cat > "$ROOT/dmg-staging/安装说明.txt" <<'TXT'
鲤鱼池捡落叶 · macOS 版（ad-hoc 签名，未使用 Apple Developer ID）

安装：
1. 把「鲤鱼池捡落叶.app」拖到左侧 Applications（应用程序）文件夹。
2. 首次打开如果提示「无法验证开发者」，在 Finder 中右键 App →「打开」。
   如果仍被拦截，可执行：
   xattr -dr com.apple.quarantine "/Applications/鲤鱼池捡落叶.app"

系统要求：Apple Silicon（arm64），macOS 10.15+。
需要能访问 free.yhl.zone（或局域网 192.168.2.165）并登录后使用。
TXT
hdiutil create -volname "鲤鱼池捡落叶 $VERSION" -srcfolder "$ROOT/dmg-staging" -ov -format UDZO "$ROOT/dist/leafpond-mac-$VERSION-arm64.dmg"
ditto -c -k --sequesterRsrc --keepParent "$APP" "$ROOT/dist/leafpond-mac-$VERSION-arm64.zip"
cd "$ROOT/dist"
shasum -a 256 ./*.dmg ./*.zip > SHA256SUMS.txt
ls -lh
