export interface MediaInfo {
  path: string;
  duration: number;
  width: number;
  height: number;
  hasAudio: boolean;
  ext: string;
}

export interface CropPixels {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface AudioRegion {
  start: number;
  end: number;
}

export interface ExportClipParams {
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
  audioCuts?: AudioRegion[];
  category?: 'saved' | 'generated';
}

export interface SavedItem {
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

export interface ZipPairItem {
  id: string;
  name: string;
  stickerPath: string;
  audioPath?: string;
  selected: boolean;
  stickerDuration: number;
  audioDuration: number;
}
