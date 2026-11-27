const { app, BrowserWindow, ipcMain, shell, globalShortcut } = require('electron');
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { spawn } = require('child_process');

// 打进安装包后 web 在 resources 下；开发时在 __dirname/web
const WEB_DIR = fs.existsSync(path.join(__dirname, 'web'))
  ? path.join(__dirname, 'web')
  : path.join(process.resourcesPath, 'web');

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript',
  '.css': 'text/css', '.json': 'application/json', '.wasm': 'application/wasm',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.eot': 'application/vnd.ms-fontobject',
  '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.m4a': 'audio/mp4'
};

// 固定端口：保证每次启动 origin 一致，localStorage/登录态才能持久化
const PORT = 17653;
let SERVER_PORT = PORT;
let MAIN_WIN = null;
const WIDGET_WINS = {};   // source('library'|'walk') -> BrowserWindow

// 桌面便签设置(开机自启 autoStart / 是否启用 widgetEnabled / 窗口位置 bounds)持久化到 userData
function settingsFile() { return path.join(app.getPath('userData'), 'widget-settings.json'); }
function loadSettings() { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) || {}; } catch (e) { return {}; } }
function saveSettings(s) { try { fs.writeFileSync(settingsFile(), JSON.stringify(s)); } catch (e) {} }
function applyAutoStart(on) { try { app.setLoginItemSettings({ openAtLogin: !!on }); } catch (e) {} }

// 本地静态服务：处理产物里的绝对路径 /static/...，SPA 回退到 index.html
function startServer() {
  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      let urlPath = decodeURIComponent(req.url.split('?')[0]);
      if (urlPath === '/' || urlPath === '') urlPath = '/index.html';
      // 桌面便签页：独立于 web/ 构建产物，从应用目录取(与主程序同源 → 共享登录态)
      if (urlPath === '/__widget' || urlPath === '/__widget.html') {
        fs.readFile(path.join(__dirname, 'widget.html'), (e, d) => {
          if (e) { res.writeHead(404); res.end('no widget'); return; }
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          res.end(d);
        });
        return;
      }
      const filePath = path.normalize(path.join(WEB_DIR, urlPath));
      if (!filePath.startsWith(WEB_DIR)) { res.writeHead(403); res.end(); return; }
      fs.readFile(filePath, (err, data) => {
        if (err) {
          fs.readFile(path.join(WEB_DIR, 'index.html'), (e2, idx) => {
            if (e2) { res.writeHead(404); res.end('Not found'); return; }
            res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
            res.end(idx);
          });
          return;
        }
        const ext = path.extname(filePath).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
        res.end(data);
      });
    });
    server.on('error', reject);
    server.listen(PORT, '127.0.0.1', () => resolve(PORT));
  });
}

// —— Windows 原生 OCR：调系统 Windows.Media.Ocr(离线、含中文)——
// PS 脚本内联,用 -EncodedCommand 运行(不受脚本执行策略限制),图片路径用环境变量传(免转义)。
const OCR_PS = `
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[System.Text.Encoding]::UTF8
$ImagePath=$env:OCR_IMG
Add-Type -AssemblyName System.Runtime.WindowsRuntime | Out-Null
$asTask=([System.WindowsRuntimeSystemExtensions].GetMethods()|Where-Object{$_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1'})[0]
function Await($op,$t){$task=$asTask.MakeGenericMethod($t).Invoke($null,@($op));$task.Wait(-1)|Out-Null;$task.Result}
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime]|Out-Null
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime]|Out-Null
[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]|Out-Null
[Windows.Globalization.Language,Windows.Globalization,ContentType=WindowsRuntime]|Out-Null
$file=Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($ImagePath)) ([Windows.Storage.StorageFile])
$stream=Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
$decoder=Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap=Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage((New-Object Windows.Globalization.Language('zh-Hans-CN')))
if($null -eq $engine){$engine=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()}
if($null -eq $engine){throw 'no ocr engine'}
$result=Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
[Console]::Out.Write($result.Text)
`;

function runWinOcr(imgPath) {
  return new Promise((resolve, reject) => {
    const encoded = Buffer.from(OCR_PS, 'utf16le').toString('base64');
    const child = spawn('powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { env: Object.assign({}, process.env, { OCR_IMG: imgPath }) });
    let out = '', err = '';
    child.stdout.on('data', (d) => { out += d.toString('utf8'); });
    child.stderr.on('data', (d) => { err += d.toString('utf8'); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(err || ('powershell exit ' + code)));
    });
  });
}

