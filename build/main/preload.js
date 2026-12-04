"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const electron_1 = require("electron");
const api = {
    pickVideo: () => electron_1.ipcRenderer.invoke('dialog:pickVideo'),
    pickAudio: () => electron_1.ipcRenderer.invoke('dialog:pickAudio'),
    pickSticker: () => electron_1.ipcRenderer.invoke('dialog:pickSticker'),
    pickZip: () => electron_1.ipcRenderer.invoke('dialog:pickZip'),
    probeLink: (url) => electron_1.ipcRenderer.invoke('media:probeLink', url),
    downloadLink: (url) => electron_1.ipcRenderer.invoke('media:downloadLink', url),
    probeMedia: (filePath) => electron_1.ipcRenderer.invoke('media:probe', filePath),
    extractThumbnails: (filePath, duration, count) => electron_1.ipcRenderer.invoke('media:thumbs', filePath, duration, count),
    extractWaveform: (filePath, buckets) => electron_1.ipcRenderer.invoke('media:waveform', filePath, buckets),
    exportClip: (params) => electron_1.ipcRenderer.invoke('media:exportClip', params),
    saveExistingPair: (stickerPath, audioPath, name) => electron_1.ipcRenderer.invoke('media:saveExistingPair', stickerPath, audioPath, name),
    parseZip: (zipPath) => electron_1.ipcRenderer.invoke('media:parseZip', zipPath),
    getSavedItems: () => electron_1.ipcRenderer.invoke('saved:list'),
    deleteSavedItem: (id) => electron_1.ipcRenderer.invoke('saved:delete', id),
    copyFiles: (filePaths) => electron_1.ipcRenderer.invoke('clipboard:copyFiles', filePaths),
    saveFileToDisk: (sourcePath, defaultName) => electron_1.ipcRenderer.invoke('dialog:saveFile', sourcePath, defaultName),
    readFileBytes: (filePath) => electron_1.ipcRenderer.invoke('fs:readBytes', filePath),
    framesToTempMp4: (frames, fps) => electron_1.ipcRenderer.invoke('media:framesToTempMp4', frames, fps),
    openExternal: (url) => electron_1.ipcRenderer.invoke('app:openExternal', url),
    checkForUpdates: () => electron_1.ipcRenderer.invoke('updater:check'),
    downloadUpdate: () => electron_1.ipcRenderer.invoke('updater:download'),
    onUpdaterEvent: (cb) => {
        electron_1.ipcRenderer.on('updater:event', (_e, data) => cb(data));
    }
};
electron_1.contextBridge.exposeInMainWorld('stickApi', api);
