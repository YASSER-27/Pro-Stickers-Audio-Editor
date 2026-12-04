interface MediaInfo {
  path: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  ext: string;
}

interface CropPixels {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface ExportClipParams {
  videoPath?: string;
  audioPath?: string;
  startTime: number;
  duration: number;
  audioStartTime: number;
  audioDuration: number;
  muteOriginal: boolean;
  crop?: CropPixels | null;
  quality: '360p' | '480p';
  name?: string;
  category?: 'saved' | 'generated';
}

interface SavedItem {
  id: string;
  name: string;
  createdAt: number;
  duration: number;
  stickerPath?: string;
  mp4Path?: string;
  oggPath?: string;
  sourceVideoPath?: string;
  sourceAudioPath?: string;
  startTime?: number;
  audioStartTime?: number;
  muteOriginal?: boolean;
  category?: 'saved' | 'generated';
}

interface ZipPairItem {
  id: string;
  name: string;
  stickerPath: string;
  audioPath?: string;
  selected: boolean;
  stickerDuration: number;
  audioDuration: number;
}

interface StickApi {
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

const api = (window as unknown as { stickApi: StickApi }).stickApi;

const SVG_COPY = '<svg viewBox="0 0 24 24"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';
const SVG_EDIT = '<svg viewBox="0 0 24 24"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const SVG_TRASH = '<svg viewBox="0 0 24 24"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
const SVG_PLAY = '<svg viewBox="0 0 24 24"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
const SVG_PAUSE = '<svg viewBox="0 0 24 24"><rect x="6" y="4" width="4" height="16"/><rect x="14" y="4" width="4" height="16"/></svg>';
const SVG_WEBP = '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="M21 15l-5-5L5 21"/></svg>';
const SVG_OGG = '<svg viewBox="0 0 24 24"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const SVG_MP4 = '<svg viewBox="0 0 24 24"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 9l5 3-5 3V9z"/></svg>';

const webpCache = new Map<string, string>();
const probeCache = new Map<string, MediaInfo>();
const thumbsCache = new Map<string, string[]>();
const waveformCache = new Map<string, number[]>();
let currentLoadToken = 0;

const state = {
  videoPath: '' as string,
  originalVideoPath: '' as string,
  videoInfo: null as MediaInfo | null,
  audioPath: '' as string,
  audioInfo: null as MediaInfo | null,
  maxClipDuration: 5 as 5 | 10,
  videoStart: 0,
  videoEnd: 5,
  audioStart: 0,
  audioEnd: 5,
  muteOriginal: false,
  quality: '480p' as '360p' | '480p',
  cropEnabled: false,
  splitEnabled: false,
  cropRect: { x: 0, y: 0, size: 180 },
  isPlaying: false,
  audioClipboard: null as { path: string; start: number; end: number; info: MediaInfo | null } | null,
  downloadedItems: [] as ZipPairItem[],
  importedItems: [] as ZipPairItem[],
  zipItems: [] as ZipPairItem[],
  downloadingCount: 0,
  activeZipId: '' as string,
  rightTab: 'saved' as 'saved' | 'generated',
  playingSavedId: '' as string,
  savedItems: [] as SavedItem[]
};

const el = {
  btnImportVideo: document.getElementById('btnImportVideo') as HTMLButtonElement,
  inputLink: document.getElementById('inputLink') as HTMLInputElement,
  btnCheckLink: document.getElementById('btnCheckLink') as HTMLButtonElement,
  btnLoadLink: document.getElementById('btnLoadLink') as HTMLButtonElement,
  linkPreviewBar: document.getElementById('linkPreviewBar') as HTMLDivElement,
  linkPreviewThumb: document.getElementById('linkPreviewThumb') as HTMLImageElement,
  linkPreviewTitle: document.getElementById('linkPreviewTitle') as HTMLDivElement,
  linkPreviewMeta: document.getElementById('linkPreviewMeta') as HTMLDivElement,
  btnConfirmDownload: document.getElementById('btnConfirmDownload') as HTMLButtonElement,
  btnClosePreview: document.getElementById('btnClosePreview') as HTMLButtonElement,
  btnAddSticker: document.getElementById('btnAddSticker') as HTMLButtonElement,
  btnImportZip: document.getElementById('btnImportZip') as HTMLButtonElement,
  btnAddSound: document.getElementById('btnAddSound') as HTMLButtonElement,
  btnUpdate: document.getElementById('btnUpdate') as HTMLButtonElement,
  btnWhatsapp: document.getElementById('btnWhatsapp') as HTMLButtonElement,
  btnGithub: document.getElementById('btnGithub') as HTMLButtonElement,
  statusText: document.getElementById('statusText') as HTMLDivElement,
  progressBar: document.getElementById('progressBar') as HTMLDivElement,

  zipCount: document.getElementById('zipCount') as HTMLSpanElement,
  downloadsCount: document.getElementById('downloadsCount') as HTMLSpanElement,
  importedCount: document.getElementById('importedCount') as HTMLSpanElement,
  zipFolderCount: document.getElementById('zipFolderCount') as HTMLSpanElement,
  downloadsGrid: document.getElementById('downloadsGrid') as HTMLDivElement,
  importedGrid: document.getElementById('importedGrid') as HTMLDivElement,
  zipList: document.getElementById('zipList') as HTMLDivElement,
  btnZipAll: document.getElementById('btnZipAll') as HTMLButtonElement,
  btnZipNone: document.getElementById('btnZipNone') as HTMLButtonElement,
  btnZipSaveSel: document.getElementById('btnZipSaveSel') as HTMLButtonElement,

  stageContainer: document.getElementById('stageContainer') as HTMLDivElement,
  previewVideo: document.getElementById('previewVideo') as HTMLVideoElement,
  previewImage: document.getElementById('previewImage') as HTMLImageElement,
  previewAudio: document.getElementById('previewAudio') as HTMLAudioElement,
  cropBox: document.getElementById('cropBox') as HTMLDivElement,
  cropResize: document.getElementById('cropResize') as HTMLDivElement,
  splitPreviewWrap: document.getElementById('splitPreviewWrap') as HTMLDivElement,
  splitCanvas: document.getElementById('splitCanvas') as HTMLCanvasElement,

  btnPlayPause: document.getElementById('btnPlayPause') as HTMLButtonElement,
  timeDisplay: document.getElementById('timeDisplay') as HTMLSpanElement,
  btnDur5: document.getElementById('btnDur5') as HTMLButtonElement,
  btnDur10: document.getElementById('btnDur10') as HTMLButtonElement,
  btnCropToggle: document.getElementById('btnCropToggle') as HTMLButtonElement,
  btnSplitToggle: document.getElementById('btnSplitToggle') as HTMLButtonElement,
  btnOrigAudio: document.getElementById('btnOrigAudio') as HTMLButtonElement,
  btnQual360: document.getElementById('btnQual360') as HTMLButtonElement,
  btnQual480: document.getElementById('btnQual480') as HTMLButtonElement,

  videoTimeline: document.getElementById('videoTimeline') as HTMLDivElement,
  thumbStrip: document.getElementById('thumbStrip') as HTMLDivElement,
  videoRange: document.getElementById('videoRange') as HTMLDivElement,
  videoHandleL: document.getElementById('videoHandleL') as HTMLDivElement,
  videoHandleR: document.getElementById('videoHandleR') as HTMLDivElement,
  videoPlayhead: document.getElementById('videoPlayhead') as HTMLDivElement,
  videoRangeLabel: document.getElementById('videoRangeLabel') as HTMLSpanElement,

  audioNameLabel: document.getElementById('audioNameLabel') as HTMLSpanElement,
  audioRangeLabel: document.getElementById('audioRangeLabel') as HTMLSpanElement,
  audioTimeline: document.getElementById('audioTimeline') as HTMLDivElement,
  audioWaveform: document.getElementById('audioWaveform') as HTMLDivElement,
  audioRange: document.getElementById('audioRange') as HTMLDivElement,
  audioHandleL: document.getElementById('audioHandleL') as HTMLDivElement,
  audioHandleR: document.getElementById('audioHandleR') as HTMLDivElement,
  btnAudioCut: document.getElementById('btnAudioCut') as HTMLButtonElement,
  btnAudioCopy: document.getElementById('btnAudioCopy') as HTMLButtonElement,
  btnAudioPaste: document.getElementById('btnAudioPaste') as HTMLButtonElement,
  btnAudioClear: document.getElementById('btnAudioClear') as HTMLButtonElement,

  genMaxLabel: document.getElementById('genMaxLabel') as HTMLSpanElement,
  inputGenCount: document.getElementById('inputGenCount') as HTMLInputElement,
  btnGenerate: document.getElementById('btnGenerate') as HTMLButtonElement,
  btnSaveClip: document.getElementById('btnSaveClip') as HTMLButtonElement,
  btnExportMp4: document.getElementById('btnExportMp4') as HTMLButtonElement,

  savedCount: document.getElementById('savedCount') as HTMLSpanElement,
  genCount: document.getElementById('genCount') as HTMLSpanElement,
  tabSaved: document.getElementById('tabSaved') as HTMLButtonElement,
  tabGenerated: document.getElementById('tabGenerated') as HTMLButtonElement,
  rightPanel: document.getElementById('rightPanel') as HTMLElement,
  rightResizer: document.getElementById('rightResizer') as HTMLDivElement,
  savedList: document.getElementById('savedList') as HTMLDivElement
};

function setStatus(msg: string) {
  el.statusText.textContent = msg;
}

function setProgress(mode: number | 'indeterminate') {
  if (mode === 'indeterminate') {
    el.progressBar.classList.add('indeterminate');
    el.progressBar.style.width = '35%';
  } else {
    el.progressBar.classList.remove('indeterminate');
    el.progressBar.style.width = `${Math.max(0, Math.min(100, mode))}%`;
  }
}

async function getCachedProbe(filePath: string): Promise<MediaInfo> {
  const cached = probeCache.get(filePath);
  if (cached) return cached;
  const info = await api.probeMedia(filePath);
  probeCache.set(filePath, info);
  return info;
}

async function decodeAnimatedWebpToMp4(filePath: string): Promise<string> {
  if (!filePath.toLowerCase().endsWith('.webp')) return filePath;
  const cached = webpCache.get(filePath);
  if (cached) return cached;
  const ImgDec = (window as unknown as { ImageDecoder?: new (init: { data: BufferSource; type: string }) => {
    tracks: { ready: Promise<void>; selectedTrack?: { frameCount: number } };
    decode: (opts: { frameIndex: number }) => Promise<{ image: VideoFrame & { duration?: number } }>;
    close: () => void;
  } }).ImageDecoder;
  if (!ImgDec) return filePath;

  try {
    const bytes = await api.readFileBytes(filePath);
    const decoder = new ImgDec({ data: new Uint8Array(bytes), type: 'image/webp' });
    await decoder.tracks.ready;
    const count = decoder.tracks.selectedTrack?.frameCount || 1;
    if (count <= 1) {
      decoder.close();
      return filePath;
    }

    const frames: Uint8Array[] = [];
    let totalUs = 0;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');

    for (let i = 0; i < count; i++) {
      const res = await decoder.decode({ frameIndex: i });
      const vf = res.image;
      if (i === 0) {
        canvas.width = vf.displayWidth || 512;
        canvas.height = vf.displayHeight || 512;
      }
      totalUs += vf.duration || 40000;
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      ctx?.drawImage(vf, 0, 0);
      vf.close();

      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
      if (blob) {
        frames.push(new Uint8Array(await blob.arrayBuffer()));
      }
    }
    decoder.close();

    if (frames.length === 0) return filePath;
    const avgSec = (totalUs / 1_000_000) / frames.length;
    const fps = Math.max(1, Math.min(30, Math.round(1 / Math.max(0.02, avgSec))));
    const mp4 = await api.framesToTempMp4(frames, fps);
    webpCache.set(filePath, mp4);
    return mp4;
  } catch {
    return filePath;
  }
}

function toFileUrl(p: string): string {
  return `file:///${p.replace(/\\/g, '/')}`;
}

function isImageExt(ext: string): boolean {
  return ['.webp', '.gif', '.png', '.jpg', '.jpeg'].includes(ext.toLowerCase());
}

function getActiveMediaElement(): HTMLElement {
  if (el.previewVideo.classList.contains('visible')) return el.previewVideo;
  return el.previewImage;
}

function updateGenMax() {
  const dur = state.videoInfo ? state.videoInfo.duration : 0;
  const maxClips = dur > 0 ? Math.max(1, Math.floor(dur / state.maxClipDuration)) : 0;
  const capped = Math.min(100, maxClips);
  el.genMaxLabel.textContent = `Max: ${capped} (${state.maxClipDuration}s)`;
  const cur = Number(el.inputGenCount.value) || 2;
  if (capped >= 2) {
    el.inputGenCount.min = '2';
    el.inputGenCount.max = String(capped);
    if (cur > capped) el.inputGenCount.value = String(capped);
    if (cur < 2) el.inputGenCount.value = '2';
  } else if (capped === 1) {
    el.inputGenCount.min = '1';
    el.inputGenCount.max = '1';
    el.inputGenCount.value = '1';
  }
}

function renderVideoRangeUI() {
  const dur = state.videoInfo ? state.videoInfo.duration : 10;
  const leftPct = (state.videoStart / dur) * 100;
  const widthPct = ((state.videoEnd - state.videoStart) / dur) * 100;
  el.videoRange.style.left = `${Math.max(0, leftPct)}%`;
  el.videoRange.style.width = `${Math.max(2, Math.min(100 - leftPct, widthPct))}%`;
  el.videoRangeLabel.textContent = `${state.videoStart.toFixed(1)}s - ${state.videoEnd.toFixed(1)}s`;
}

function renderAudioRangeUI() {
  const dur = state.audioInfo ? state.audioInfo.duration : (state.videoInfo ? state.videoInfo.duration : 10);
  const leftPct = (state.audioStart / dur) * 100;
  const widthPct = ((state.audioEnd - state.audioStart) / dur) * 100;
  el.audioRange.style.left = `${Math.max(0, leftPct)}%`;
  el.audioRange.style.width = `${Math.max(2, Math.min(100 - leftPct, widthPct))}%`;
  el.audioRangeLabel.textContent = `${state.audioStart.toFixed(1)}s - ${state.audioEnd.toFixed(1)}s`;
}

function clampVideoWindow(keepLength = false) {
  const total = state.videoInfo ? state.videoInfo.duration : 10;
  const maxWin = Math.min(state.maxClipDuration, total);
  state.videoStart = Math.max(0, Math.min(state.videoStart, total - 0.3));
  if (keepLength) {
    const len = Math.min(maxWin, Math.max(0.3, state.videoEnd - state.videoStart));
    if (state.videoStart + len > total) {
      state.videoStart = Math.max(0, total - len);
    }
    state.videoEnd = state.videoStart + len;
  } else {
    state.videoEnd = Math.min(total, Math.max(state.videoStart + 0.3, state.videoEnd));
    if (state.videoEnd - state.videoStart > maxWin) {
      state.videoEnd = state.videoStart + maxWin;
    }
  }
  renderVideoRangeUI();
}

function clampAudioWindow() {
  const total = state.audioInfo ? state.audioInfo.duration : (state.videoInfo ? state.videoInfo.duration : 10);
  const maxWin = Math.min(state.maxClipDuration, total);
  state.audioStart = Math.max(0, Math.min(state.audioStart, total - 0.3));
  state.audioEnd = Math.min(total, Math.max(state.audioStart + 0.3, state.audioEnd));
  if (state.audioEnd - state.audioStart > maxWin) {
    state.audioEnd = state.audioStart + maxWin;
  }
  renderAudioRangeUI();
}

async function loadVideoSource(filePath: string, preserveAudio = true) {
  const token = ++currentLoadToken;
  state.originalVideoPath = filePath;
  const cachedMp4 = webpCache.get(filePath);
  const immediatePath = cachedMp4 || filePath;
  const isWebpUncached = filePath.toLowerCase().endsWith('.webp') && !cachedMp4;

  // Instant preview display (0ms)
  el.previewVideo.pause();
  el.previewVideo.classList.remove('visible');
  el.previewImage.classList.remove('visible');
  state.isPlaying = false;
  el.btnPlayPause.textContent = 'Play';

  if (isImageExt(immediatePath.slice(immediatePath.lastIndexOf('.')))) {
    el.previewImage.src = toFileUrl(immediatePath);
    el.previewImage.classList.add('visible');
  } else {
    el.previewVideo.src = toFileUrl(immediatePath);
    el.previewVideo.load();
    el.previewVideo.muted = state.muteOriginal;
    el.previewVideo.classList.add('visible');
  }

  state.videoPath = immediatePath;
  const info = await getCachedProbe(immediatePath);
  if (token !== currentLoadToken) return;

  state.videoInfo = info;
  state.videoStart = 0;
  state.videoEnd = Math.min(info.duration, state.maxClipDuration);
  renderVideoRangeUI();
  updateGenMax();
  resetCropBox();
  el.timeDisplay.textContent = `0.0s / ${info.duration.toFixed(1)}s`;

  // Background decode + thumbnails without blocking UI
  void (async () => {
    let targetForThumbs = immediatePath;
    let targetInfo = info;
    if (isWebpUncached) {
      const mp4 = await decodeAnimatedWebpToMp4(filePath);
      if (token !== currentLoadToken) return;
      if (mp4 !== filePath) {
        state.videoPath = mp4;
        targetForThumbs = mp4;
        targetInfo = await getCachedProbe(mp4);
        if (token !== currentLoadToken) return;
        state.videoInfo = targetInfo;
        state.videoEnd = Math.min(targetInfo.duration, state.maxClipDuration);
        renderVideoRangeUI();
        updateGenMax();
      }
    }

    el.thumbStrip.innerHTML = '';
    let thumbs = thumbsCache.get(targetForThumbs);
    if (!thumbs) {
      thumbs = await api.extractThumbnails(targetForThumbs, targetInfo.duration, 10);
      thumbsCache.set(targetForThumbs, thumbs);
    }
    if (token !== currentLoadToken) return;
    for (const src of thumbs) {
      const img = document.createElement('img');
      img.src = src;
      el.thumbStrip.appendChild(img);
    }

    if (!preserveAudio && !state.audioPath && targetInfo.hasAudio) {
      await loadWaveformIntoTrack(targetForThumbs, targetInfo.duration, 'Original Audio');
    } else if (!preserveAudio && !state.audioPath) {
      el.audioWaveform.innerHTML = '';
      el.audioNameLabel.textContent = 'Audio Range';
    }
  })();

  setProgress(0);
  setStatus('Ready');
}

async function loadAudioSource(filePath: string) {
  const info = await getCachedProbe(filePath);
  state.audioPath = filePath;
  state.audioInfo = info;
  el.previewAudio.pause();
  el.previewAudio.src = toFileUrl(filePath);
  el.previewAudio.muted = false;
  el.previewAudio.volume = 1;
  el.previewAudio.load();

  state.audioStart = state.videoStart;
  if (state.audioStart >= info.duration - 0.3) state.audioStart = 0;
  state.audioEnd = Math.min(info.duration, state.audioStart + Math.min(state.maxClipDuration, state.videoEnd - state.videoStart || state.maxClipDuration));
  renderAudioRangeUI();

  const name = filePath.split(/[/\\]/).pop() || 'Audio';
  void loadWaveformIntoTrack(filePath, info.duration, name);
}

async function loadWaveformIntoTrack(filePath: string, duration: number, label: string) {
  el.audioNameLabel.textContent = label;
  let peaks = waveformCache.get(filePath);
  if (!peaks) {
    peaks = await api.extractWaveform(filePath, 100);
    waveformCache.set(filePath, peaks);
  }
  el.audioWaveform.innerHTML = '';
  for (const p of peaks) {
    const bar = document.createElement('div');
    bar.className = 'wave-bar';
    bar.style.height = `${Math.round(p * 100)}%`;
    el.audioWaveform.appendChild(bar);
  }
  if (!state.audioPath) {
    state.audioStart = 0;
    state.audioEnd = Math.min(duration, state.maxClipDuration);
    renderAudioRangeUI();
  }
}

function resetCropBox() {
  const mediaEl = getActiveMediaElement();
  const rect = mediaEl.getBoundingClientRect();
  const size = Math.max(40, Math.min(rect.width || 180, rect.height || 180, 180));
  const left = Math.max(0, ((rect.width || 240) - size) / 2);
  const top = Math.max(0, ((rect.height || 240) - size) / 2);
  state.cropRect = { x: left, y: top, size };
  applyCropBoxStyle();
}

function applyCropBoxStyle() {
  el.cropBox.style.left = `${state.cropRect.x}px`;
  el.cropBox.style.top = `${state.cropRect.y}px`;
  el.cropBox.style.width = `${state.cropRect.size}px`;
  el.cropBox.style.height = `${state.cropRect.size}px`;
  renderSplit512Frame();
}

function renderSplit512Frame() {
  if (!state.splitEnabled) return;
  const ctx = el.splitCanvas.getContext('2d');
  if (!ctx) return;
  const mediaEl = getActiveMediaElement();
  const isVid = mediaEl === el.previewVideo;
  const srcW = isVid ? el.previewVideo.videoWidth : el.previewImage.naturalWidth;
  const srcH = isVid ? el.previewVideo.videoHeight : el.previewImage.naturalHeight;
  if (!srcW || !srcH) return;

  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, 512, 512);

