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
exports.getFfmpegPath = getFfmpegPath;
exports.getFfprobePath = getFfprobePath;
exports.getYtdlpPath = getYtdlpPath;
exports.getWorkDir = getWorkDir;
exports.getSavedDir = getSavedDir;
exports.getThumbsDir = getThumbsDir;
const electron_1 = require("electron");
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
function getFfmpegPath() {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const raw = require('ffmpeg-static');
    if (electron_1.app.isPackaged) {
        return raw.replace('app.asar', 'app.asar.unpacked');
    }
    return raw;
}
function getFfprobePath() {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const raw = require('ffprobe-static').path;
    if (electron_1.app.isPackaged) {
        return raw.replace('app.asar', 'app.asar.unpacked');
    }
    return raw;
}
function getYtdlpPath() {
    if (electron_1.app.isPackaged) {
        return path.join(process.resourcesPath, 'ytb dl', 'engine.exe');
    }
    return path.join(electron_1.app.getAppPath(), 'ytb dl', 'engine.exe');
}
function getWorkDir() {
    const dir = path.join(electron_1.app.getPath('userData'), 'work');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
function getSavedDir() {
    const dir = path.join(electron_1.app.getPath('userData'), 'saved');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
function getThumbsDir() {
    const dir = path.join(electron_1.app.getPath('userData'), 'thumbs');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
}
