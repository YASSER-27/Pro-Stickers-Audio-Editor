import { app } from 'electron';
import * as path from 'path';
import * as fs from 'fs';

export function getFfmpegPath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const raw: string = require('ffmpeg-static');
  if (app.isPackaged) {
    return raw.replace('app.asar', 'app.asar.unpacked');
  }
  return raw;
}

export function getFfprobePath(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const raw: string = require('ffprobe-static').path;
  if (app.isPackaged) {
    return raw.replace('app.asar', 'app.asar.unpacked');
  }
  return raw;
}

export function getYtdlpPath(): string {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'ytb dl', 'engine.exe');
  }
  return path.join(app.getAppPath(), 'ytb dl', 'engine.exe');
}

export function getWorkDir(): string {
  const dir = path.join(app.getPath('userData'), 'work');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getSavedDir(): string {
  const dir = path.join(app.getPath('userData'), 'saved');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getThumbsDir(): string {
  const dir = path.join(app.getPath('userData'), 'thumbs');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