  if (state.cropEnabled) {
    const rect = mediaEl.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      const sx = Math.max(0, (state.cropRect.x / rect.width) * srcW);
      const sy = Math.max(0, (state.cropRect.y / rect.height) * srcH);
      const sw = Math.max(1, (state.cropRect.size / rect.width) * srcW);
      const sh = Math.max(1, (state.cropRect.size / rect.height) * srcH);
      ctx.drawImage(mediaEl as CanvasImageSource, sx, sy, sw, sh, 0, 0, 512, 512);
      return;
    }
  }

  const scale = Math.min(512 / srcW, 512 / srcH);
  const dw = srcW * scale;
  const dh = srcH * scale;
  ctx.drawImage(mediaEl as CanvasImageSource, (512 - dw) / 2, (512 - dh) / 2, dw, dh);
}

function startSplitLoop() {
  if (!state.splitEnabled || !state.isPlaying) return;
  renderSplit512Frame();
  requestAnimationFrame(startSplitLoop);
}

function getCropInSourcePixels(): CropPixels | null {
  if (!state.cropEnabled || !state.videoInfo) return null;
  const mediaEl = getActiveMediaElement();
  const rect = mediaEl.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return null;
  const scaleX = state.videoInfo.width / rect.width;
  const scaleY = state.videoInfo.height / rect.height;
  return {
    x: Math.round(state.cropRect.x * scaleX),
    y: Math.round(state.cropRect.y * scaleY),
    w: Math.round(state.cropRect.size * scaleX),
    h: Math.round(state.cropRect.size * scaleY)
  };
}

