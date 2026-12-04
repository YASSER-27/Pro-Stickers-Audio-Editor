"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const electron_updater_1 = require("electron-updater");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const media_1 = require("./media");
const clipboard_1 = require("./clipboard");
let mainWindow = null;
function createWindow() {
    electron_1.Menu.setApplicationMenu(null);
    mainWindow = new electron_1.BrowserWindow({
        width: 1000,
        height: 800,
        minWidth: 1000,
        minHeight: 800,
        backgroundColor: '#111111',
        title: 'Stick',
        icon: path.join(electron_1.app.getAppPath(), 'assets/icon.png'),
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
            void electron_1.shell.openExternal(url);
        }
        return { action: 'deny' };
    });
    mainWindow.webContents.on('will-navigate', (event, url) => {
        if (/^https?:\/\//i.test(url)) {
            event.preventDefault();
            void electron_1.shell.openExternal(url);
        }
    });
}
electron_1.app.whenReady().then(() => {
    createWindow();
    electron_updater_1.autoUpdater.autoDownload = false;
    electron_updater_1.autoUpdater.autoInstallOnAppQuit = true;
    electron_updater_1.autoUpdater.on('checking-for-update', () => {
        mainWindow?.webContents.send('updater:event', { state: 'checking' });
    });
    electron_updater_1.autoUpdater.on('update-available', (info) => {
        mainWindow?.webContents.send('updater:event', { state: 'available', version: info.version });
    });
    electron_updater_1.autoUpdater.on('update-not-available', () => {
        mainWindow?.webContents.send('updater:event', { state: 'none' });
    });
    electron_updater_1.autoUpdater.on('download-progress', (progress) => {
        mainWindow?.webContents.send('updater:event', { state: 'progress', percent: Math.round(progress.percent) });
    });
    electron_updater_1.autoUpdater.on('update-downloaded', () => {
        mainWindow?.webContents.send('updater:event', { state: 'downloaded' });
        setTimeout(() => {
            electron_updater_1.autoUpdater.quitAndInstall(true, true);
        }, 300);
    });
    electron_updater_1.autoUpdater.on('error', (err) => {
        mainWindow?.webContents.send('updater:event', { state: 'error', message: err.message });
    });
    electron_1.app.on('activate', () => {
        if (electron_1.BrowserWindow.getAllWindows().length === 0)
            createWindow();
    });
});
electron_1.app.on('window-all-closed', () => {
    if (process.platform !== 'darwin')
        electron_1.app.quit();
});
electron_1.ipcMain.handle('dialog:pickVideo', async () => {
    if (!mainWindow)
        return null;
    const res = await electron_1.dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        filters: [{ name: 'Video', extensions: ['mp4', 'mov', 'webm', 'mkv', 'avi', 'gif', 'webp'] }]
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});
electron_1.ipcMain.handle('dialog:pickAudio', async () => {
    if (!mainWindow)
        return null;
    const res = await electron_1.dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        filters: [{ name: 'Audio', extensions: ['ogg', 'mp3', 'wav', 'm4a', 'opus', 'aac'] }]
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});
electron_1.ipcMain.handle('dialog:pickSticker', async () => {
    if (!mainWindow)
        return [];
    const res = await electron_1.dialog.showOpenDialog(mainWindow, {
        properties: ['openFile', 'multiSelections'],
        filters: [{ name: 'Sticker & Audio', extensions: ['webp', 'ogg', 'gif', 'mp4'] }]
    });
    return res.canceled ? [] : res.filePaths;
});
electron_1.ipcMain.handle('dialog:pickZip', async () => {
    if (!mainWindow)
        return null;
    const res = await electron_1.dialog.showOpenDialog(mainWindow, {
        properties: ['openFile'],
        filters: [{ name: 'ZIP', extensions: ['zip'] }]
    });
    return res.canceled || res.filePaths.length === 0 ? null : res.filePaths[0];
});
electron_1.ipcMain.handle('dialog:saveFile', async (_e, sourcePath, defaultName) => {
    if (!mainWindow || !sourcePath || !fs.existsSync(sourcePath))
        return null;
    const ext = path.extname(sourcePath).replace('.', '');
    const res = await electron_1.dialog.showSaveDialog(mainWindow, {
        defaultPath: defaultName,
        filters: [{ name: ext.toUpperCase(), extensions: [ext || '*'] }]
    });
    if (res.canceled || !res.filePath)
        return null;
    fs.copyFileSync(sourcePath, res.filePath);
    return res.filePath;
});
electron_1.ipcMain.handle('media:probeLink', async (_e, url) => {
    return (0, media_1.probeLink)(url);
});
electron_1.ipcMain.handle('media:downloadLink', async (_e, url) => {
    return (0, media_1.downloadFromLink)(url);
});
electron_1.ipcMain.handle('media:probe', async (_e, filePath) => {
    return (0, media_1.probeMedia)(filePath);
});
electron_1.ipcMain.handle('media:thumbs', async (_e, filePath, duration, count) => {
    return (0, media_1.extractThumbnails)(filePath, duration, count);
});
electron_1.ipcMain.handle('media:waveform', async (_e, filePath, buckets) => {
    return (0, media_1.extractWaveform)(filePath, buckets);
});
electron_1.ipcMain.handle('media:exportClip', async (_e, params) => {
    const item = await (0, media_1.exportClip)(params);
    const items = (0, clipboard_1.loadSavedItems)();
    items.unshift(item);
    (0, clipboard_1.saveSavedItems)(items);
    return item;
});
electron_1.ipcMain.handle('media:saveExistingPair', async (_e, stickerPath, audioPath, name) => {
    const item = await (0, media_1.saveExistingStickerPair)(stickerPath, audioPath, name);
    const items = (0, clipboard_1.loadSavedItems)();
    items.unshift(item);
    (0, clipboard_1.saveSavedItems)(items);
    return item;
});
electron_1.ipcMain.handle('media:parseZip', async (_e, zipPath) => {
    return (0, media_1.parseZipStickers)(zipPath);
});
electron_1.ipcMain.handle('saved:list', async () => {
    return (0, clipboard_1.loadSavedItems)();
});
electron_1.ipcMain.handle('saved:delete', async (_e, id) => {
    const items = (0, clipboard_1.loadSavedItems)();
    const target = items.find((i) => i.id === id);
    if (target) {
        (0, clipboard_1.deleteSavedItemFiles)(target);
    }
    const next = items.filter((i) => i.id !== id);
    (0, clipboard_1.saveSavedItems)(next);
    return next;
});
electron_1.ipcMain.handle('clipboard:copyFiles', async (_e, filePaths) => {
    await (0, clipboard_1.copyFilesToClipboard)(filePaths);
    return true;
});
electron_1.ipcMain.handle('fs:readBytes', async (_e, filePath) => {
    return fs.readFileSync(filePath);
});
electron_1.ipcMain.handle('media:framesToTempMp4', async (_e, frames, fps) => {
    return (0, media_1.framesToTempMp4)(frames.map((f) => Buffer.from(f)), fps);
});
electron_1.ipcMain.handle('app:openExternal', async (_e, url) => {
    await electron_1.shell.openExternal(url);
});
electron_1.ipcMain.handle('updater:check', async () => {
    if (!electron_1.app.isPackaged) {
        mainWindow?.webContents.send('updater:event', { state: 'none' });
        return;
    }
    await electron_updater_1.autoUpdater.checkForUpdates();
});
electron_1.ipcMain.handle('updater:download', async () => {
    if (!electron_1.app.isPackaged)
        return;
    await electron_updater_1.autoUpdater.downloadUpdate();
});
