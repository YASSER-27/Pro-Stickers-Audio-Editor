import { spawn, execFile } from 'child_process';
import * as path from 'path';
import * as fs from 'fs';
import AdmZip from 'adm-zip';
import { getFfmpegPath, getFfprobePath, getYtdlpPath, getWorkDir, getSavedDir, getThumbsDir } from './paths';
import { ExportClipParams, MediaInfo, SavedItem, ZipPairItem } from './types';

function execFileAsync(cmd: string, args: string[]): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { maxBuffer: 20 * 1024 * 1024, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error(`${err.message}\n${stderr}`));
        return;
      }
      resolve({ stdout, stderr });
    });
  });
}

export async function probeMedia(filePath: string): Promise<MediaInfo> {
  const ffprobe = getFfprobePath();
  const { stdout } = await execFileAsync(ffprobe, [
    '-v', 'quiet',
    '-print_format', 'json',
    '-show_format',
    '-show_streams',
    filePath
  ]);
  const data = JSON.parse(stdout);
  const streams: Array<Record<string, unknown>> = data.streams || [];
  const vStream = streams.find((s) => s.codec_type === 'video');
  const aStream = streams.find((s) => s.codec_type === 'audio');

  let duration = Number(data.format?.duration || 0);
  if (!Number.isFinite(duration) || duration <= 0) {
    duration = Number(vStream?.duration || aStream?.duration || 0);
  }
  const ext = path.extname(filePath).toLowerCase();
  if ((!Number.isFinite(duration) || duration <= 0) && (ext === '.webp' || ext === '.gif' || ext === '.png' || ext === '.jpg')) {
    duration = 5;
  }

  return {
    path: filePath,
    duration: Math.max(0.1, duration),
    width: Number(vStream?.width || 512),
    height: Number(vStream?.height || 512),
    hasAudio: Boolean(aStream),
    ext
  };
}

export async function extractThumbnails(filePath: string, duration: number, count = 12): Promise<string[]> {
  const ffmpeg = getFfmpegPath();
  const thumbsDir = path.join(getThumbsDir(), `t_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`);
  fs.mkdirSync(thumbsDir, { recursive: true });

  const safeDur = Math.max(0.5, duration);
  const fps = Math.max(0.1, count / safeDur);

  try {
    await execFileAsync(ffmpeg, [
      '-y',
      '-i', filePath,
      '-vf', `fps=${fps.toFixed(4)},scale=96:-1`,
      '-frames:v', String(count),
      '-q:v', '8',
      path.join(thumbsDir, 'thumb_%03d.jpg')
    ]);

    const files = fs.readdirSync(thumbsDir)
      .filter((f) => f.endsWith('.jpg'))
      .sort();

    return files.map((f) => {
      const buf = fs.readFileSync(path.join(thumbsDir, f));
      return `data:image/jpeg;base64,${buf.toString('base64')}`;
    });
  } catch {
    return [];
  } finally {
    fs.rmSync(thumbsDir, { recursive: true, force: true });
  }
}

export async function extractWaveform(filePath: string, buckets = 120): Promise<number[]> {
  const ffmpeg = getFfmpegPath();
  return new Promise((resolve) => {
    const proc = spawn(ffmpeg, [
      '-i', filePath,
      '-vn',
      '-ac', '1',
      '-ar', '4000',
      '-f', 's16le',
      'pipe:1'
    ], { windowsHide: true });

    const chunks: Buffer[] = [];
    proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    proc.on('error', () => resolve(new Array(buckets).fill(0.1)));
    proc.on('close', (code) => {
      if (code !== 0 || chunks.length === 0) {
        resolve(new Array(buckets).fill(0.1));
        return;
      }
      const raw = Buffer.concat(chunks);
      const totalSamples = Math.floor(raw.length / 2);
      if (totalSamples < buckets) {
        resolve(new Array(buckets).fill(0.15));
        return;
      }
      const step = Math.floor(totalSamples / buckets);
      const peaks: number[] = [];
      let maxPeak = 1;
      for (let i = 0; i < buckets; i++) {
        let peak = 0;
        const start = i * step;
        const end = Math.min(totalSamples, start + step);
        for (let j = start; j < end; j++) {
          const val = Math.abs(raw.readInt16LE(j * 2));
          if (val > peak) peak = val;
        }
        peaks.push(peak);
        if (peak > maxPeak) maxPeak = peak;
      }
      resolve(peaks.map((p) => Math.max(0.06, p / maxPeak)));
    });
  });
}