function setupCropInteraction() {
  let mode: 'none' | 'move' | 'resize' = 'none';
  let startX = 0;
  let startY = 0;
  let orig = { x: 0, y: 0, size: 120 };

  el.cropBox.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    mode = e.target === el.cropResize ? 'resize' : 'move';
    startX = e.clientX;
    startY = e.clientY;
    orig = { ...state.cropRect };
  });

  window.addEventListener('mousemove', (e) => {
    if (mode === 'none') return;
    const mediaEl = getActiveMediaElement();
    const bounds = mediaEl.getBoundingClientRect();
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;

    if (mode === 'move') {
      state.cropRect.x = Math.max(0, Math.min(bounds.width - orig.size, orig.x + dx));
      state.cropRect.y = Math.max(0, Math.min(bounds.height - orig.size, orig.y + dy));
    } else if (mode === 'resize') {
      const delta = Math.max(dx, dy);
      const maxS = Math.min(bounds.width - orig.x, bounds.height - orig.y);
      state.cropRect.size = Math.max(36, Math.min(maxS, orig.size + delta));
    }
    applyCropBoxStyle();
  });

  window.addEventListener('mouseup', () => {
    mode = 'none';
  });
}

function setupRangeDrag(
  trackEl: HTMLDivElement,
  windowEl: HTMLDivElement,
  handleL: HTMLDivElement,
  handleR: HTMLDivElement,
  isVideo: boolean
) {
  let dragType: 'none' | 'move' | 'left' | 'right' = 'none';
  let startClientX = 0;
  let initStart = 0;
  let initEnd = 0;

  windowEl.addEventListener('mousedown', (e) => {
    e.stopPropagation();
    startClientX = e.clientX;
    if (e.target === handleL) dragType = 'left';
    else if (e.target === handleR) dragType = 'right';
    else dragType = 'move';
    initStart = isVideo ? state.videoStart : state.audioStart;
    initEnd = isVideo ? state.videoEnd : state.audioEnd;
  });

  trackEl.addEventListener('mousedown', (e) => {
    if (e.target !== trackEl) return;
    const rect = trackEl.getBoundingClientRect();
    const total = isVideo
      ? (state.videoInfo ? state.videoInfo.duration : 10)
      : (state.audioInfo ? state.audioInfo.duration : (state.videoInfo ? state.videoInfo.duration : 10));
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const t = ratio * total;
    if (isVideo) {
      const len = state.videoEnd - state.videoStart;
      state.videoStart = Math.max(0, Math.min(total - len, t));
      state.videoEnd = state.videoStart + len;
      clampVideoWindow(true);
      if (el.previewVideo.classList.contains('visible')) {
        el.previewVideo.currentTime = state.videoStart;
      }
      // Sync audio range click
      const aTotal = state.audioInfo ? state.audioInfo.duration : total;
      const aLen = state.audioEnd - state.audioStart;
      state.audioStart = Math.max(0, Math.min(aTotal - aLen, state.videoStart));
      state.audioEnd = Math.min(aTotal, state.audioStart + aLen);
      renderAudioRangeUI();
    } else {
      const len = state.audioEnd - state.audioStart;
      state.audioStart = Math.max(0, Math.min(total - len, t));
      state.audioEnd = state.audioStart + len;
      clampAudioWindow();
      // Sync video range click
      const vTotal = state.videoInfo ? state.videoInfo.duration : total;
      const vLen = state.videoEnd - state.videoStart;
      state.videoStart = Math.max(0, Math.min(vTotal - vLen, state.audioStart));
      state.videoEnd = Math.min(vTotal, state.videoStart + vLen);
      renderVideoRangeUI();
      if (el.previewVideo.classList.contains('visible')) {
        el.previewVideo.currentTime = state.videoStart;
      }
    }
  });

  window.addEventListener('mousemove', (e) => {
    if (dragType === 'none') return;
    const rect = trackEl.getBoundingClientRect();
    const total = isVideo
      ? (state.videoInfo ? state.videoInfo.duration : 10)
      : (state.audioInfo ? state.audioInfo.duration : (state.videoInfo ? state.videoInfo.duration : 10));
    const dt = ((e.clientX - startClientX) / rect.width) * total;
    const maxWin = Math.min(state.maxClipDuration, total);

    if (dragType === 'move') {
      const len = initEnd - initStart;
      const nextStart = Math.max(0, Math.min(total - len, initStart + dt));
      if (isVideo) {
        state.videoStart = nextStart;
        state.videoEnd = nextStart + len;
        renderVideoRangeUI();
        if (el.previewVideo.classList.contains('visible')) {
          el.previewVideo.currentTime = state.videoStart;
        }
        // Sync audio range movement
        const aTotal = state.audioInfo ? state.audioInfo.duration : total;
        const aLen = state.audioEnd - state.audioStart;
        state.audioStart = Math.max(0, Math.min(aTotal - aLen, nextStart));
        state.audioEnd = Math.min(aTotal, state.audioStart + aLen);
        renderAudioRangeUI();
      } else {
        state.audioStart = nextStart;
        state.audioEnd = nextStart + len;
        renderAudioRangeUI();
        // Sync video range movement
        const vTotal = state.videoInfo ? state.videoInfo.duration : total;
        const vLen = state.videoEnd - state.videoStart;
        state.videoStart = Math.max(0, Math.min(vTotal - vLen, nextStart));
        state.videoEnd = Math.min(vTotal, state.videoStart + vLen);
        renderVideoRangeUI();
      }
    } else if (dragType === 'left') {
      const nextStart = Math.max(0, Math.min(initEnd - 0.3, initStart + dt));
      const constrainedStart = Math.max(nextStart, initEnd - maxWin);
      if (isVideo) {
        state.videoStart = constrainedStart;
        renderVideoRangeUI();
        if (el.previewVideo.classList.contains('visible')) {
          el.previewVideo.currentTime = state.videoStart;
        }
        const aTotal = state.audioInfo ? state.audioInfo.duration : total;
        state.audioStart = Math.max(0, Math.min(aTotal - 0.3, constrainedStart));
        state.audioEnd = Math.min(aTotal, state.audioStart + (state.videoEnd - state.videoStart));
        renderAudioRangeUI();
      } else {
        state.audioStart = constrainedStart;
        renderAudioRangeUI();
        const vTotal = state.videoInfo ? state.videoInfo.duration : total;
        state.videoStart = Math.max(0, Math.min(vTotal - 0.3, constrainedStart));
        state.videoEnd = Math.min(vTotal, state.videoStart + (state.audioEnd - state.audioStart));
        renderVideoRangeUI();
      }
    } else if (dragType === 'right') {
      const nextEnd = Math.min(total, Math.max(initStart + 0.3, initEnd + dt));
      const constrainedEnd = Math.min(nextEnd, initStart + maxWin);
      if (isVideo) {
        state.videoEnd = constrainedEnd;
        renderVideoRangeUI();
        const aTotal = state.audioInfo ? state.audioInfo.duration : total;
        state.audioEnd = Math.min(aTotal, state.audioStart + (state.videoEnd - state.videoStart));
        renderAudioRangeUI();
      } else {
        state.audioEnd = constrainedEnd;
        renderAudioRangeUI();
        const vTotal = state.videoInfo ? state.videoInfo.duration : total;
        state.videoEnd = Math.min(vTotal, state.videoStart + (state.audioEnd - state.audioStart));
        renderVideoRangeUI();
      }
    }
  });

  window.addEventListener('mouseup', () => {
    dragType = 'none';
  });
}

