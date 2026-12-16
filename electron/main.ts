import { app, BrowserWindow, Menu, screen, shell } from 'electron';
import path from 'path';
import { getDb } from './db';
import { registerIpc } from './ipc';
import { startScheduler } from './backups';

let win: BrowserWindow | null = null;

function createWindow() {
  const wa = screen.getPrimaryDisplay().workAreaSize;
  win = new BrowserWindow({
    width: Math.min(1280, wa.width - 40), height: Math.min(800, wa.height - 40),
    frame: false, transparent: true, backgroundColor: '#00000000', hasShadow: true,
    resizable: false, maximizable: false, title: 'NOVA CLIENT',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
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
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    getDb();
    registerIpc(() => win);
    createWindow();
    startScheduler();
  });
  app.on('window-all-closed', () => app.quit());
}
