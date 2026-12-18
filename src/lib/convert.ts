/**
 * Exportación de grabaciones a otros formatos, todo en el dispositivo.
 *
 * - Video (MP4 ↔ WebM): se decodifica y se vuelve a codificar con Mediabunny (WebCodecs),
 *   que produce un archivo de tasa de cuadros constante y con el índice al principio, sin
 *   subir nada a ningún servidor. Solo se usa en navegadores Chromium, donde está probado
 *   (en WebKit/Safari e iOS WebCodecs tiene fallos conocidos que cuelgan o tumban la
 *   pestaña); en el resto se recurre a reproducir la grabación en un <video> oculto y
 *   recapturarla en tiempo real con `captureStream()` + `MediaRecorder` (tarda
 *   aproximadamente lo que dura el video).
 * - Audio WAV: se decodifica la pista de audio con Web Audio y se escribe un WAV PCM de
 *   16 bits (sin pérdida) con `encodeWav`.
 *
 * Los formatos de video solo se ofrecen si el navegador declara soportarlos; además, si un
 * códec concreto falla o produce un archivo vacío, se prueba el siguiente candidato.
 */

import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
} from 'mediabunny';
import { isWebCodecsRecordingSupported } from './webcodecsRecorder';

export type VideoExportExt = 'mp4' | 'webm';
export type ExportFormat = 'original' | VideoExportExt | 'wav';

export interface ExportOption {
  format: ExportFormat;
  ext: 'mp4' | 'webm' | 'wav';
  title: string;
  description: string;
  /** `direct`: descarga el archivo original; `video`: reconvierte en tiempo real; `audio`: extrae WAV. */
  kind: 'direct' | 'video' | 'audio';
  original: boolean;
}

export interface ExportCapabilities {
  videoMimes: Record<VideoExportExt, string[]>;
  canConvertVideo: boolean;
  canExtractAudio: boolean;
}