function togglePlayback() {
  if (!state.videoPath && !state.audioPath) return;
  if (state.isPlaying) {
    el.previewVideo.pause();
    el.previewAudio.pause();
    state.isPlaying = false;
    el.btnPlayPause.textContent = 'Play';
  } else {
    if (el.previewVideo.classList.contains('visible')) {
      el.previewVideo.currentTime = state.videoStart;
      el.previewVideo.muted = state.muteOriginal;
      void el.previewVideo.play();
    }
    if (state.audioPath) {
      el.previewAudio.currentTime = state.audioStart;
      el.previewAudio.muted = false;
      el.previewAudio.volume = 1;
      void el.previewAudio.play();
    }
    state.isPlaying = true;
    el.btnPlayPause.textContent = 'Pause';
    startSplitLoop();
  }
}

el.previewVideo.addEventListener('seeked', () => renderSplit512Frame());
el.previewVideo.addEventListener('loadeddata', () => renderSplit512Frame());
el.previewImage.addEventListener('load', () => renderSplit512Frame());

el.previewVideo.addEventListener('timeupdate', () => {
  if (!state.videoInfo) return;
  const cur = el.previewVideo.currentTime;
  const pct = (cur / state.videoInfo.duration) * 100;
  el.videoPlayhead.style.left = `${Math.min(100, Math.max(0, pct))}%`;
  el.timeDisplay.textContent = `${cur.toFixed(1)}s / ${state.videoInfo.duration.toFixed(1)}s`;

  if (state.isPlaying && cur >= state.videoEnd) {
    el.previewVideo.currentTime = state.videoStart;
    if (state.audioPath) {
      el.previewAudio.currentTime = state.audioStart;
    }
  }
});

