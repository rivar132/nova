import { app, BrowserWindow, Menu, Tray, nativeImage, screen, shell } from 'electron';
import fs from 'fs';
import path from 'path';
import { initDb, flushDb, getSettings } from './db';
import { registerIpc } from './ipc';
import { startScheduler } from './backups';

let win: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;

function iconPath() { return app.isPackaged ? path.join(process.resourcesPath, 'icon.png') : path.join(app.getAppPath(), 'build', 'icon.png'); }
function ensureTray() {
  if (tray || !fs.existsSync(iconPath())) return;
  tray = new Tray(nativeImage.createFromPath(iconPath()).resize({ width: 20, height: 20 }));
  tray.setToolTip('NOVA CLIENT');
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open NOVA CLIENT', click: () => { win?.show(); win?.focus(); } }, { label: 'Quit', click: () => { quitting = true; app.quit(); } }]));
  tray.on('click', () => { win?.show(); win?.focus(); });
}

function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, wa.width - 40), height: Math.min(800, wa.height - 40),
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: true,
    resizable: false, maximizable: false, title: 'NOVA CLIENT', icon: fs.existsSync(iconPath()) ? iconPath() : undefined,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.on('close', (e) => {
    if (!quitting && getSettings().closeBehavior === 'tray') { e.preventDefault(); ensureTray(); win?.hide(); }
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('http://localhost:5173') && !url.startsWith('file://')) e.preventDefault();
  });
  if (process.env.NODE_ENV === 'development') win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '../dist/index.html'));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.whenReady().then(async () => {
    Menu.setApplicationMenu(null);
    await initDb();
    registerIpc(() => win);
    createWindow();
    startScheduler();
  });
  app.on('before-quit', () => { quitting = true; flushDb(); });
  app.on('window-all-closed', () => app.quit());
}