/** Candidatos en orden de preferencia. El primero suele dar H.264 + AAC dentro de MP4. */
export const EXPORT_MIMES: Record<VideoExportExt, string[]> = {
  mp4: [
    'video/mp4;codecs=avc1,mp4a.40.2',
    'video/mp4;codecs=avc1.640028,mp4a.40.2',
    'video/mp4;codecs=avc1.64002A,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ],
  webm: ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'],
};

type CaptureVideo = HTMLVideoElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

type AudioContextCtor = new () => AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function safeIsTypeSupported(mime: string): boolean {
  try {
    return typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(mime);
  } catch {
    return false;
  }
}

/** Detecta qué formatos de exportación puede producir este navegador. */
export function getExportCapabilities(): ExportCapabilities {
  const hasRecorder = typeof MediaRecorder !== 'undefined';
  const videoMimes: Record<VideoExportExt, string[]> = {
    mp4: hasRecorder ? EXPORT_MIMES.mp4.filter(safeIsTypeSupported) : [],
    webm: hasRecorder ? EXPORT_MIMES.webm.filter(safeIsTypeSupported) : [],
  };
  let canConvertVideo = false;
  if (hasRecorder && typeof HTMLVideoElement !== 'undefined') {
    const proto = HTMLVideoElement.prototype as CaptureVideo;
    canConvertVideo = typeof proto.captureStream === 'function' || typeof proto.mozCaptureStream === 'function';
  }
  return { videoMimes, canConvertVideo, canExtractAudio: audioContextCtor() !== null };
}

/** Formatos de descarga disponibles para una grabación, en el orden en que se muestran. */
export function buildExportOptions(originalExt: VideoExportExt, caps: ExportCapabilities): ExportOption[] {
  const options: ExportOption[] = [
    {
      format: 'original',
      ext: originalExt,
      title: `${originalExt.toUpperCase()} original`,
      description: 'Tal como se grabó, sin volver a codificar.',
      kind: 'direct',
      original: true,
    },
  ];

  const other: VideoExportExt = originalExt === 'mp4' ? 'webm' : 'mp4';
  if (caps.canConvertVideo && caps.videoMimes[other].length > 0) {
    options.push({
      format: other,
      ext: other,
      title: other === 'mp4' ? 'MP4' : 'WebM',
      description:
        other === 'mp4'
          ? 'Compatible con iPhone, Android, Windows y redes sociales.'
          : 'Formato ligero para web y navegadores.',
      kind: 'video',
      original: false,
    });
  }

  if (caps.canExtractAudio) {
    options.push({
      format: 'wav',
      ext: 'wav',
      title: 'Audio WAV',
      description: 'Solo la voz, sin video, en audio sin pérdida.',
      kind: 'audio',
      original: false,
    });
  }

  return options;
}

/** Tamaño aproximado de un WAV PCM de 16 bits (48 kHz estéreo por defecto). */
export function estimateWavBytes(durationMs: number, sampleRate = 48_000, channels = 2): number {
  const seconds = Math.max(0, durationMs) / 1000;
  return 44 + Math.round(seconds * sampleRate * channels * 2);
}

export function abortError(): Error {
  const msg = 'Conversión cancelada.';
  if (typeof DOMException !== 'undefined') return new DOMException(msg, 'AbortError');
  return Object.assign(new Error(msg), { name: 'AbortError' });
}

export function isAbortError(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'name' in e && (e as { name?: string }).name === 'AbortError';
}

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function clampBitrate(bitrate: number | undefined): number {
  const value = typeof bitrate === 'number' && Number.isFinite(bitrate) && bitrate > 0 ? bitrate : 8_000_000;
  return Math.min(25_000_000, Math.max(1_000_000, Math.round(value)));
}

// ---------------------------------------------------------------------------
// Video: MP4 ↔ WebM en tiempo real
// ---------------------------------------------------------------------------

export interface ConvertVideoOptions {
  target: VideoExportExt;
  /** Duración conocida de la grabación; se usa para calcular el progreso. */
  durationMs: number;
  videoBitrate?: number;
  /** Permite forzar candidatos MIME (pruebas o ajustes concretos). */
  mimeCandidates?: string[];
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

const TAIL_MS = 350;
const STALL_MS = 12_000;
const META_TIMEOUT_MS = 15_000;

function waitForMetadata(video: HTMLVideoElement, timeoutMs: number): Promise<void> {
  if (video.readyState >= 1) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const cleanup = () => {
      window.clearTimeout(timer);
      video.removeEventListener('loadedmetadata', onMeta);
      video.removeEventListener('error', onErr);
    };
    const onMeta = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error('No se pudo leer el video para convertirlo.'));
    };
    const timer = window.setTimeout(() => {
      cleanup();
      reject(new Error('El video tardó demasiado en cargar.'));
    }, timeoutMs);
    video.addEventListener('loadedmetadata', onMeta);
    video.addEventListener('error', onErr);
  });
}

interface ConvertOnceOptions extends ConvertVideoOptions {
  mime: string;
  bitrate: number;
}