el.previewAudio.addEventListener('timeupdate', () => {
  if (!state.audioInfo) return;
  const cur = el.previewAudio.currentTime;
  if (!el.previewVideo.classList.contains('visible')) {
    const pct = (cur / state.audioInfo.duration) * 100;
    el.videoPlayhead.style.left = `${Math.min(100, Math.max(0, pct))}%`;
    el.timeDisplay.textContent = `${cur.toFixed(1)}s / ${state.audioInfo.duration.toFixed(1)}s`;
  }
  if (state.isPlaying && cur >= state.audioEnd) {
    el.previewAudio.currentTime = state.audioStart;
  }
});

// Audio Cut / Copy / Paste + Ctrl+C / Ctrl+V / Ctrl+X
function copyAudioRange() {
  const path = state.audioPath || (state.videoInfo?.hasAudio ? state.videoPath : '');
  if (!path) return;
  state.audioClipboard = {
    path,
    start: state.audioStart,
    end: state.audioEnd,
    info: state.audioInfo || state.videoInfo
  };
  setStatus('Audio copied');
}

function cutAudioRange() {
  copyAudioRange();
  clearAudioTrack();
  setStatus('Audio cut');
}

async function pasteAudioRange() {
  if (!state.audioClipboard) return;
  await loadAudioSource(state.audioClipboard.path);
  state.audioStart = state.audioClipboard.start;
  state.audioEnd = state.audioClipboard.end;
  clampAudioWindow();
  setStatus('Audio pasted');
}

function clearAudioTrack() {
  state.audioPath = '';
  state.audioInfo = null;
  el.previewAudio.pause();
  el.previewAudio.removeAttribute('src');
  el.audioWaveform.innerHTML = '';
  el.audioNameLabel.textContent = 'Audio Range';
}