async function ocrRecognize(dataUrl) {
  const m = /^data:.*?;base64,(.*)$/s.exec(dataUrl || '');
  const b64 = m ? m[1] : String(dataUrl || '');
  const tmp = path.join(os.tmpdir(), 'leafpond_ocr_' + process.pid + '_' + Math.floor(performance.now()) + '.png');
  fs.writeFileSync(tmp, Buffer.from(b64, 'base64'));
  try {
    return await runWinOcr(tmp);
  } finally {
    try { fs.unlinkSync(tmp); } catch (e) {}
  }
}

ipcMain.handle('ocr:recognize', (_evt, dataUrl) => ocrRecognize(dataUrl));

// —— 专注锁定(番茄钟"锁定专注")——
// 软锁:拦截可注册的全局热键 + kiosk 置顶 + 失焦立即夺回。
// 注意:Ctrl+Alt+Del(安全注意序列)与任务管理器无法在用户态拦截,这是 OS 限制(有意为之的安全出口)。
let _focusLock = false;
let _onMainBlur = null;
const LOCK_KEYS = ['Alt+Tab', 'Super', 'Alt+F4', 'CommandOrControl+W', 'CommandOrControl+Q', 'CommandOrControl+Shift+W', 'F11'];
function setFocusLock(on) {
  const win = MAIN_WIN;
  if (!win || win.isDestroyed()) return { ok: false };
  if (on && !_focusLock) {
    _focusLock = true;
    LOCK_KEYS.forEach((k) => { try { globalShortcut.register(k, () => {}); } catch (e) {} });   // 注册即吞掉(可拦的那些)
    try { win.setKiosk(true); } catch (e) {}
    try { win.setAlwaysOnTop(true, 'screen-saver'); } catch (e) {}
    try { win.focus(); } catch (e) {}
    _onMainBlur = () => { if (_focusLock) { try { win.show(); win.focus(); } catch (e) {} } };   // 失焦夺回
    win.on('blur', _onMainBlur);
  } else if (!on && _focusLock) {
    _focusLock = false;
    try { globalShortcut.unregisterAll(); } catch (e) {}
    if (_onMainBlur) { try { win.removeListener('blur', _onMainBlur); } catch (e) {} _onMainBlur = null; }
    try { win.setKiosk(false); } catch (e) {}
    try { win.setAlwaysOnTop(false); } catch (e) {}
  }
  return { ok: true, locked: _focusLock };
}
ipcMain.handle('focuslock:set', (_evt, on) => setFocusLock(!!on));

// —— 自更新(electron-updater，自托管 generic provider → nginx /app/win/)——
// 渲染层(设置页"检测更新")按需触发；事件回传渲染层做提示/进度/装机确认。
const { autoUpdater } = require('electron-updater');
autoUpdater.autoDownload = true;            // 发现新版自动后台下载
autoUpdater.autoInstallOnAppQuit = true;
let _autoUpdateWired = false;
function wireAutoUpdate(win) {
  if (process.platform !== 'win32') return;
  if (_autoUpdateWired) return;
  _autoUpdateWired = true;
  const send = (status, data) => { try { win.webContents.send('update:status', Object.assign({ status }, data || {})); } catch (e) {} };
  autoUpdater.on('checking-for-update', () => send('checking'));
  autoUpdater.on('update-available',     (info) => send('available',     { version: info && info.version }));
  autoUpdater.on('update-not-available', () => send('not-available'));
  autoUpdater.on('download-progress',    (p)    => send('progress',      { percent: Math.round((p && p.percent) || 0) }));
  autoUpdater.on('update-downloaded',    (info) => send('downloaded',    { version: info && info.version }));
  autoUpdater.on('error',                (err)  => send('error',         { message: String((err && err.message) || err) }));
}
// 检查更新；开发态(未打包)无 app-update.yml，直接告知不可用
ipcMain.handle('update:check', () => {
  if (process.platform !== 'win32') return { ok: false, reason: 'unsupported' };
  if (!app.isPackaged) return { ok: false, reason: 'dev' };
  try { autoUpdater.checkForUpdates(); return { ok: true }; }
  catch (e) { return { ok: false, reason: String((e && e.message) || e) }; }
});
// 下载完成后退出并安装
ipcMain.handle('update:install', () => { if (process.platform !== 'win32') return; try { autoUpdater.quitAndInstall(); } catch (e) {} });
// 用系统默认浏览器打开外链（如"重新下载客户端"的完整安装包，避免在应用内导航）
ipcMain.handle('app:openExternal', (_evt, url) => { try { return shell.openExternal(String(url)); } catch (e) {} });