async function convertOnce(srcBlob: Blob, o: ConvertOnceOptions): Promise<Blob> {
  const { signal } = o;
  if (signal?.aborted) throw abortError();

  const video = document.createElement('video') as CaptureVideo;
  const capture = video.captureStream ?? video.mozCaptureStream;
  if (typeof capture !== 'function') throw new Error('Este navegador no permite convertir el video.');

  // Fuera de la vista pero renderizado: si se usa display:none el navegador puede no capturar cuadros.
  video.playsInline = true;
  video.preload = 'auto';
  video.muted = true;
  video.setAttribute('aria-hidden', 'true');
  video.style.cssText = 'position:fixed;left:-10000px;top:0;width:320px;height:180px;opacity:0.01;pointer-events:none;';
  document.body.appendChild(video);

  const srcUrl = URL.createObjectURL(srcBlob);
  let stream: MediaStream | null = null;
  let recorder: MediaRecorder | null = null;
  let timer = 0;
  let cleaned = false;
  let abortPlayback: (() => void) | null = null;

  const onAbort = () => {
    abortPlayback?.();
    try {
      if (recorder && recorder.state !== 'inactive') recorder.stop();
    } catch {
      /* ya detenido */
    }
    try {
      video.pause();
    } catch {
      /* sin video */
    }
  };

  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    window.clearInterval(timer);
    signal?.removeEventListener('abort', onAbort);
    if (recorder) {
      try {
        if (recorder.state !== 'inactive') recorder.stop();
      } catch {
        /* ya detenido */
      }
    }
    stream?.getTracks().forEach((t) => t.stop());
    try {
      video.pause();
    } catch {
      /* sin video */
    }
    video.removeAttribute('src');
    try {
      video.load();
    } catch {
      /* sin video */
    }
    video.remove();
    URL.revokeObjectURL(srcUrl);
  };

  try {
    video.src = srcUrl;
    signal?.addEventListener('abort', onAbort, { once: true });
    await waitForMetadata(video, META_TIMEOUT_MS);
    if (signal?.aborted) throw abortError();

    stream = capture.call(video);
    if (stream.getVideoTracks().length === 0) throw new Error('No se pudo capturar el video para convertirlo.');

    try {
      recorder = new MediaRecorder(stream, { mimeType: o.mime, videoBitsPerSecond: o.bitrate, audioBitsPerSecond: 192_000 });
    } catch {
      recorder = new MediaRecorder(stream, { mimeType: o.mime });
    }
    const rec = recorder;

    const chunks: Blob[] = [];
    rec.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) chunks.push(e.data);
    };
    const stopped = new Promise<void>((resolve, reject) => {
      rec.addEventListener('stop', () => resolve(), { once: true });
      rec.addEventListener('error', () => reject(new Error('El navegador interrumpió la conversión.')), { once: true });
    });
    // Si se cancela, el rechazo de `stopped` no debe quedar sin manejar.
    stopped.catch(() => undefined);

    let fatal: Error | null = null;
    let resolvePlayback!: () => void;
    let rejectPlayback!: (e: Error) => void;
    const playback = new Promise<void>((resolve, reject) => {
      resolvePlayback = resolve;
      rejectPlayback = reject;
    });
    playback.catch(() => undefined);
    let settled = false;
    const finishPlayback = (err: Error | null) => {
      if (settled) return;
      settled = true;
      if (err) rejectPlayback(err);
      else resolvePlayback();
    };
    abortPlayback = () => finishPlayback(abortError());

    const onEnded = () => finishPlayback(null);
    const onVideoError = () => finishPlayback(new Error('No se pudo reproducir el video para convertirlo.'));
    video.addEventListener('ended', onEnded, { once: true });
    video.addEventListener('error', onVideoError, { once: true });
    rec.addEventListener(
      'error',
      () => {
        fatal = new Error('El navegador interrumpió la conversión.');
        finishPlayback(fatal);
      },
      { once: true },
    );

    if (signal?.aborted) throw abortError();

    const expectedSec = Math.max(0.4, o.durationMs / 1000);
    let lastTime = -1;
    let lastMoveAt = performance.now();
    let ended = false;
    const markEnded = () => {
      ended = true;
    };
    video.addEventListener('ended', markEnded, { once: true });

    timer = window.setInterval(() => {
      if (settled || rec.state === 'inactive') return;
      const t = Number.isFinite(video.currentTime) ? video.currentTime : 0;
      if (t > lastTime + 0.005) {
        lastTime = t;
        lastMoveAt = performance.now();
      }
      const ratio = Math.min(0.99, Math.max(0, t / expectedSec));
      o.onProgress?.(ratio);
      if (!ended && !video.paused && performance.now() - lastMoveAt > STALL_MS) {
        fatal = new Error('La conversión se detuvo inesperadamente.');
        try {
          video.pause();
        } catch {
          /* sin video */
        }
        finishPlayback(fatal);
      }
    }, 200);

    rec.start(500);
    video.currentTime = 0;
    try {
      await video.play();
    } catch {
      if (signal?.aborted) throw abortError();
      throw new Error('No se pudo reproducir el video para convertirlo.');
    }

    await playback;
    video.removeEventListener('ended', onEnded);
    video.removeEventListener('error', onVideoError);
    if (fatal) throw fatal;
    if (signal?.aborted) throw abortError();

    // Margen para que el último tramo de audio/video llegue al grabador antes de detenerlo.
    await sleep(TAIL_MS);
    if (signal?.aborted) throw abortError();
    if (rec.state !== 'inactive') rec.stop();
    await stopped;
    if (fatal) throw fatal;

    const out = new Blob(chunks, { type: o.mime.split(';')[0] });
    if (out.size === 0) throw new Error('La conversión no produjo datos.');
    o.onProgress?.(1);
    return out;
  } finally {
    cleanup();
  }
}