window.addEventListener('keydown', (e) => {
  if (document.activeElement && ['INPUT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;
  if (e.ctrlKey && e.key.toLowerCase() === 'c') {
    e.preventDefault();
    copyAudioRange();
  } else if (e.ctrlKey && e.key.toLowerCase() === 'x') {
    e.preventDefault();
    cutAudioRange();
  } else if (e.ctrlKey && e.key.toLowerCase() === 'v') {
    e.preventDefault();
    void pasteAudioRange();
  } else if (e.code === 'Space') {
    e.preventDefault();
    togglePlayback();
  }
});

// Render Left Panel Folders (Downloads, Imported, ZIP)
function getAllLeftItems(): ZipPairItem[] {
  return [...state.downloadedItems, ...state.importedItems, ...state.zipItems];
}

function renderGridSection(gridEl: HTMLDivElement, items: ZipPairItem[], skeletons = 0) {
  gridEl.innerHTML = '';
  for (let s = 0; s < skeletons; s++) {
    const sk = document.createElement('div');
    sk.className = 'skeleton-card';
    gridEl.appendChild(sk);
  }
  for (const item of items) {
    const row = document.createElement('div');
    row.className = `zip-item${item.selected ? ' selected' : ''}${item.id === state.activeZipId ? ' active' : ''}`;

    const isImg = isImageExt(item.stickerPath.slice(item.stickerPath.lastIndexOf('.')));
    const thumb = document.createElement(isImg ? 'img' : 'video') as HTMLImageElement | HTMLVideoElement;
    thumb.src = toFileUrl(item.stickerPath);
    if (!isImg) {
      (thumb as HTMLVideoElement).muted = true;
    }

    const meta = document.createElement('div');
    meta.className = 'zip-meta';
    const nameEl = document.createElement('div');
    nameEl.className = 'zip-name';
    nameEl.textContent = item.name;
    const subEl = document.createElement('div');
    subEl.className = 'zip-sub';
    subEl.textContent = item.audioPath
      ? `${item.stickerDuration.toFixed(1)}s + OGG`
      : `${item.stickerDuration.toFixed(1)}s`;

    meta.appendChild(nameEl);
    meta.appendChild(subEl);
    row.appendChild(thumb);
    row.appendChild(meta);

    // One click selects/deselects card
    row.addEventListener('click', () => {
      item.selected = !item.selected;
      row.classList.toggle('selected', item.selected);
    });

    // Double click opens in editor
    row.addEventListener('dblclick', async () => {
      state.activeZipId = item.id;
      renderLeftFolders();
      await loadVideoSource(item.stickerPath, false);
      if (item.audioPath) {
        await loadAudioSource(item.audioPath);
      } else {
        clearAudioTrack();
      }
      if (!state.isPlaying) {
        togglePlayback();
      }
    });

    gridEl.appendChild(row);
  }
}

function renderLeftFolders() {
  const all = getAllLeftItems();
  el.zipCount.textContent = String(all.length);
  el.downloadsCount.textContent = String(state.downloadedItems.length);
  el.importedCount.textContent = String(state.importedItems.length);
  el.zipFolderCount.textContent = String(state.zipItems.length);

  renderGridSection(el.downloadsGrid, state.downloadedItems, state.downloadingCount);
  renderGridSection(el.importedGrid, state.importedItems);
  renderGridSection(el.zipList, state.zipItems);
}

// Render Right Panel (Saved & Generated Medium-Icon Grid)
function renderSavedList() {
  const savedOnly = state.savedItems.filter((i) => (i.category || 'saved') === 'saved');
  const genOnly = state.savedItems.filter((i) => i.category === 'generated');
  el.savedCount.textContent = String(savedOnly.length);
  el.genCount.textContent = String(genOnly.length);
  el.tabSaved.classList.toggle('active', state.rightTab === 'saved');
  el.tabGenerated.classList.toggle('active', state.rightTab === 'generated');

  const visible = state.rightTab === 'saved' ? savedOnly : genOnly;
  el.savedList.innerHTML = '';

  for (const item of visible) {
    const isPlayingThis = state.playingSavedId === item.id;
    const card = document.createElement('div');
    card.className = 'saved-card';

    if (isPlayingThis && item.mp4Path) {
      const vid = document.createElement('video');
      vid.className = 'saved-media';
      vid.src = toFileUrl(item.mp4Path);
      vid.autoplay = true;
      vid.loop = true;
      vid.muted = false;
      vid.playsInline = true;
      card.appendChild(vid);
    } else if (item.stickerPath) {
      const img = document.createElement('img');
      img.className = 'saved-media';
      img.src = toFileUrl(item.stickerPath);
      card.appendChild(img);
      if (isPlayingThis && item.oggPath) {
        const audio = document.createElement('audio');
        audio.src = toFileUrl(item.oggPath);
        audio.autoplay = true;
        audio.loop = true;
        card.appendChild(audio);
      }
    } else if (item.mp4Path) {
      const vid = document.createElement('video');
      vid.className = 'saved-media';
      vid.src = toFileUrl(item.mp4Path);
      vid.muted = true;
      vid.loop = true;
      card.appendChild(vid);
    }

    // Top overlay: duration badge + circular Play/Pause button
    const topOverlay = document.createElement('div');
    topOverlay.className = 'saved-overlay-top';

    const badge = document.createElement('span');
    badge.className = 'saved-badge';
    badge.textContent = `${item.duration.toFixed(1)}s`;
    topOverlay.appendChild(badge);

    if (item.mp4Path || item.oggPath) {
      const btnPlayCard = document.createElement('button');
      btnPlayCard.className = `circle-btn${isPlayingThis ? ' active' : ''}`;
      btnPlayCard.title = isPlayingThis ? 'Pause' : 'Play';
      btnPlayCard.innerHTML = isPlayingThis ? SVG_PAUSE : SVG_PLAY;
      btnPlayCard.addEventListener('click', (e) => {
        e.stopPropagation();
        state.playingSavedId = isPlayingThis ? '' : item.id;
        renderSavedList();
      });
      topOverlay.appendChild(btnPlayCard);
    }

    // Bottom overlay: name + circular SVG action buttons
    const bottomOverlay = document.createElement('div');
    bottomOverlay.className = 'saved-overlay-bottom';

    const nameEl = document.createElement('div');
    nameEl.className = 'saved-name';
    nameEl.textContent = item.name;

    const actions = document.createElement('div');
    actions.className = 'saved-actions';

    if (item.stickerPath) {
      const btnCopyStick = document.createElement('button');
      btnCopyStick.className = 'circle-btn';
      btnCopyStick.title = 'Copy WEBP';
      btnCopyStick.innerHTML = SVG_WEBP;
      btnCopyStick.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyFiles([item.stickerPath!]);
        setStatus('Copied WEBP');
      });
      actions.appendChild(btnCopyStick);
    }

    if (item.stickerPath && item.oggPath) {
      const btnCopyBoth = document.createElement('button');
      btnCopyBoth.className = 'circle-btn';
      btnCopyBoth.title = 'Copy WEBP + OGG';
      btnCopyBoth.innerHTML = SVG_COPY;
      btnCopyBoth.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyFiles([item.stickerPath!, item.oggPath!]);
        setStatus('Copied WEBP + OGG');
      });
      actions.appendChild(btnCopyBoth);
    }

    if (item.mp4Path) {
      const btnCopyMp4 = document.createElement('button');
      btnCopyMp4.className = 'circle-btn';
      btnCopyMp4.title = 'Copy MP4';
      btnCopyMp4.innerHTML = SVG_MP4;
      btnCopyMp4.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyFiles([item.mp4Path!]);
        setStatus('Copied MP4');
      });
      actions.appendChild(btnCopyMp4);
    }

    if (item.oggPath) {
      const btnCopyOgg = document.createElement('button');
      btnCopyOgg.className = 'circle-btn';
      btnCopyOgg.title = 'Copy OGG';
      btnCopyOgg.innerHTML = SVG_OGG;
      btnCopyOgg.addEventListener('click', async (e) => {
        e.stopPropagation();
        await api.copyFiles([item.oggPath!]);
        setStatus('Copied OGG');
      });
      actions.appendChild(btnCopyOgg);
    }

    const btnEdit = document.createElement('button');
    btnEdit.className = 'circle-btn';
    btnEdit.title = 'Edit';
    btnEdit.innerHTML = SVG_EDIT;
    btnEdit.addEventListener('click', async (e) => {
      e.stopPropagation();
      // Load ONLY this specific clip (not the full source video)
      const vSrc = item.mp4Path || item.stickerPath || item.sourceVideoPath;
      const aSrc = item.oggPath || item.sourceAudioPath;
      if (vSrc) {
        await loadVideoSource(vSrc, false);
        state.videoStart = 0;
        state.videoEnd = Math.min(state.videoInfo?.duration || state.maxClipDuration, state.maxClipDuration);
        renderVideoRangeUI();
      }
      if (aSrc) {
        await loadAudioSource(aSrc);
        state.audioStart = 0;
        state.audioEnd = Math.min(state.audioInfo?.duration || state.maxClipDuration, state.maxClipDuration);
        renderAudioRangeUI();
      } else {
        clearAudioTrack();
      }
      setStatus(`Editing ${item.name}`);
    });
    actions.appendChild(btnEdit);

    const btnDel = document.createElement('button');
    btnDel.className = 'circle-btn';
    btnDel.title = 'Delete';
    btnDel.innerHTML = SVG_TRASH;
    btnDel.addEventListener('click', async (e) => {
      e.stopPropagation();
      if (state.playingSavedId === item.id) state.playingSavedId = '';
      state.savedItems = await api.deleteSavedItem(item.id);
      renderSavedList();
      setStatus('Deleted');
    });
    actions.appendChild(btnDel);

    bottomOverlay.appendChild(nameEl);
    bottomOverlay.appendChild(actions);

    card.appendChild(topOverlay);
    card.appendChild(bottomOverlay);
    el.savedList.appendChild(card);
  }
}

// Event Listeners
let updatePhase: 'idle' | 'checking' | 'available' | 'downloading' = 'idle';

el.btnUpdate.addEventListener('click', () => {
  if (updatePhase === 'idle') {
    updatePhase = 'checking';
    el.btnUpdate.textContent = 'Checking...';
    el.btnUpdate.disabled = true;
    void api.checkForUpdates();
  } else if (updatePhase === 'available') {
    updatePhase = 'downloading';
    el.btnUpdate.textContent = '0%';
    el.btnUpdate.disabled = true;
    void api.downloadUpdate();
  }
});

