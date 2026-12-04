import { execFile } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { getSavedDir } from './paths';
import { SavedItem } from './types';

export function copyFilesToClipboard(filePaths: string[]): Promise<void> {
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
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', psScript],
      { windowsHide: true },
      (err) => {
        if (err) reject(err);
        else resolve();
      }
    );
  });
}

function getIndexPath(): string {
  return path.join(getSavedDir(), 'saved.json');
}

export function loadSavedItems(): SavedItem[] {
  const idxPath = getIndexPath();
  if (!fs.existsSync(idxPath)) return [];
  try {
    const raw = fs.readFileSync(idxPath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSavedItems(items: SavedItem[]): void {
  fs.writeFileSync(getIndexPath(), JSON.stringify(items, null, 2), 'utf-8');
}

export function deleteSavedItemFiles(item: SavedItem): void {
  const dirs = new Set<string>();
  for (const p of [item.stickerPath, item.mp4Path, item.oggPath]) {
    if (p && fs.existsSync(p)) {
      dirs.add(path.dirname(p));
    }
  }
  const savedRoot = getSavedDir();
  for (const d of dirs) {
    if (d !== savedRoot && d.startsWith(savedRoot)) {
      fs.rmSync(d, { recursive: true, force: true });
    }
  }
}