/**
 * Convierte el video con Mediabunny (decodifica, reencodea y multiplexa en un MP4/WebM
 * estándar). Se usa primero porque produce archivos con tasa de cuadros constante e
 * índice correcto, mucho más manejables en editores que los de MediaRecorder.
 */
async function convertWithMediabunny(srcBlob: Blob, o: ConvertVideoOptions): Promise<Blob> {
  const { signal } = o;
  if (signal?.aborted) throw abortError();

  const input = new Input({ source: new BlobSource(srcBlob), formats: ALL_FORMATS });
  const videoTrack = await input.getPrimaryVideoTrack();
  if (!videoTrack) throw new Error('La grabación no tiene una pista de video.');
  if (!(await videoTrack.canDecode())) throw new Error('Este navegador no puede decodificar el video original.');
  if (signal?.aborted) throw abortError();

  const audioTrack = await input.getPrimaryAudioTrack();
  const canAudio = audioTrack ? await audioTrack.canDecode() : false;
  const metrics = await videoTrack.computeFrameRateMetrics().catch(() => null);
  const fps = metrics && metrics.bestGuessFrameRate > 45 ? 60 : 30;

  const target = new BufferTarget();
  const output = new Output({
    format: o.target === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(),
    target,
  });

  let conversion: Conversion;
  try {
    conversion = await Conversion.init({
      input,
      output,
      video: {
        codec: o.target === 'mp4' ? 'avc' : 'vp9',
        frameRate: fps,
        quality: new Quality({ bitrate: clampBitrate(o.videoBitrate), bitrateMode: 'variable' }),
        keyFrameInterval: 2,
      },
      audio: canAudio
        ? {
            codec: o.target === 'mp4' ? 'aac' : 'opus',
            quality: new Quality({ bitrate: 128_000, bitrateMode: 'variable' }),
          }
        : { discard: true },
      showWarnings: false,
    });
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e instanceof Error ? e : new Error('No se pudo preparar la conversión.');
  }

  if (signal?.aborted) {
    await conversion.cancel().catch(() => undefined);
    throw abortError();
  }
  if (!conversion.isValid) {
    await conversion.cancel().catch(() => undefined);
    throw new Error('Este navegador no puede convertir el video a ese formato.');
  }

  conversion.onProgress = (ratio) => o.onProgress?.(Math.min(0.99, Math.max(0, ratio)));
  const onAbort = () => {
    void conversion.cancel().catch(() => undefined);
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await conversion.execute();
  } catch (e) {
    if (signal?.aborted || isAbortError(e)) throw abortError();
    throw e instanceof Error ? e : new Error('No se pudo convertir el video.');
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
  if (signal?.aborted) throw abortError();

  const buffer = target.buffer;
  if (!buffer || buffer.byteLength === 0) throw new Error('La conversión no produjo datos.');
  o.onProgress?.(1);
  return new Blob([buffer], { type: o.target === 'mp4' ? 'video/mp4' : 'video/webm' });
}

/**
 * Convierte una grabación a MP4 o WebM. Primero intenta Mediabunny (WebCodecs) y, si el
 * navegador no puede, reproduce y recaptura en tiempo real con MediaRecorder.
 */
export async function convertVideo(srcBlob: Blob, opts: ConvertVideoOptions): Promise<Blob> {
  if (opts.signal?.aborted) throw abortError();

  // Mediabunny (WebCodecs) solo en Chromium; en Safari/iOS y Firefox se usa MediaRecorder.
  if (isWebCodecsRecordingSupported()) {
    try {
      return await convertWithMediabunny(srcBlob, opts);
    } catch (e) {
      if (isAbortError(e)) throw e;
    }
  }

  const candidates = opts.mimeCandidates ?? EXPORT_MIMES[opts.target].filter(safeIsTypeSupported);
  if (candidates.length === 0) throw new Error(`Este navegador no puede convertir a ${opts.target.toUpperCase()}.`);
  if (opts.signal?.aborted) throw abortError();

  const bitrate = clampBitrate(opts.videoBitrate);
  let lastError: unknown = null;
  for (const mime of candidates) {
    if (opts.signal?.aborted) throw abortError();
    try {
      return await convertOnce(srcBlob, { ...opts, mime, bitrate });
    } catch (e) {
      if (isAbortError(e)) throw e;
      lastError = e;
    }
  }
  const detail = lastError instanceof Error && lastError.message ? lastError.message : '';
  throw new Error(detail || 'No se pudo convertir el video a otro formato.');
}

// ---------------------------------------------------------------------------
// Audio: WAV PCM de 16 bits
// ---------------------------------------------------------------------------

export interface AudioBufferLike {
  numberOfChannels: number;
  sampleRate: number;
  length: number;
  getChannelData(channel: number): Float32Array;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** Codifica un AudioBuffer (o cualquier objeto equivalente) como WAV PCM de 16 bits, mono o estéreo. */
export function encodeWav(audio: AudioBufferLike, maxChannels = 2): Blob {
  const numChannels = Math.max(1, Math.min(maxChannels, audio.numberOfChannels || 1));
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = audio.length * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // tamaño del bloque fmt
  view.setUint16(20, 1, true); // PCM sin comprimir
  view.setUint16(22, numChannels, true);
  view.setUint32(24, audio.sampleRate, true);
  view.setUint32(28, audio.sampleRate * blockAlign, true); // bytes por segundo
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // bits por muestra
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataSize, true);

  const channels: Float32Array[] = [];
  for (let c = 0; c < numChannels; c++) channels.push(audio.getChannelData(c));
  let offset = 44;
  for (let i = 0; i < audio.length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const raw = channels[c][i] ?? 0;
      const sample = Math.max(-1, Math.min(1, Number.isFinite(raw) ? raw : 0));
      view.setInt16(offset, sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff), true);
      offset += bytesPerSample;
    }
  }
  return new Blob([buffer], { type: 'audio/wav' });
}

