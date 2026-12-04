import { contextBridge, ipcRenderer } from 'electron';
import { ExportClipParams, MediaInfo, SavedItem, ZipPairItem } from './types';

export interface StickApi {
  pickVideo: () => Promise<string | null>;
  pickAudio: () => Promise<string | null>;
  pickSticker: () => Promise<string[]>;
  pickZip: () => Promise<string | null>;
  probeLink: (url: string) => Promise<{ url: string; title: string; thumbnail: string; duration: number }>;
  downloadLink: (url: string) => Promise<string>;
  probeMedia: (filePath: string) => Promise<MediaInfo>;
  extractThumbnails: (filePath: string, duration: number, count?: number) => Promise<string[]>;
  extractWaveform: (filePath: string, buckets?: number) => Promise<number[]>;
  exportClip: (params: ExportClipParams) => Promise<SavedItem>;
  saveExistingPair: (stickerPath: string, audioPath?: string, name?: string) => Promise<SavedItem>;
  parseZip: (zipPath: string) => Promise<ZipPairItem[]>;
  getSavedItems: () => Promise<SavedItem[]>;
  deleteSavedItem: (id: string) => Promise<SavedItem[]>;
  copyFiles: (filePaths: string[]) => Promise<boolean>;
  saveFileToDisk: (sourcePath: string, defaultName: string) => Promise<string | null>;
  readFileBytes: (filePath: string) => Promise<Uint8Array>;
  framesToTempMp4: (frames: Uint8Array[], fps: number) => Promise<string>;
  openExternal: (url: string) => Promise<void>;
  checkForUpdates: () => Promise<void>;
  downloadUpdate: () => Promise<void>;
  onUpdaterEvent: (cb: (data: { state: string; version?: string; percent?: number; message?: string }) => void) => void;
}

const api: StickApi = {
  pickVideo: () => ipcRenderer.invoke('dialog:pickVideo'),
  pickAudio: () => ipcRenderer.invoke('dialog:pickAudio'),
  pickSticker: () => ipcRenderer.invoke('dialog:pickSticker'),
  pickZip: () => ipcRenderer.invoke('dialog:pickZip'),
  probeLink: (url) => ipcRenderer.invoke('media:probeLink', url),
  downloadLink: (url) => ipcRenderer.invoke('media:downloadLink', url),
  probeMedia: (filePath) => ipcRenderer.invoke('media:probe', filePath),
  extractThumbnails: (filePath, duration, count) => ipcRenderer.invoke('media:thumbs', filePath, duration, count),
  extractWaveform: (filePath, buckets) => ipcRenderer.invoke('media:waveform', filePath, buckets),
  exportClip: (params) => ipcRenderer.invoke('media:exportClip', params),
  saveExistingPair: (stickerPath, audioPath, name) => ipcRenderer.invoke('media:saveExistingPair', stickerPath, audioPath, name),
  parseZip: (zipPath) => ipcRenderer.invoke('media:parseZip', zipPath),
  getSavedItems: () => ipcRenderer.invoke('saved:list'),
  deleteSavedItem: (id) => ipcRenderer.invoke('saved:delete', id),
  copyFiles: (filePaths) => ipcRenderer.invoke('clipboard:copyFiles', filePaths),
  saveFileToDisk: (sourcePath, defaultName) => ipcRenderer.invoke('dialog:saveFile', sourcePath, defaultName),
  readFileBytes: (filePath) => ipcRenderer.invoke('fs:readBytes', filePath),
  framesToTempMp4: (frames, fps) => ipcRenderer.invoke('media:framesToTempMp4', frames, fps),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  checkForUpdates: () => ipcRenderer.invoke('updater:check'),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  onUpdaterEvent: (cb) => {
    ipcRenderer.on('updater:event', (_e, data) => cb(data));
  }
};

contextBridge.exposeInMainWorld('stickApi', api);
