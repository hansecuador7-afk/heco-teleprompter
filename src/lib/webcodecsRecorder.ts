/**
 * Grabación a MP4 estándar (H.264 + AAC) con WebCodecs y Mediabunny.
 *
 * ¿Por qué no MediaRecorder? MediaRecorder entrega un archivo con fotogramas de duración
 * irregular (VFR) y sin duración conocida, y además descarta cuadros cuando el codificador
 * se retrasa. La galería del teléfono lo tolera, pero los editores de video muestran saltos.
 *
 * ¿Por qué no el origen de stream de Mediabunny? Su `MediaStreamVideoTrackSource` también
 * descarta cuadros cuando la cola del codificador llega a 8 (por ejemplo, si la pestaña se
 * atasca un instante), y esos descartes dejan huecos en las marcas de tiempo. Aquí el video
 * se genera cuadro a cuadro con numeración y marcas de tiempo fijas: si la cámara o la
 * pestaña se atrasan, se repite el último cuadro y se codifican todos los que falten, sin
 * saltarse ninguno. El resultado es un MP4 CFR real, con índice (`moov`) al principio.
 *
 * Solo se usa en navegadores basados en Chromium. En WebKit (Safari y todos los
 * navegadores de iPhone/iPad) WebCodecs tiene fallos conocidos que cuelgan o tumban la
 * pestaña; allí se usa el respaldo de MediaRecorder con un lienzo a ritmo fijo
 * (`canvasRecorder.ts`).
 */
import {
  BufferTarget,
  MediaStreamAudioTrackSource,
  Mp4OutputFormat,
  Output,
  Quality,
  VideoSample,
  VideoSampleSource,
  canEncodeVideo,
} from 'mediabunny';
import { recordingFps } from './media';

export interface WebCodecsRecorderOptions {
  stream: MediaStream;
  /** Elemento de vista previa que ya está mostrando el stream (opcional). */
  preview?: HTMLVideoElement | null;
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

/**
 * Detecta navegadores basados en Chromium (Chrome, Edge, Opera, Brave, Samsung Internet,
 * Android WebView…). Quedan fuera todos los navegadores de iPhone/iPad (usan WebKit aunque
 * se llamen Chrome o Edge), Safari de escritorio y Firefox.
 */
export function isChromiumBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1)) return false;
  const blink = /Chrome\/|Chromium\/|HeadlessChrome\/|Edg\/|OPR\/|SamsungBrowser\//.test(ua);
  const other = /Firefox\/|FxiOS\/|CriOS\/|EdgiOS\/|OPiOS\//.test(ua);
  return blink && !other;
}

/**
 * La grabación con WebCodecs solo se usa en Chromium, donde está probada. En WebKit
 * (Safari y todos los navegadores de iPhone/iPad) WebCodecs tiene fallos conocidos:
 * el codificador H.264 se queda colgado o tumba la pestaña («Ocurrió un problema varias
 * veces»), y el de AAC silencia el primer bloque. Allí se usa MediaRecorder (que en Apple
 * graba MP4 H.264/AAC). En Firefox tampoco se usa porque no está verificado.
 */
export function isWebCodecsRecordingSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    isChromiumBrowser() &&
    typeof VideoEncoder !== 'undefined' &&
    typeof AudioEncoder !== 'undefined' &&
    typeof VideoFrame !== 'undefined' &&
    typeof AudioData !== 'undefined'
  );
}

/** Crea un <video> oculto que reproduce el stream, para capturar cuadros de la cámara. */
export async function createHiddenVideo(stream: MediaStream): Promise<HTMLVideoElement> {
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.style.position = 'fixed';
  video.style.left = '-10000px';
  video.style.top = '-10000px';
  video.style.width = '1px';
  video.style.height = '1px';
  video.style.opacity = '0';
  video.style.pointerEvents = 'none';
  video.srcObject = stream;
  document.body.appendChild(video);
  try {
    await video.play();
    if (video.readyState < 2 || video.videoWidth === 0) {
      await new Promise<void>((resolve, reject) => {
        const timer = window.setTimeout(() => reject(new Error('La cámara no entregó imagen a tiempo.')), 4000);
        video.addEventListener(
          'loadeddata',
          () => {
            window.clearTimeout(timer);
            resolve();
          },
          { once: true },
        );
      });
    }
  } catch (e) {
    video.pause();
    video.srcObject = null;
    video.remove();
    throw e instanceof Error ? e : new Error('No se pudo iniciar la captura de la cámara.');
  }
  return video;
}