// —— 主窗热键:F11 切全屏 + 鼠标侧键/Alt+←/Backspace 返回上一步 ——
// 说明:
//  · F11 只在应用窗内拦截(before-input-event),不注册全局热键,避免与"专注锁定"里已 register 的 F11 冲突;
//    专注锁定开启时 globalShortcut 吞掉 F11 → 这里收不到 keydown,自然无法退出全屏/kiosk(符合锁定语义)。
//  · 返回上一步 = 走浏览器历史后退。uni-app H5 页面跳转都会 pushState,goBack 即等价于 uni 的页面返回。
//  · 鼠标侧键(后退键)在 Windows 下由系统派发为 app-command 的 'browser-backward',无需额外驱动。
function goBackInApp(win) {
  try {
    const wc = win.webContents;
    const nav = wc.navigationHistory;          // Electron 30+ 新 API
    if (nav && typeof nav.canGoBack === 'function') {
      if (nav.canGoBack()) nav.goBack();
    } else if (wc.canGoBack && wc.canGoBack()) {
      wc.goBack();                              // 旧 API 兜底
    }
  } catch (e) {}
}

function wireWindowHotkeys(win) {
  const wc = win.webContents;
  // 键盘:F11 全屏开关 / Alt+← 返回 / 非输入态 Backspace 返回
  wc.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return;
    if (_focusLock) return;                     // 专注锁定时不响应(全屏/返回都禁用)
    const key = input.key;
    if (key === 'F11') {
      try { win.setFullScreen(!win.isFullScreen()); } catch (e) {}
      event.preventDefault();
    } else if (key === 'ArrowLeft' && input.alt && !input.control && !input.meta) {
      goBackInApp(win);
      event.preventDefault();
    } else if (key === 'Backspace' && !input.alt && !input.control && !input.meta) {
      // 只在非编辑元素(输入框/文本域/可编辑区)上把 Backspace 当"返回",避免吞掉打字删除
      wc.executeJavaScript(
        '(function(){var e=document.activeElement;if(!e)return true;' +
        'var t=(e.tagName||"").toUpperCase();' +
        'return !(t==="INPUT"||t==="TEXTAREA"||e.isContentEditable);})()'
      ).then((canBack) => { if (canBack) goBackInApp(win); }).catch(() => {});
      // 注:此处不 preventDefault —— 输入框内需保留删除;非输入区浏览器默认也无 Backspace 行为,放行无副作用
    }
  });
  // 鼠标侧键(后退键)→ 返回上一步
  win.on('app-command', (e, cmd) => {
    if (_focusLock) return;
    if (cmd === 'browser-backward') { goBackInApp(win); e.preventDefault(); }
  });
}

async function createWindow() {
  let port = PORT;
  try {
    port = await startServer();
  } catch (e) {
    // 端口被占用（多为已有实例残留）：直接用固定端口加载，沿用其已起的服务
    port = PORT;
  }
  SERVER_PORT = port;
  const win = new BrowserWindow({
    width: 1180,
    height: 820,
    // 启动即无边框全屏（Windows 上等价于 F11：铺满整屏、盖住任务栏）。
    // 退出全屏后回到 1180×820；F11 仍可在全屏/窗口间切换（见 wireWindowHotkeys）。
    fullscreen: !process.argv.includes('--windowed'),
    backgroundColor: '#0f172a',
    title: '鲤鱼池捡落叶',
    webPreferences: {
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js'),
      // 桌面外壳加载自 127.0.0.1，接口在 http://free.yhl.zone/prod-api，属跨域；
      // 关闭 webSecurity 让渲染进程的跨域请求不被 CORS 拦截（可信的自有应用外壳）
      webSecurity: false
    }
  });
  MAIN_WIN = win;
  win.on('page-title-updated', (e) => e.preventDefault());
  if (process.platform !== 'darwin') win.removeMenu();
  wireWindowHotkeys(win);
  wireAutoUpdate(win);
  win.loadURL(`http://127.0.0.1:${port}/`);
  win.on('closed', () => { if (MAIN_WIN === win) MAIN_WIN = null; });
  return win;
}

// 主窗不在(被关掉但便签还开着维持进程)时,重新拉起并聚焦
async function ensureMainWindow() {
  if (MAIN_WIN && !MAIN_WIN.isDestroyed()) {
    if (MAIN_WIN.isMinimized()) MAIN_WIN.restore();
    MAIN_WIN.show(); MAIN_WIN.focus();
    return MAIN_WIN;
  }
  return await createWindow();
}

