import type { Facing, FormatPref, HeightPref, FpsPref } from './settings';

/**
 * Utilidades de captura y grabación. No aplican filtros ni procesamiento de imagen:
 * solo piden al navegador la mejor configuración que el dispositivo ofrezca.
 */

export interface ResolutionPreset {
  key: '1080p60' | '1080p30' | '720p60' | '720p30';
  width: number;
  height: number;
  fps: number;
  /** Tasa de bits de referencia (bps). */
  bitrate: number;
}

export const RESOLUTIONS: ResolutionPreset[] = [
  { key: '1080p60', width: 1920, height: 1080, fps: 60, bitrate: 16_000_000 },
  { key: '1080p30', width: 1920, height: 1080, fps: 30, bitrate: 10_000_000 },
  { key: '720p60', width: 1280, height: 720, fps: 60, bitrate: 8_000_000 },
  { key: '720p30', width: 1280, height: 720, fps: 30, bitrate: 5_000_000 },
];

export function resolvePreset(height: HeightPref, fps: FpsPref): ResolutionPreset {
  const key = `${height}p${fps}` as ResolutionPreset['key'];
  return RESOLUTIONS.find((r) => r.key === key) ?? RESOLUTIONS[0];
}

export interface FormatOption {
  mime: string;
  ext: 'webm' | 'mp4';
  label: string;
}

const FORMAT_CANDIDATES: FormatOption[] = [
  { mime: 'video/webm;codecs=vp9,opus', ext: 'webm', label: 'WebM (VP9)' },
  { mime: 'video/webm;codecs=vp8,opus', ext: 'webm', label: 'WebM (VP8)' },
  { mime: 'video/webm', ext: 'webm', label: 'WebM' },
  { mime: 'video/mp4;codecs=avc1.640028,mp4a.40.2', ext: 'mp4', label: 'MP4 (H.264)' },
  { mime: 'video/mp4', ext: 'mp4', label: 'MP4' },
];

export function isRecorderSupported(): boolean {
  return typeof MediaRecorder !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
}

export function supportedFormats(): FormatOption[] {
  if (typeof MediaRecorder === 'undefined') return [];
  return FORMAT_CANDIDATES.filter((f) => MediaRecorder.isTypeSupported(f.mime));
}

/**
 * Elige el formato: preferencia del usuario si existe. En automático se prefiere MP4
 * (H.264/AAC), que es el estándar que mejor abren los editores de video; si el navegador
 * no puede grabarlo, se usa WebM.
 */
export function pickFormat(pref: FormatPref): FormatOption | null {
  const all = supportedFormats();
  if (all.length === 0) return null;
  if (pref !== 'auto') {
    const match = all.find((f) => f.ext === pref);
    if (match) return match;
  }
  const mp4 = all.find((f) => f.ext === 'mp4');
  return mp4 ?? all[0];
}

export function extensionFromMime(mime: string): 'webm' | 'mp4' {
  return mime.includes('mp4') ? 'mp4' : 'webm';
}

/**
 * FPS reales de grabación: si la cámara no entrega más de 45 fps, se graba a 30 fps en vez
 * de duplicar cuadros hasta 60. El archivo pesa menos y se edita mejor sin perder fluidez.
 */
export function recordingFps(requested: number, reported?: number): number {
  const rounded = Math.max(1, Math.round(requested));
  return reported && Number.isFinite(reported) ? Math.min(rounded, reported > 45 ? 60 : 30) : rounded;
}

export function effectiveBitrate(preset: ResolutionPreset, overrideMbps: number): number {
  if (overrideMbps > 0) return Math.min(25, Math.max(1, overrideMbps)) * 1_000_000;
  return preset.bitrate;
}

export function estimateSizeBytes(bitrate: number, seconds: number): number {
  return ((bitrate + 192_000) * seconds) / 8;
}

export function videoConstraints(
  preset: ResolutionPreset,
  opts: { deviceId?: string; facing?: Facing },
): MediaTrackConstraints {
  const c: MediaTrackConstraints = {
    width: { ideal: preset.width },
    height: { ideal: preset.height },
    frameRate: { ideal: preset.fps },
  };
  if (opts.deviceId) c.deviceId = { exact: opts.deviceId };
  else if (opts.facing) c.facingMode = { ideal: opts.facing };
  return c;
}

/** Sin procesamiento de voz agresivo: la cancelación de eco se mantiene, el resto se desactiva. */
export function audioConstraints(deviceId?: string): MediaTrackConstraints {
  const c: MediaTrackConstraints = {
    echoCancellation: true,
    noiseSuppression: false,
    autoGainControl: false,
    sampleRate: { ideal: 48000 },
    channelCount: { ideal: 2 },
  };
  if (deviceId) c.deviceId = { exact: deviceId };
  return c;
}

function errName(e: unknown): string {
  return e instanceof DOMException || (e instanceof Error && 'name' in e) ? (e as Error).name : '';
}

export function describeMediaError(e: unknown): string {
  switch (errName(e)) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Permiso denegado. Permite el acceso a cámara y micrófono en la configuración del navegador.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No se encontró una cámara o un micrófono disponible.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'El dispositivo está en uso por otra aplicación o pestaña.';
    case 'OverconstrainedError':
      return 'El dispositivo no admite esta configuración. Prueba otra resolución o FPS.';
    case 'AbortError':
      return 'Se interrumpió el acceso a la cámara. Inténtalo de nuevo.';
    default:
      return e instanceof Error ? e.message : 'No se pudo acceder a la cámara o al micrófono.';
  }
}

export type PermissionUi = 'unknown' | 'granted' | 'denied' | 'prompt' | 'unsupported';

export async function queryPermission(name: 'camera' | 'microphone'): Promise<PermissionUi> {
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return status.state;
  } catch {
    return 'unsupported';
  }
}

export async function listDevices(): Promise<{ video: MediaDeviceInfo[]; audio: MediaDeviceInfo[] }> {
  if (!navigator.mediaDevices?.enumerateDevices) return { video: [], audio: [] };
  const list = await navigator.mediaDevices.enumerateDevices();
  return {
    video: list.filter((d) => d.kind === 'videoinput'),
    audio: list.filter((d) => d.kind === 'audioinput'),
  };
}