function decodeAudio(ctx: AudioContext, data: ArrayBuffer): Promise<AudioBuffer> {
  return new Promise<AudioBuffer>((resolve, reject) => {
    let done = false;
    const ok = (buffer: AudioBuffer) => {
      if (done) return;
      done = true;
      resolve(buffer);
    };
    const fail = (e: unknown) => {
      if (done) return;
      done = true;
      reject(e instanceof Error ? e : new Error('No se pudo decodificar el audio.'));
    };
    try {
      const maybePromise = ctx.decodeAudioData(data, ok, fail);
      if (maybePromise && typeof maybePromise.then === 'function') maybePromise.then(ok, fail);
    } catch (e) {
      fail(e);
    }
  });
}

export interface ExtractAudioOptions {
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

/** Extrae la pista de audio de la grabación y la devuelve como WAV PCM de 16 bits. */
export async function extractAudioWav(srcBlob: Blob, opts: ExtractAudioOptions = {}): Promise<Blob> {
  const Ctor = audioContextCtor();
  if (!Ctor) throw new Error('Este navegador no puede extraer el audio.');
  if (opts.signal?.aborted) throw abortError();

  opts.onProgress?.(0.05);
  let arrayBuffer: ArrayBuffer;
  try {
    arrayBuffer = await srcBlob.arrayBuffer();
  } catch {
    throw new Error('No se pudo leer el archivo de la grabación.');
  }
  if (opts.signal?.aborted) throw abortError();
  opts.onProgress?.(0.3);

  const ctx = new Ctor();
  try {
    const audio = await decodeAudio(ctx, arrayBuffer);
    if (opts.signal?.aborted) throw abortError();
    opts.onProgress?.(0.7);
    const wav = encodeWav(audio);
    if (wav.size <= 44 || audio.length === 0) throw new Error('La grabación no tiene una pista de audio utilizable.');
    opts.onProgress?.(1);
    return wav;
  } catch (e) {
    if (isAbortError(e)) throw e;
    if (e instanceof Error && (e.message.startsWith('La grabación') || e.message.startsWith('No se pudo'))) throw e;
    throw new Error('No se pudo extraer el audio de esta grabación en este navegador.');
  } finally {
    try {
      void ctx.close();
    } catch {
      /* ya cerrado */
    }
  }
}