api.onUpdaterEvent((ev) => {
  if (ev.state === 'available') {
    updatePhase = 'available';
    el.btnUpdate.disabled = false;
    el.btnUpdate.textContent = `Download ${ev.version || ''}`.trim();
  } else if (ev.state === 'none') {
    updatePhase = 'idle';
    el.btnUpdate.disabled = false;
    el.btnUpdate.textContent = 'Up to date';
    setTimeout(() => {
      if (updatePhase === 'idle') el.btnUpdate.textContent = 'Update';
    }, 2000);
  } else if (ev.state === 'progress') {
    updatePhase = 'downloading';
    el.btnUpdate.disabled = true;
    el.btnUpdate.textContent = `${ev.percent ?? 0}%`;
  } else if (ev.state === 'downloaded') {
    el.btnUpdate.disabled = true;
    el.btnUpdate.textContent = 'Installing...';
  } else if (ev.state === 'error') {
    updatePhase = 'idle';
    el.btnUpdate.disabled = false;
    el.btnUpdate.textContent = 'Update';
    setStatus(`Update error: ${ev.message || 'failed'}`);
  }
});

el.btnWhatsapp.addEventListener('click', () => {
  void api.openExternal('https://whatsapp.com/channel/0029VbEaoepLo4hXrsSOqZ2k');
});

el.btnGithub.addEventListener('click', () => {
  void api.openExternal('https://github.com/YASSER-27');
});

el.tabSaved.addEventListener('click', () => {
  state.rightTab = 'saved';
  renderSavedList();
});

el.tabGenerated.addEventListener('click', () => {
  state.rightTab = 'generated';
  renderSavedList();
});

document.querySelectorAll('.folder-header').forEach((hdr) => {
  hdr.addEventListener('click', () => {
    const grid = hdr.nextElementSibling;
    if (grid) grid.classList.toggle('collapsed');
  });
});

el.btnImportVideo.addEventListener('click', async () => {
  const file = await api.pickVideo();
  if (!file) return;
  const info = await getCachedProbe(file);
  const name = file.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, '') || 'video';
  const item: ZipPairItem = {
    id: `imp_${Date.now()}`,
    name,
    stickerPath: file,
    selected: false,
    stickerDuration: info.duration,
    audioDuration: 0
  };
  state.importedItems.unshift(item);
  state.activeZipId = item.id;
  renderLeftFolders();
  await loadVideoSource(file, false);
});

async function previewLinkUrl() {
  const url = el.inputLink.value.trim();
  if (!url) return;
  el.btnCheckLink.disabled = true;
  setStatus('Checking link...');
  setProgress('indeterminate');
  try {
    const info = await api.probeLink(url);
    el.linkPreviewThumb.src = info.thumbnail || '';
    el.linkPreviewTitle.textContent = info.title;
    el.linkPreviewMeta.textContent = `${info.duration > 0 ? info.duration.toFixed(0) + 's | ' : ''}480p`;
    el.linkPreviewBar.classList.remove('hidden');
    setStatus('Ready');
  } catch (err) {
    setStatus(`Link Error: ${(err as Error).message}`);
  } finally {
    setProgress(0);
    el.btnCheckLink.disabled = false;
  }
}

async function downloadLinkUrl() {
  const url = el.inputLink.value.trim();
  if (!url) return;
  el.btnLoadLink.disabled = true;
  el.btnConfirmDownload.disabled = true;
  el.linkPreviewBar.classList.add('hidden');
  state.downloadingCount++;
  renderLeftFolders();
  setStatus('Downloading 480p...');
  setProgress('indeterminate');
  try {
    const file = await api.downloadLink(url);
    const info = await getCachedProbe(file);
    const name = file.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, '') || 'download';
    const item: ZipPairItem = {
      id: `dl_${Date.now()}`,
      name,
      stickerPath: file,
      selected: false,
      stickerDuration: info.duration,
      audioDuration: 0
    };
    state.downloadedItems.unshift(item);
    state.activeZipId = item.id;
    await loadVideoSource(file, false);
  } catch (err) {
    setStatus(`Error: ${(err as Error).message}`);
  } finally {
    state.downloadingCount = Math.max(0, state.downloadingCount - 1);
    renderLeftFolders();
    setProgress(0);
    el.btnLoadLink.disabled = false;
    el.btnConfirmDownload.disabled = false;
  }
}

el.btnCheckLink.addEventListener('click', () => { void previewLinkUrl(); });
el.btnLoadLink.addEventListener('click', () => { void downloadLinkUrl(); });
el.btnConfirmDownload.addEventListener('click', () => { void downloadLinkUrl(); });
el.btnClosePreview.addEventListener('click', () => { el.linkPreviewBar.classList.add('hidden'); });
el.inputLink.addEventListener('paste', () => {
  setTimeout(() => { void previewLinkUrl(); }, 50);
});
el.inputLink.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    void previewLinkUrl();
  }
});

el.btnAddSticker.addEventListener('click', async () => {
  const files = await api.pickSticker();
  if (files.length === 0) return;
  const sticker = files.find((f) => /\.(webp|gif|mp4)$/i.test(f));
  const audio = files.find((f) => /\.(ogg|mp3|wav|m4a|opus)$/i.test(f));
  if (sticker) {
    const info = await getCachedProbe(sticker);
    const name = sticker.split(/[/\\]/).pop()?.replace(/\.[^.]+$/, '') || 'sticker';
    const item: ZipPairItem = {
      id: `stk_${Date.now()}`,
      name,
      stickerPath: sticker,
      audioPath: audio,
      selected: false,
      stickerDuration: info.duration,
      audioDuration: 0
    };
    state.importedItems.unshift(item);
    state.activeZipId = item.id;
    renderLeftFolders();
    await loadVideoSource(sticker, false);
  }
  if (audio) {
    await loadAudioSource(audio);
  }
});

el.btnImportZip.addEventListener('click', async () => {
  const zipPath = await api.pickZip();
  if (!zipPath) return;
  setStatus('Extracting ZIP...');
  setProgress('indeterminate');
  try {
    state.zipItems = await api.parseZip(zipPath);
    renderLeftFolders();
    if (state.zipItems.length > 0) {
      const first = state.zipItems[0];
      state.activeZipId = first.id;
      renderLeftFolders();
      await loadVideoSource(first.stickerPath, false);
      if (first.audioPath) await loadAudioSource(first.audioPath);
    }
    setStatus(`Loaded ${state.zipItems.length} items`);
  } catch (err) {
    setStatus(`ZIP Error: ${(err as Error).message}`);
  } finally {
    setProgress(0);
  }
});

el.btnAddSound.addEventListener('click', async () => {
  const file = await api.pickAudio();
  if (file) await loadAudioSource(file);
});

el.btnZipAll.addEventListener('click', () => {
  for (const item of getAllLeftItems()) item.selected = true;
  renderLeftFolders();
});

el.btnZipNone.addEventListener('click', () => {
  for (const item of getAllLeftItems()) item.selected = false;
  renderLeftFolders();
});

el.btnZipSaveSel.addEventListener('click', async () => {
  const selected = getAllLeftItems().filter((i) => i.selected);
  if (selected.length === 0) return;
  el.btnZipSaveSel.disabled = true;
  let done = 0;
  for (const item of selected) {
    setStatus(`Saving ${++done}/${selected.length}...`);
    setProgress((done / selected.length) * 100);
    const saved = await api.saveExistingPair(item.stickerPath, item.audioPath, item.name);
    state.savedItems.unshift(saved);
  }
  renderSavedList();
  setProgress(0);
  el.btnZipSaveSel.disabled = false;
  setStatus(`Saved ${done} items`);
});

el.btnPlayPause.addEventListener('click', togglePlayback);