export async function framesToTempMp4(frames: Uint8Array[], fps: number): Promise<string> {
  const ffmpeg = getFfmpegPath();
  const workDir = getWorkDir();
  const id = `webp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const framesDir = path.join(workDir, id);
  fs.mkdirSync(framesDir, { recursive: true });

  const outMp4 = path.join(workDir, `${id}.mp4`);
  try {
    for (let i = 0; i < frames.length; i++) {
      const num = String(i + 1).padStart(4, '0');
      fs.writeFileSync(path.join(framesDir, `frame_${num}.png`), frames[i]);
    }
    const safeFps = Math.max(1, Math.min(60, fps || 15));
    await execFileAsync(ffmpeg, [
      '-y',
      '-framerate', String(safeFps),
      '-i', path.join(framesDir, 'frame_%04d.png'),
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
      '-c:v', 'libx264',
      '-preset', 'ultrafast',
      '-crf', '18',
      '-pix_fmt', 'yuv420p',
      outMp4
    ]);
    return outMp4;
  } finally {
    fs.rmSync(framesDir, { recursive: true, force: true });
  }
}

export interface LinkPreviewInfo {
  url: string;
  title: string;
  thumbnail: string;
  duration: number;
}

export async function probeLink(url: string): Promise<LinkPreviewInfo> {
  const ytdlp = getYtdlpPath();
  if (!fs.existsSync(ytdlp)) {
    throw new Error('Download engine not found');
  }
  const { stdout } = await execFileAsync(ytdlp, [
    '--no-playlist',
    '--dump-single-json',
    '--skip-download',
    url
  ]);
  const info = JSON.parse(stdout);
  return {
    url,
    title: String(info.title || 'Video'),
    thumbnail: String(info.thumbnail || ''),
    duration: Number(info.duration || 0)
  };
}

export async function downloadFromLink(url: string): Promise<string> {
  const ytdlp = getYtdlpPath();
  if (!fs.existsSync(ytdlp)) {
    throw new Error('Download engine not found');
  }
  const ffmpegDir = path.dirname(getFfmpegPath());
  const workDir = getWorkDir();
  const stamp = `dl_${Date.now()}`;
  const outTemplate = path.join(workDir, `${stamp}.%(ext)s`);

  await execFileAsync(ytdlp, [
    '--no-playlist',
    '--ffmpeg-location', ffmpegDir,
    '-f', 'bestvideo[height<=480][ext=mp4]+bestaudio[ext=m4a]/best[height<=480][ext=mp4]/best[height<=480]/best',
    '--merge-output-format', 'mp4',
    '-o', outTemplate,
    url
  ]);

  const found = fs.readdirSync(workDir).find((f) => f.startsWith(stamp));
  if (!found) {
    throw new Error('Download completed but output file was not found');
  }
  return path.join(workDir, found);
}

export async function exportClip(params: ExportClipParams): Promise<SavedItem> {
  const ffmpeg = getFfmpegPath();
  const savedDir = getSavedDir();
  const id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const itemDir = path.join(savedDir, id);
  fs.mkdirSync(itemDir, { recursive: true });

  const baseName = (params.name || `clip_${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`)
    .replace(/[<>:"/\\|?*]/g, '_');

  const mp4Path = path.join(itemDir, `${baseName}.mp4`);
  const stickerPath = path.join(itemDir, `${baseName}.webp`);
  const oggPath = path.join(itemDir, `${baseName}.ogg`);

  const clipDur = Math.max(0.2, Math.min(10, params.duration));
  const startTime = Math.max(0, params.startTime);

  const hasVideo = Boolean(params.videoPath && fs.existsSync(params.videoPath));
  const hasAddedAudio = Boolean(params.audioPath && fs.existsSync(params.audioPath));

  let videoHasAudio = false;
  let videoExt = '';
  if (hasVideo && params.videoPath) {
    try {
      const info = await probeMedia(params.videoPath);
      videoHasAudio = info.hasAudio;
      videoExt = info.ext;
    } catch {
      videoHasAudio = false;
    }
  }

  const useOriginalAudio = hasVideo && videoHasAudio && !params.muteOriginal;
  const hasAnyAudio = useOriginalAudio || hasAddedAudio;

  // Build video filter for 512x512
  const vfParts: string[] = [];
  if (params.crop && params.crop.w > 8 && params.crop.h > 8) {
    const cx = Math.max(0, Math.round(params.crop.x));
    const cy = Math.max(0, Math.round(params.crop.y));
    const cw = Math.max(16, Math.round(params.crop.w));
    const ch = Math.max(16, Math.round(params.crop.h));
    vfParts.push(`crop=${cw}:${ch}:${cx}:${cy}`);
    vfParts.push('scale=512:512');
  } else {
    vfParts.push('scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=black');
  }
  vfParts.push('setsar=1');
  const vfString = vfParts.join(',');

  // 1. Render MP4 (512x512, fast preset 360p or 480p quality)
  const crf = params.quality === '360p' ? '28' : '23';
  const preset = params.quality === '360p' ? 'ultrafast' : 'veryfast';

  if (hasVideo && params.videoPath) {
    const args: string[] = ['-y'];
    const isStaticOrWebp = videoExt === '.webp' || videoExt === '.png' || videoExt === '.jpg' || videoExt === '.jpeg';

    if (isStaticOrWebp && videoExt !== '.webp') {
      args.push('-loop', '1', '-t', clipDur.toFixed(3), '-i', params.videoPath);
    } else {
      args.push('-ss', startTime.toFixed(3), '-t', clipDur.toFixed(3), '-i', params.videoPath);
    }

    if (hasAddedAudio && params.audioPath) {
      args.push('-ss', Math.max(0, params.audioStartTime).toFixed(3), '-t', clipDur.toFixed(3), '-i', params.audioPath);
    }

    args.push('-vf', vfString);

    if (hasAddedAudio && useOriginalAudio) {
      args.push('-filter_complex', '[0:a][1:a]amix=inputs=2:duration=shortest[aout]', '-map', '0:v', '-map', '[aout]');
    } else if (hasAddedAudio) {
      args.push('-map', '0:v', '-map', '1:a');
    } else if (useOriginalAudio) {
      args.push('-map', '0:v', '-map', '0:a');
    } else {
      args.push('-an');
    }

    args.push(
      '-c:v', 'libx264',
      '-preset', preset,
      '-crf', crf,
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart'
    );
    if (hasAnyAudio) {
      args.push('-c:a', 'aac', '-b:a', '96k', '-shortest');
    }
    args.push(mp4Path);

    await execFileAsync(ffmpeg, args);

    // 2. Render animated WebP sticker (512x512)
    await execFileAsync(ffmpeg, [
      '-y',
      '-ss', startTime.toFixed(3),
      '-t', clipDur.toFixed(3),
      '-i', params.videoPath,
      '-vf', `${vfString},fps=15`,
      '-c:v', 'libwebp',
      '-lossless', '0',
      '-q:v', '55',
      '-loop', '0',
      '-an',
      stickerPath
    ]);
  }

  // 3. Render OGG audio if any audio exists
  let finalOggPath: string | undefined;
  if (hasAnyAudio) {
    const oggArgs: string[] = ['-y'];
    if (hasAddedAudio && params.audioPath && useOriginalAudio && params.videoPath) {
      oggArgs.push(
        '-ss', startTime.toFixed(3), '-t', clipDur.toFixed(3), '-i', params.videoPath,
        '-ss', Math.max(0, params.audioStartTime).toFixed(3), '-t', clipDur.toFixed(3), '-i', params.audioPath,
        '-filter_complex', '[0:a][1:a]amix=inputs=2:duration=shortest[aout]',
        '-map', '[aout]'
      );
    } else if (hasAddedAudio && params.audioPath) {
      oggArgs.push('-ss', Math.max(0, params.audioStartTime).toFixed(3), '-t', clipDur.toFixed(3), '-i', params.audioPath, '-vn');
    } else if (useOriginalAudio && params.videoPath) {
      oggArgs.push('-ss', startTime.toFixed(3), '-t', clipDur.toFixed(3), '-i', params.videoPath, '-vn');
    }

    oggArgs.push('-c:a', 'libopus', '-b:a', '64k', oggPath);
    await execFileAsync(ffmpeg, oggArgs);
    finalOggPath = oggPath;
  }

  return {
    id,
    name: baseName,
    createdAt: Date.now(),
    duration: clipDur,
    stickerPath: fs.existsSync(stickerPath) ? stickerPath : undefined,
    mp4Path: fs.existsSync(mp4Path) ? mp4Path : undefined,
    oggPath: finalOggPath && fs.existsSync(finalOggPath) ? finalOggPath : undefined,
    sourceVideoPath: params.videoPath,
    sourceAudioPath: params.audioPath,
    startTime,
    audioStartTime: params.audioStartTime,
    muteOriginal: params.muteOriginal,
    category: params.category || 'saved'
  };
}

export async function parseZipStickers(zipPath: string): Promise<ZipPairItem[]> {
  const zip = new AdmZip(zipPath);
  const extractDir = path.join(getWorkDir(), `zip_${Date.now()}`);
  zip.extractAllTo(extractDir, true);

  const stickerFiles = new Map<string, string>();
  const audioFiles = new Map<string, string>();

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else {
        const rel = path.relative(extractDir, full).replace(/\\/g, '/').toLowerCase();
        const base = path.basename(entry.name, path.extname(entry.name));
        const ext = path.extname(entry.name).toLowerCase();

        if (rel.includes('stickers/') || ['.webp', '.mp4', '.webm', '.gif', '.mov'].includes(ext)) {
          if (rel.includes('audio/')) continue;
          if (!stickerFiles.has(base)) {
            stickerFiles.set(base, full);
          }
        } else if (rel.includes('audio/') || ['.ogg', '.mp3', '.wav', '.m4a', '.opus'].includes(ext)) {
          if (!audioFiles.has(base)) {
            audioFiles.set(base, full);
          }
        }
      }
    }
  }

  walk(extractDir);

  const keys = Array.from(stickerFiles.keys()).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );

  const items: ZipPairItem[] = [];
  for (const key of keys) {
    const sPath = stickerFiles.get(key)!;
    const aPath = audioFiles.get(key);
    let sDur = 5;
    let aDur = 0;
    try {
      const si = await probeMedia(sPath);
      sDur = si.duration;
    } catch { /* default 5 */ }
    if (aPath) {
      try {
        const ai = await probeMedia(aPath);
        aDur = ai.duration;
      } catch { /* default 0 */ }
    }
    items.push({
      id: `zip_${key}_${Math.random().toString(36).slice(2, 6)}`,
      name: key,
      stickerPath: sPath,
      audioPath: aPath,
      selected: false,
      stickerDuration: sDur,
      audioDuration: aDur
    });
  }

  return items;
}

export async function saveExistingStickerPair(
  stickerPath: string,
  audioPath?: string,
  name?: string
): Promise<SavedItem> {
  const savedDir = getSavedDir();
  const id = `item_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const itemDir = path.join(savedDir, id);
  fs.mkdirSync(itemDir, { recursive: true });

  const baseName = (name || path.basename(stickerPath, path.extname(stickerPath))).replace(/[<>:"/\\|?*]/g, '_');
  const sExt = path.extname(stickerPath).toLowerCase();
  let finalStickerPath: string | undefined;
  let finalMp4Path: string | undefined;
  let finalOggPath: string | undefined;

  if (sExt === '.webp' || sExt === '.gif') {
    finalStickerPath = path.join(itemDir, `${baseName}${sExt}`);
    fs.copyFileSync(stickerPath, finalStickerPath);
  } else if (sExt === '.mp4' || sExt === '.webm' || sExt === '.mov') {
    finalMp4Path = path.join(itemDir, `${baseName}.mp4`);
    if (sExt === '.mp4') {
      fs.copyFileSync(stickerPath, finalMp4Path);
    } else {
      await execFileAsync(getFfmpegPath(), [
        '-y', '-i', stickerPath, '-vf', 'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2',
        '-c:v', 'libx264', '-preset', 'ultrafast', finalMp4Path
      ]);
    }
  }

  if (audioPath && fs.existsSync(audioPath)) {
    const aExt = path.extname(audioPath).toLowerCase();
    finalOggPath = path.join(itemDir, `${baseName}.ogg`);
    if (aExt === '.ogg') {
      fs.copyFileSync(audioPath, finalOggPath);
    } else {
      await execFileAsync(getFfmpegPath(), ['-y', '-i', audioPath, '-c:a', 'libopus', '-b:a', '64k', finalOggPath]);
    }
  }

  let duration = 5;
  try {
    const info = await probeMedia(stickerPath);
    duration = info.duration;
  } catch { /* ignore */ }

  return {
    id,
    name: baseName,
    createdAt: Date.now(),
    duration,
    stickerPath: finalStickerPath,
    mp4Path: finalMp4Path,
    oggPath: finalOggPath,
    sourceVideoPath: stickerPath,
    sourceAudioPath: audioPath
  };
}
