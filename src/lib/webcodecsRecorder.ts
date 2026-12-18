/**
 * Grabación a MP4 estándar (H.264 + AAC) con WebCodecs y Mediabunny.
 *
 * ¿Por qué no MediaRecorder? MediaRecorder entrega un archivo con fotogramas de duración
 * irregular (VFR) y sin duración conocida, y además descarta cuadros cuando el codificador
 * se retrasa. La galería del teléfono lo tolera, pero los editores de video muestran saltos.
 * Aquí se muestrea la cámara a una tasa fija (repitiendo el último cuadro si la cámara
 * entrega menos), se codifica con el codificador de hardware cuando está disponible y se
 * escribe un MP4 normal con el índice (`moov`) al principio, listo para editar.
 */
import {
  BufferTarget,
  MediaStreamAudioTrackSource,
  MediaStreamVideoTrackSource,
  Mp4OutputFormat,
  Output,
  Quality,
} from 'mediabunny';

export interface WebCodecsRecorderOptions {
  stream: MediaStream;
  width: number;
  height: number;
  fps: number;
  videoBitrate: number;
  audioBitrate?: number;
}

export interface WebCodecsRecordingResult {
  blob: Blob;
  mime: string;
  width: number;
  height: number;
}

export interface WebCodecsRecorder {
  pause(): void;
  resume(): void;
  stop(): Promise<WebCodecsRecordingResult>;
  cancel(): Promise<void>;
}

/** El navegador puede codificar video y audio con WebCodecs. */
export function isWebCodecsRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioData !== 'undefined'
  );
}

/**
 * Inicia la grabación. Devuelve una promesa que se resuelve cuando el codificador y el
 * multiplexor ya están listos; si algo falla antes de empezar, rechaza para que quien
 * llama pueda usar el método de respaldo.
 */
export async function startWebCodecsRecording(o: WebCodecsRecorderOptions): Promise<WebCodecsRecorder> {
  if (!isWebCodecsRecordingSupported()) throw new Error('WebCodecs no está disponible en este navegador.');
  const videoTrack = o.stream.getVideoTracks()[0];
  if (!videoTrack) throw new Error('No hay una pista de video para grabar.');

  const settings = videoTrack.getSettings();
  const width = settings.width || o.width;
  const height = settings.height || o.height;
  // Si la cámara no entrega 60 fps reales, se graba a 30 fps en vez de duplicar cuadros
  // hasta 60: el archivo pesa menos, se edita mejor y no se pierde fluidez real.
  const reported = settings.frameRate;
  const requested = Math.max(1, Math.round(o.fps));
  const fps = reported && Number.isFinite(reported) ? Math.min(requested, reported > 45 ? 60 : 30) : requested;

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });

  const video = new MediaStreamVideoTrackSource(
    videoTrack,
    {
      codec: 'avc',
      quality: new Quality({ bitrate: Math.max(1_000_000, Math.round(o.videoBitrate)), bitrateMode: 'variable' }),
      keyFrameInterval: 2,
    },
    { frameRate: fps },
  );
  output.addVideoTrack(video, { frameRate: fps });

  const audioTrack = o.stream.getAudioTracks()[0];
  let audio: MediaStreamAudioTrackSource | null = null;
  if (audioTrack) {
    audio = new MediaStreamAudioTrackSource(audioTrack, {
      codec: 'aac',
      quality: new Quality({ bitrate: Math.max(64_000, Math.round(o.audioBitrate ?? 128_000)), bitrateMode: 'variable' }),
    });
    output.addAudioTrack(audio);
  }

  let failure: Error | null = null;
  const onFailure = (e: unknown) => {
    if (!failure) failure = e instanceof Error ? e : new Error('El codificador de video se detuvo.');
  };
  video.errorPromise.catch(onFailure);
  audio?.errorPromise.catch(onFailure);

  try {
    await output.start();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    throw e instanceof Error ? e : new Error('No se pudo iniciar la grabación en MP4.');
  }

  if (failure) {
    await output.cancel().catch(() => undefined);
    throw failure;
  }

  let closed = false;
  return {
    pause() {
      if (closed) return;
      video.pause();
      audio?.pause();
    },
    resume() {
      if (closed) return;
      video.resume();
      audio?.resume();
    },
    async stop() {
      if (closed) throw new Error('La grabación ya se había detenido.');
      closed = true;
      try {
        await output.finalize();
      } catch (e) {
        if (failure) throw failure;
        throw e instanceof Error ? e : new Error('No se pudo finalizar el video.');
      }
      if (failure) throw failure;
      const buffer = target.buffer;
      if (!buffer || buffer.byteLength === 0) throw new Error('La grabación no contiene datos.');
      return {
        blob: new Blob([buffer], { type: 'video/mp4' }),
        mime: 'video/mp4',
        width,
        height,
      };
    },
    async cancel() {
      if (closed) return;
      closed = true;
      await output.cancel().catch(() => undefined);
    },
  };
}
