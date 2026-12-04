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
exports.copyFilesToClipboard = copyFilesToClipboard;
exports.loadSavedItems = loadSavedItems;
exports.saveSavedItems = saveSavedItems;
exports.deleteSavedItemFiles = deleteSavedItemFiles;
const child_process_1 = require("child_process");
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const paths_1 = require("./paths");
function copyFilesToClipboard(filePaths) {
    const valid = filePaths.filter((p) => p && fs.existsSync(p));
    if (valid.length === 0) {
        return Promise.reject(new Error('No valid files to copy'));
    }
    const escapedList = valid.map((p) => `'${p.replace(/'/g, "''")}'`).join(',');
    const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$col = New-Object System.Collections.Specialized.StringCollection
foreach ($f in @(${escapedList})) {
  [void]$col.Add($f)
}
[System.Windows.Forms.Clipboard]::SetFileDropList($col)
`;
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)('powershell.exe', ['-NoProfile', '-STA', '-Command', psScript], { windowsHide: true }, (err) => {
            if (err)
                reject(err);
            else
                resolve();
        });
    });
}
function getIndexPath() {
    return path.join((0, paths_1.getSavedDir)(), 'saved.json');
}
function loadSavedItems() {
    const idxPath = getIndexPath();
    if (!fs.existsSync(idxPath))
        return [];
    try {
        const raw = fs.readFileSync(idxPath, 'utf-8');
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    }
    catch {
        return [];
    }
}
function saveSavedItems(items) {
    fs.writeFileSync(getIndexPath(), JSON.stringify(items, null, 2), 'utf-8');
}
function deleteSavedItemFiles(item) {
    const dirs = new Set();
    for (const p of [item.stickerPath, item.mp4Path, item.oggPath]) {
        if (p && fs.existsSync(p)) {
            dirs.add(path.dirname(p));
        }
    }
    const savedRoot = (0, paths_1.getSavedDir)();
    for (const d of dirs) {
        if (d !== savedRoot && d.startsWith(savedRoot)) {
            fs.rmSync(d, { recursive: true, force: true });
        }
    }
}