function applyClipDurationMode(durSec: 5 | 10) {
  state.maxClipDuration = durSec;
  el.btnDur5.classList.toggle('active', durSec === 5);
  el.btnDur10.classList.toggle('active', durSec === 10);

  if (state.videoInfo) {
    state.videoEnd = Math.min(state.videoInfo.duration, state.videoStart + durSec);
    renderVideoRangeUI();
  }
  const aTotal = state.audioInfo ? state.audioInfo.duration : (state.videoInfo ? state.videoInfo.duration : 10);
  state.audioEnd = Math.min(aTotal, state.audioStart + durSec);
  renderAudioRangeUI();
  updateGenMax();
}

el.btnDur5.addEventListener('click', () => applyClipDurationMode(5));
el.btnDur10.addEventListener('click', () => applyClipDurationMode(10));

el.btnCropToggle.addEventListener('click', () => {
  state.cropEnabled = !state.cropEnabled;
  el.btnCropToggle.classList.toggle('active', state.cropEnabled);
  el.cropBox.classList.toggle('hidden', !state.cropEnabled);
  if (state.cropEnabled) {
    resetCropBox();
    if (!state.splitEnabled) {
      state.splitEnabled = true;
      el.btnSplitToggle.classList.add('active');
      el.splitPreviewWrap.classList.remove('hidden');
    }
  }
  renderSplit512Frame();
});

el.btnSplitToggle.addEventListener('click', () => {
  state.splitEnabled = !state.splitEnabled;
  el.btnSplitToggle.classList.toggle('active', state.splitEnabled);
  el.splitPreviewWrap.classList.toggle('hidden', !state.splitEnabled);
  if (state.splitEnabled) renderSplit512Frame();
});

el.btnOrigAudio.addEventListener('click', () => {
  state.muteOriginal = !state.muteOriginal;
  el.btnOrigAudio.classList.toggle('active', !state.muteOriginal);
  el.btnOrigAudio.textContent = state.muteOriginal ? 'Orig Muted' : 'Orig Audio';
  el.previewVideo.muted = state.muteOriginal;
});

el.btnQual360.addEventListener('click', () => {
  state.quality = '360p';
  el.btnQual360.classList.add('active');
  el.btnQual480.classList.remove('active');
});

el.btnQual480.addEventListener('click', () => {
  state.quality = '480p';
  el.btnQual480.classList.add('active');
  el.btnQual360.classList.remove('active');
});

el.btnAudioCut.addEventListener('click', cutAudioRange);
el.btnAudioCopy.addEventListener('click', copyAudioRange);
el.btnAudioPaste.addEventListener('click', () => { void pasteAudioRange(); });
el.btnAudioClear.addEventListener('click', clearAudioTrack);

// Save current clip WITHOUT ending/resetting editing
async function saveCurrentClip(promptSaveAs: boolean) {
  if (!state.videoPath && !state.audioPath) return;
  el.btnSaveClip.disabled = true;
  el.btnExportMp4.disabled = true;
  setStatus('Rendering...');
  setProgress('indeterminate');
  try {
    let renderVideoPath = state.videoPath;
    if (renderVideoPath && renderVideoPath.toLowerCase().endsWith('.webp')) {
      renderVideoPath = await decodeAnimatedWebpToMp4(renderVideoPath);
      state.videoPath = renderVideoPath;
    }
    const clipDur = Math.max(0.3, state.videoEnd - state.videoStart);
    const saved = await api.exportClip({
      videoPath: renderVideoPath || undefined,
      audioPath: state.audioPath || undefined,
      startTime: state.videoStart,
      duration: clipDur,
      audioStartTime: state.audioStart,
      audioDuration: Math.max(0.3, state.audioEnd - state.audioStart),
      muteOriginal: state.muteOriginal,
      crop: getCropInSourcePixels(),
      quality: state.quality,
      category: 'saved'
    });
    state.savedItems.unshift(saved);
    state.rightTab = 'saved';
    renderSavedList();

    if (promptSaveAs && saved.mp4Path) {
      await api.saveFileToDisk(saved.mp4Path, `${saved.name}.mp4`);
    }
    setStatus('Saved (continue editing)');
  } catch (err) {
    setStatus(`Render Error: ${(err as Error).message}`);
  } finally {
    setProgress(0);
    el.btnSaveClip.disabled = false;
    el.btnExportMp4.disabled = false;
  }
}

el.btnSaveClip.addEventListener('click', () => { void saveCurrentClip(false); });
el.btnExportMp4.addEventListener('click', () => { void saveCurrentClip(true); });

// Random Generator (2 - 100 based on duration & 5s/10s)
el.btnGenerate.addEventListener('click', async () => {
  if (!state.videoPath || !state.videoInfo) return;
  const dur = state.videoInfo.duration;
  const step = Math.min(state.maxClipDuration, dur);
  const maxPossible = Math.min(100, Math.max(1, Math.floor(dur / step)));
  let count = Number(el.inputGenCount.value) || 2;
  count = Math.max(1, Math.min(maxPossible, count));

  el.btnGenerate.disabled = true;
  const slots: number[] = [];
  for (let i = 0; i < Math.floor(dur / step); i++) {
    slots.push(i * step);
  }
  // Shuffle slots for random selection
  for (let i = slots.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [slots[i], slots[j]] = [slots[j], slots[i]];
  }
  const chosen = slots.slice(0, count).sort((a, b) => a - b);

  try {
    state.rightTab = 'generated';
    renderSavedList();
    let renderVideoPath = state.videoPath;
    if (renderVideoPath && renderVideoPath.toLowerCase().endsWith('.webp')) {
      renderVideoPath = await decodeAnimatedWebpToMp4(renderVideoPath);
      state.videoPath = renderVideoPath;
    }
    for (let i = 0; i < chosen.length; i++) {
      setStatus(`Generating ${i + 1}/${chosen.length}...`);
      setProgress(((i + 1) / chosen.length) * 100);
      const saved = await api.exportClip({
        videoPath: renderVideoPath,
        audioPath: state.audioPath || undefined,
        startTime: chosen[i],
        duration: step,
        audioStartTime: state.audioStart,
        audioDuration: Math.max(0.3, state.audioEnd - state.audioStart),
        muteOriginal: state.muteOriginal,
        crop: getCropInSourcePixels(),
        quality: state.quality,
        name: `rand_${i + 1}_${Math.round(chosen[i])}s`,
        category: 'generated'
      });
      state.savedItems.unshift(saved);
      renderSavedList();
    }
    setStatus(`Generated ${chosen.length} clips`);
  } catch (err) {
    setStatus(`Error: ${(err as Error).message}`);
  } finally {
    setProgress(0);
    el.btnGenerate.disabled = false;
  }
});

// Initialize
setupCropInteraction();
setupRangeDrag(el.videoTimeline, el.videoRange, el.videoHandleL, el.videoHandleR, true);
setupRangeDrag(el.audioTimeline, el.audioRange, el.audioHandleL, el.audioHandleR, false);

(() => {
  let resizing = false;
  let startX = 0;
  let startW = 254;
  el.rightResizer.addEventListener('mousedown', (e) => {
    resizing = true;
    startX = e.clientX;
    startW = el.rightPanel.getBoundingClientRect().width;
    el.rightResizer.classList.add('dragging');
  });
  window.addEventListener('mousemove', (e) => {
    if (!resizing) return;
    const dx = startX - e.clientX;
    const nextW = Math.max(220, Math.min(480, startW + dx));
    el.rightPanel.style.width = `${nextW}px`;
  });
  window.addEventListener('mouseup', () => {
    if (!resizing) return;
    resizing = false;
    el.rightResizer.classList.remove('dragging');
  });
})();

(async () => {
  state.savedItems = await api.getSavedItems();
  renderSavedList();
})();