/**
 * Inicia la grabación. Devuelve una promesa que se resuelve cuando el multiplexor ya está
 * listo y se confirmó que el navegador puede codificar H.264; si algo falla antes de
 * empezar, rechaza para que quien llama pueda usar el método de respaldo.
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
  const fps = recordingFps(o.fps, settings.frameRate);
  const frameDuration = 1 / fps;

  const videoQuality = new Quality({
    bitrate: Math.max(1_000_000, Math.round(o.videoBitrate)),
    bitrateMode: 'variable',
  });

  // Confirma que este Chromium concreto puede codificar H.264 con estas dimensiones.
  // Si no, se rechaza antes de tocar la cámara y se usa MediaRecorder como respaldo.
  let videoOk = false;
  try {
    videoOk = await canEncodeVideo('avc', { width, height, quality: videoQuality, frameRate: fps });
  } catch {
    videoOk = false;
  }
  if (!videoOk) throw new Error('Este navegador no puede codificar video H.264.');

  // Fuente de imagen: la vista previa si ya está lista; si no, un <video> oculto propio.
  let ownVideo: HTMLVideoElement | null = null;
  let video = o.preview && o.preview.readyState >= 2 && o.preview.videoWidth > 0 ? o.preview : null;
  if (!video) {
    ownVideo = await createHiddenVideo(o.stream);
    video = ownVideo;
  }
  const frameSource = video;

  const target = new BufferTarget();
  const output = new Output({
    format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
    target,
  });

  const videoSource = new VideoSampleSource({
    codec: 'avc',
    quality: videoQuality,
    keyFrameInterval: 2,
    latencyMode: 'realtime',
  });
  output.addVideoTrack(videoSource, { frameRate: fps });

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
  let timer: ReturnType<typeof setInterval> | null = null;

  const cleanupVideo = () => {
    if (ownVideo) {
      ownVideo.pause();
      ownVideo.srcObject = null;
      ownVideo.remove();
      ownVideo = null;
    }
  };

  const onFailure = (e: unknown) => {
    if (failure) return;
    failure = e instanceof Error ? e : new Error('El codificador de video se detuvo.');
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };
  audio?.errorPromise.catch(onFailure);

  try {
    await output.start();
  } catch (e) {
    await output.cancel().catch(() => undefined);
    cleanupVideo();
    throw e instanceof Error ? e : new Error('No se pudo iniciar la grabación en MP4.');
  }

  if (failure) {
    await output.cancel().catch(() => undefined);
    cleanupVideo();
    throw failure;
  }

  // Reloj de la grabación: solo cuenta el tiempo activo (sin las pausas).
  let closed = false;
  let paused = false;
  let activeAccumMs = 0;
  let segStartMs = performance.now();
  let nextFrame = 0;
  let stopping = false;
  let finalCount = 0;
  let pumping: Promise<void> | null = null;
  let pumpAgain = false;

  const elapsedMs = (now = performance.now()) => activeAccumMs + (paused ? 0 : Math.max(0, now - segStartMs));

  const drain = async () => {
    while (!closed && !stopping) {
      if (failure) return;
      // Cuadros necesarios para cubrir el tiempo activo transcurrido. Se genera siempre
      // el siguiente índice: nunca se salta ninguno, aunque la pestaña se haya atrasado.
      const limit = Math.floor(elapsedMs() / 1000 / frameDuration) + 1;
      if (nextFrame >= limit) break;
      const index = nextFrame++;
      const sample = new VideoSample(frameSource, { timestamp: index * frameDuration, duration: frameDuration });
      try {
        await videoSource.add(sample);
      } finally {
        sample.close();
      }
    }
    while (!closed && stopping && !failure && nextFrame < finalCount) {
      const index = nextFrame++;
      const sample = new VideoSample(frameSource, { timestamp: index * frameDuration, duration: frameDuration });
      try {
        await videoSource.add(sample);
      } finally {
        sample.close();
      }
    }
  };

  const requestPump = () => {
    if (closed || failure) return;
    pumpAgain = true;
    if (pumping) return;
    pumping = (async () => {
      try {
        while (pumpAgain && !closed) {
          pumpAgain = false;
          await drain();
        }
      } catch (e) {
        onFailure(e);
      } finally {
        pumping = null;
      }
    })();
  };

  // Un temporizador frecuente mantiene el ritmo aunque el navegador no entregue cuadros
  // nuevos de la cámara: en ese caso se repite el cuadro actual con la marca que toca.
  timer = window.setInterval(requestPump, 4);
  requestPump();

  return {
    pause() {
      if (closed || paused) return;
      activeAccumMs = elapsedMs();
      paused = true;
      audio?.pause();
    },
    resume() {
      if (closed || !paused) return;
      paused = false;
      segStartMs = performance.now();
      audio?.resume();
      requestPump();
    },
    async stop() {
      if (closed) throw new Error('La grabación ya se había detenido.');
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      // Fija la duración final (redondeada al número entero de cuadros) y completa los
      // cuadros que falten por si el codificador venía atrasado.
      stopping = true;
      finalCount = Math.max(1, Math.round(elapsedMs() / 1000 / frameDuration));
      requestPump();
      while (pumping) await pumping;
      closed = true;
      cleanupVideo();

      if (failure) {
        await output.cancel().catch(() => undefined);
        throw failure;
      }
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
      stopping = true;
      if (timer !== null) {
        clearInterval(timer);
        timer = null;
      }
      cleanupVideo();
      await output.cancel().catch(() => undefined);
    },
  };
}