// 桌面便签悬浮窗：无边框 / 透明 / 置顶 / 不进任务栏 / 固定尺寸可拖动，默认右上角，记住位置。
// source: 'library' 学习便签(知识库,动态) / 'walk' 今日漫步(每日固定20)。两个独立窗、外观一致。
function createWidgetWindow(source) {
  source = source === 'walk' ? 'walk' : 'library';
  const existing = WIDGET_WINS[source];
  if (existing && !existing.isDestroyed()) { existing.show(); existing.focus(); return existing; }
  const s = loadSettings();
  const b = (s.bounds && s.bounds[source]) || {};
  const W = 300, H = 170;
  const opt = {
    width: W, height: H,
    frame: false, transparent: true, resizable: false,
    alwaysOnTop: true, skipTaskbar: true,
    fullscreenable: false, maximizable: false, minimizable: false,
    backgroundColor: '#00000000',
    webPreferences: { contextIsolation: true, preload: path.join(__dirname, 'preload.js'), webSecurity: false }
  };
  if (typeof b.x === 'number' && typeof b.y === 'number') { opt.x = b.x; opt.y = b.y; }
  const win = new BrowserWindow(opt);
  win.setAlwaysOnTop(true, 'screen-saver');   // 压在更高层级，更稳地置顶
  if (typeof b.x !== 'number') {
    try {
      const { screen } = require('electron');
      const wa = screen.getPrimaryDisplay().workArea;
      // 两个默认错开：知识库在上、漫步在下
      const y = wa.y + 24 + (source === 'walk' ? (H + 16) : 0);
      win.setPosition(wa.x + wa.width - W - 24, y);
    } catch (e) {}
  }
  win.loadURL(`http://127.0.0.1:${SERVER_PORT}/__widget?source=${source}`);
  win.on('moved', () => {
    try { const [x, y] = win.getPosition(); const st = loadSettings(); st.bounds = st.bounds || {}; st.bounds[source] = { x, y }; saveSettings(st); } catch (e) {}
  });
  win.on('closed', () => { if (WIDGET_WINS[source] === win) delete WIDGET_WINS[source]; });
  WIDGET_WINS[source] = win;
  return win;
}

// —— 桌面便签 IPC ——
// 主程序按钮：打开某个来源的便签(并默认开启开机自启)
ipcMain.handle('widget:open', (_e, source) => {
  source = source === 'walk' ? 'walk' : 'library';
  const st = loadSettings();
  st.widgetEnabled = st.widgetEnabled || {};
  st.widgetEnabled[source] = true;
  if (st.autoStart === undefined) { st.autoStart = true; applyAutoStart(true); }
  saveSettings(st);
  createWidgetWindow(source);
  return { ok: true };
});
// 便签 ✕ 关闭：该来源不再开机自动弹(开机自启 app 的总设置保留)
ipcMain.handle('widget:close', (_e, source) => {
  source = source === 'walk' ? 'walk' : 'library';
  const st = loadSettings(); st.widgetEnabled = st.widgetEnabled || {}; st.widgetEnabled[source] = false; saveSettings(st);
  const w = WIDGET_WINS[source]; if (w && !w.isDestroyed()) w.close();
  return { ok: true };
});
ipcMain.handle('widget:getAutoStart', () => !!loadSettings().autoStart);
ipcMain.handle('widget:setAutoStart', (_e, on) => {
  const st = loadSettings(); st.autoStart = !!on; saveSettings(st); applyAutoStart(!!on); return !!on;
});
// 点便签卡片：拉起主窗并把当前条目交给 H5 跳转
ipcMain.handle('widget:openContent', async (_e, item) => {
  const w = await ensureMainWindow();
  try { if (w && w.webContents) w.webContents.send('widget:open-content', item || {}); } catch (e) {}
  return { ok: true };
});

// 单实例锁：第二次启动时聚焦已有窗口，而不是再起一个抢端口
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const wins = BrowserWindow.getAllWindows();
    if (wins.length) { if (wins[0].isMinimized()) wins[0].restore(); wins[0].focus(); }
  });
  app.whenReady().then(async () => {
    await createWindow();
    const st = loadSettings();
    applyAutoStart(!!st.autoStart);             // 开机自启(app 级)
    const we = st.widgetEnabled || {};          // 各来源是否随启动自动弹出便签
    if (we.library) createWidgetWindow('library');
    if (we.walk) createWidgetWindow('walk');
  });
  app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
}
