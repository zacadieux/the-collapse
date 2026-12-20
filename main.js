const { app, BrowserWindow, protocol, net, Menu, ipcMain, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

// AppImages can't ship a setuid chrome-sandbox, and Ubuntu 24.04 blocks the
// namespace sandbox for unconfined apps, so fall back for AppImage only.
// The game loads nothing but its own bundled files.
if (process.env.APPIMAGE) app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('ignore-gpu-blocklist');
app.commandLine.appendSwitch('enable-gpu-rasterization');
app.setName('The Collapse');

protocol.registerSchemesAsPrivileged([{ scheme: 'game', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

if (!app.requestSingleInstanceLock()) { app.quit(); }

const stateFile = () => path.join(app.getPath('userData'), 'window.json');
function loadState() { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch (e) { return {}; } }
function saveState(win) {
  try {
    const b = win.getNormalBounds();
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ ...b, fullscreen: win.isFullScreen(), maximized: win.isMaximized() }));
  } catch (e) {}
}

let win = null;
app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });

app.whenReady().then(() => {
  const root = path.join(__dirname, 'app');
  protocol.handle('game', req => {
    const rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.normalize(path.join(root, rel));
    if (!file.startsWith(root + path.sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  Menu.setApplicationMenu(null);

  const st = loadState();
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const width = Math.min(st.width || 1600, wa.width), height = Math.min(st.height || 900, wa.height);
  win = new BrowserWindow({
    width, height, x: st.x, y: st.y, minWidth: 960, minHeight: 540,
    title: 'The Collapse', backgroundColor: '#2b3a8f', autoHideMenuBar: true, show: false,
    icon: path.join(__dirname, 'app', 'icon.png'),
    webPreferences: { contextIsolation: true, sandbox: true, preload: path.join(__dirname, 'preload.js'), backgroundThrottling: false },
  });
  if (st.maximized) win.maximize();
  if (st.fullscreen) win.setFullScreen(true);
  win.once('ready-to-show', () => win.show());
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.alt && input.key === 'Enter')) { e.preventDefault(); win.setFullScreen(!win.isFullScreen()); }
  });
  // Keep the game inside its own window: no popups, no navigation away.
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('game://')) e.preventDefault(); });
  win.on('close', () => saveState(win));
  win.loadURL('game://app/index.html');
});

ipcMain.on('quit', () => app.quit());
app.on('window-all-closed', () => app.quit());
