export interface Script {
  id: string;
  title: string;
  content: string;
  favorite: boolean;
  folder: string;
  createdAt: number;
  updatedAt: number;
  lastUsedAt?: number;
}

/** Metadatos de una grabación. El video se guarda aparte (store `blobs`) para listar rápido. */
export interface RecordingMeta {
  id: string;
  name: string;
  scriptId?: string;
  scriptTitle?: string;
  createdAt: number;
  durationMs: number;
  width: number;
  height: number;
  requestedFps: number;
  effectiveFps: number | null;
  videoBitrate: number;
  mimeType: string;
  extension: 'webm' | 'mp4';
  size: number;
}
