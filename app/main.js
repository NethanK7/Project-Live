// Project Live desktop shell.
// Starts the Python core, then opens the operator window and the output screens.
const { app, BrowserWindow, screen, dialog, ipcMain, nativeImage } = require('electron');
const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const fs = require('fs');

const ROOT = path.resolve(__dirname, '..');
const PORT = process.env.PL_PORT || 8765;
const URL = `http://127.0.0.1:${PORT}`;
const ICON_ICNS = path.join(__dirname, 'icon.icns');
const ICON_PNG = path.join(__dirname, 'icon.png');
const APP_ICON = fs.existsSync(ICON_ICNS) ? ICON_ICNS : ICON_PNG;
let core = null;
const outputs = {};

function startCore() {
  const venvPython = path.join(ROOT, '.venv', 'bin', 'python');
  const [cmd, args] = fs.existsSync(venvPython)
    ? [venvPython, ['-m', 'core.server', '--port', String(PORT)]]
    : ['uv', ['run', 'python', '-m', 'core.server', '--port', String(PORT)]];
  const env = { ...process.env, PATH: `${process.env.PATH}:/opt/homebrew/bin:/usr/local/bin` };
  core = spawn(cmd, args, { cwd: ROOT, env, stdio: 'inherit' });
  core.on('exit', () => { core = null; });
}

function waitForCore(tries = 150) {
  return new Promise((resolve, reject) => {
    const attempt = n => http.get(`${URL}/health`, r => { r.resume(); resolve(); })
      .on('error', () => (n ? setTimeout(() => attempt(n - 1), 200) : reject(new Error('The engine did not start'))));
    attempt(tries);
  });
}

function open(route, opts) {
  const w = new BrowserWindow({
    backgroundColor: '#0e1014',
    icon: APP_ICON,
    webPreferences: { preload: path.join(__dirname, 'preload.js') },
    ...opts,
  });
  w.loadURL(URL + route);
  return w;
}

function openOutput(kind) {
  if (outputs[kind] && !outputs[kind].isDestroyed()) return outputs[kind].focus();
  const primary = screen.getPrimaryDisplay().id;
  const external = screen.getAllDisplays().filter(d => d.id !== primary);
  // Audience goes fullscreen on the first external display, stage on the second.
  const target = kind === 'audience' ? external[0] : external[1];
  outputs[kind] = open('/' + kind, target
    ? { x: target.bounds.x, y: target.bounds.y, fullscreen: true, frame: false }
    : { width: 960, height: 540, title: `Project Live · ${kind}` });
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock) {
    try {
      const img = nativeImage.createFromPath(APP_ICON);
      if (!img.isEmpty()) app.dock.setIcon(img);
    } catch (_) {}
  }
  startCore();
  try { await waitForCore(); } catch (e) { dialog.showErrorBox('Project Live', e.message); return app.quit(); }

  const operator = open('/', { width: 1440, height: 900, minWidth: 1100, minHeight: 680, titleBarStyle: 'hiddenInset', title: 'Project Live' });
  operator.on('closed', () => app.quit());
  if (screen.getAllDisplays().length > 1) openOutput('audience');

  if (process.env.PL_SHOT) {                    // dev: save a screenshot and exit
    operator.webContents.once('did-finish-load', () => setTimeout(async () => {
      fs.writeFileSync(process.env.PL_SHOT, (await operator.webContents.capturePage()).toPNG());
      app.quit();
    }, Number(process.env.PL_SHOT_DELAY || 2500)));
  }
});

ipcMain.handle('pick-audio', async () => {
  const r = await dialog.showOpenDialog({
    properties: ['openFile'],
    filters: [{ name: 'Audio', extensions: ['wav', 'mp3', 'm4a', 'flac', 'ogg', 'aiff', 'aif'] }],
  });
  return r.canceled ? null : r.filePaths[0];
});
ipcMain.on('open-output', (_e, kind) => { if (kind === 'audience' || kind === 'stage') openOutput(kind); });

app.on('window-all-closed', () => app.quit());
app.on('before-quit', () => { if (core) core.kill(); });
