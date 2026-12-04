import { app, BrowserWindow, dialog, ipcMain, Menu, shell } from 'electron';
import { autoUpdater } from 'electron-updater';
import * as path from 'path';
import * as fs from 'fs';
import {
  probeMedia,
  extractThumbnails,
  extractWaveform,
  probeLink,
  downloadFromLink,
  exportClip,
  parseZipStickers,
  saveExistingStickerPair,
  framesToTempMp4
} from './media';
import {
  copyFilesToClipboard,
  loadSavedItems,
  saveSavedItems,
  deleteSavedItemFiles
} from './clipboard';
import { ExportClipParams } from './types';

let mainWindow: BrowserWindow | null = null;

function createWindow() {
  Menu.setApplicationMenu(null);
  mainWindow = new BrowserWindow({
    width: 1000,
    height: 800,
    minWidth: 1000,
    minHeight: 800,
    backgroundColor: '#111111',
    title: 'Stick',
    icon: path.join(app.getAppPath(), 'assets/icon.png'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));

  // DevTools only via Ctrl+Shift+I (never auto-opened)
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.control && input.shift && input.key.toLowerCase() === 'i') {
      event.preventDefault();
      mainWindow?.webContents.toggleDevTools();
    }
  });

  // Always open external links in default OS browser, never inside app
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (/^https?:\/\//i.test(url)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });
}

app.whenReady().then(() => {
  createWindow();

  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => {
    mainWindow?.webContents.send('updater:event', { state: 'checking' });
  });
  autoUpdater.on('update-available', (info) => {
    mainWindow?.webContents.send('updater:event', { state: 'available', version: info.version });
  });
  autoUpdater.on('update-not-available', () => {
    mainWindow?.webContents.send('updater:event', { state: 'none' });
  });
  autoUpdater.on('download-progress', (progress) => {
    mainWindow?.webContents.send('updater:event', { state: 'progress', percent: Math.round(progress.percent) });
  });
  autoUpdater.on('update-downloaded', () => {
    mainWindow?.webContents.send('updater:event', { state: 'downloaded' });
    setTimeout(() => {
      autoUpdater.quitAndInstall(true, true);
    }, 300);
  });
  autoUpdater.on('error', (err) => {
    mainWindow?.webContents.send('updater:event', { state: 'error', message: err.message });
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});

ipcMain.handle('dialog:pickVideo', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'gif', 'webp'] }]
  });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle('dialog:pickAudio', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'Audio', extensions: ['ogg', 'mp3', 'wav', 'm4a', 'opus', 'aac'] }]
  });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle('dialog:pickSticker', async () => {
  if (!mainWindow) return [];
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'Sticker & Audio', extensions: ['webp', 'ogg', 'gif', 'mp4'] }]
  });
  return res.canceled ? [] : res.filePaths;
});

ipcMain.handle('dialog:pickZip', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    properties: ['openFile'],
    filters: [{ name: 'ZIP', extensions: ['zip'] }]
  });
  return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});

ipcMain.handle('dialog:saveFile', async (_e, sourcePath: string, defaultName: string) => {
  if (!mainWindow || !sourcePath || !fs.existsSync(sourcePath)) return null;
  const ext = path.extname(sourcePath).replace('.', '');
  const res = await dialog.showSaveDialog(mainWindow, {
    defaultPath: defaultName,
    filters: [{ name: ext.toUpperCase(), extensions: [ext || '*'] }]
  });
  if (res.canceled || !res.filePath) return null;
  fs.copyFileSync(sourcePath, res.filePath);
  return res.filePath;
});

ipcMain.handle('media:probeLink', async (_e, url: string) => {
  return probeLink(url);
});

ipcMain.handle('media:downloadLink', async (_e, url: string) => {
  return downloadFromLink(url);
});

ipcMain.handle('media:probe', async (_e, filePath: string) => {
  return probeMedia(filePath);
});

ipcMain.handle('media:thumbs', async (_e, filePath: string, duration: number, count?: number) => {
  return extractThumbnails(filePath, duration, count);
});

ipcMain.handle('media:waveform', async (_e, filePath: string, buckets?: number) => {
  return extractWaveform(filePath, buckets);
});

ipcMain.handle('media:exportClip', async (_e, params: ExportClipParams) => {
  const item = await exportClip(params);
  const items = loadSavedItems();
  items.unshift(item);
  saveSavedItems(items);
  return item;
});

ipcMain.handle('media:saveExistingPair', async (_e, stickerPath: string, audioPath?: string, name?: string) => {
  const item = await saveExistingStickerPair(stickerPath, audioPath, name);
  const items = loadSavedItems();
  items.unshift(item);
  saveSavedItems(items);
  return item;
});

ipcMain.handle('media:parseZip', async (_e, zipPath: string) => {
  return parseZipStickers(zipPath);
});

ipcMain.handle('saved:list', async () => {
  return loadSavedItems();
});

ipcMain.handle('saved:delete', async (_e, id: string) => {
  const items = loadSavedItems();
  const target = items.find((i) => i.id === id);
  if (target) {
    deleteSavedItemFiles(target);
  }
  const next = items.filter((i) => i.id !== id);
  saveSavedItems(next);
  return next;
});

ipcMain.handle('clipboard:copyFiles', async (_e, filePaths: string[]) => {
  await copyFilesToClipboard(filePaths);
  return true;
});

ipcMain.handle('fs:readBytes', async (_e, filePath: string) => {
  return fs.readFileSync(filePath);
});

ipcMain.handle('media:framesToTempMp4', async (_e, frames: Uint8Array[], fps: number) => {
  return framesToTempMp4(frames.map((f) => Buffer.from(f)), fps);
});

ipcMain.handle('app:openExternal', async (_e, url: string) => {
  await shell.openExternal(url);
});

ipcMain.handle('updater:check', async () => {
  if (!app.isPackaged) {
    mainWindow?.webContents.send('updater:event', { state: 'none' });
    return;
  }
  await autoUpdater.checkForUpdates();
});

ipcMain.handle('updater:download', async () => {
  if (!app.isPackaged) return;
  await autoUpdater.downloadUpdate();
});
