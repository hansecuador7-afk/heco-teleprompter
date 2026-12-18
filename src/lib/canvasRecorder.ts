/**
 * Grabación MP4 de respaldo con MediaRecorder a ritmo regular, para Safari/iPhone/iPad y
 * cualquier navegador sin WebCodecs.
 *
 * Grabar directamente el stream de la cámara con MediaRecorder produce un archivo con
 * marcas de tiempo irregulares (VFR): la cámara no entrega cuadros exactamente cada
 * 33,3 ms y MediaRecorder sella cada cuadro cuando le llega; algunos editores lo muestran
 * con saltos. Además, en iOS 26.6 la cámara puede grabarse girada si se graba la pista
 * cruda. Aquí la cámara se dibuja en un <canvas> y se piden cuadros a 30/60 fps con
 * canvas.captureStream(0) + requestFrame() en un reloj sincronizado (si el navegador no
 * trae requestFrame, se dibuja cada rAF y captureStream(fps) muestrea). El micrófono se
 * añade tal cual. Si la cámara va más lenta, se repite el último cuadro. El MP4 resultante
 * tiene una cadencia regular sin usar WebCodecs (que en WebKit se cuelga o tumba la pestaña).
 *
 * Sigue siendo MediaRecorder: si el dispositivo se atrasa mucho, el contenedor puede
 * quedar con tasa variable, pero el ritmo de cuadros es estable en pruebas.
 */
import { recordingFps } from './media';
import { createHiddenVideo } from './webcodecsRecorder';

export interface CanvasCaptureOptions {
  stream: MediaStream;
  /** Vista previa que ya está mostrando el stream (opcional). */
  preview?: HTMLVideoElement | null;
  width: number;
  height: number;
  fps: number;
}

export interface CanvasCapture {
  /** Stream para MediaRecorder: video del lienzo + pistas de audio originales. */
  stream: MediaStream;
  width: number;
  height: number;
  fps: number;
  pause(): void;
  resume(): void;
  stop(): void;
}

type CanvasWithCapture = HTMLCanvasElement & { captureStream?: (frameRate?: number) => MediaStream };

/** `captureStream` existe en Safari/iOS, Chrome, Edge y Firefox modernos. */
export function isCanvasCaptureSupported(): boolean {
  return (
    typeof document !== 'undefined' &&
    typeof HTMLCanvasElement !== 'undefined' &&
    typeof (HTMLCanvasElement.prototype as CanvasWithCapture).captureStream === 'function'
  );
}

/**
 * Prepara el lienzo y devuelve el stream para MediaRecorder. Si algo falla, lanza un
 * error y libera lo que haya creado para que quien llama use la pista cruda de respaldo.
 */
export async function startCanvasCapture(o: CanvasCaptureOptions): Promise<CanvasCapture> {
  const videoTrack = o.stream.getVideoTracks()[0];
  if (!videoTrack) throw new Error('No hay una pista de video para grabar.');
  const fps = recordingFps(o.fps, videoTrack.getSettings().frameRate);

  let ownVideo: HTMLVideoElement | null = null;
  let video = o.preview && o.preview.readyState >= 2 && o.preview.videoWidth > 0 ? o.preview : null;
  if (!video) {
    ownVideo = await createHiddenVideo(o.stream);
    video = ownVideo;
  }
  const source = video;

  const cleanupSource = () => {
    if (ownVideo) {
      ownVideo.pause();
      ownVideo.srcObject = null;
      ownVideo.remove();
      ownVideo = null;
    }
  };

  let width = 0;
  let height = 0;
  let ctx: CanvasRenderingContext2D | null = null;
  let stream: MediaStream | null = null;
  let capturedTrack: (MediaStreamTrack & { requestFrame?: () => void }) | null = null;
  let manual = false;
  let nextDue = 0;
  const frameMs = 1000 / fps;
  let rafId = 0;
  let stopped = false;
  let paused = false;

  const draw = () => {
    if (stopped || !ctx) return;
    if (source.readyState >= 2 && source.videoWidth > 0) {
      try {
        ctx.drawImage(source, 0, 0, width, height);
      } catch {
        // Un cuadro fallido no debe detener la grabación; el siguiente lo sustituye.
      }
    }
  };

  // Con requestFrame (Chrome, Safari, Edge) los cuadros se piden a mano en un reloj de
  // 30/60 fps; si el navegador no lo trae, se dibuja cada rAF y captureStream(fps) muestrea.
  const loop = (now: number) => {
    if (stopped) return;
    if (manual) {
      if (nextDue === 0) nextDue = now;
      if (now >= nextDue - 1) {
        draw();
        capturedTrack?.requestFrame?.();
        nextDue += frameMs;
        // Si la pestaña se atascó mucho, no se acumulan cuadros atrasados de golpe.
        if (nextDue < now - frameMs) nextDue = now + frameMs;
      }
    } else {
      draw();
    }
    rafId = requestAnimationFrame(loop);
  };

  const stop = () => {
    if (stopped) return;
    stopped = true;
    paused = false;
    if (rafId) cancelAnimationFrame(rafId);
    rafId = 0;
    cleanupSource();
    if (stream) {
      for (const track of stream.getVideoTracks()) track.stop();
      stream = null;
    }
  };

  try {
    // H.264 con yuv420p necesita ancho y alto pares.
    const rawW = source.videoWidth || videoTrack.getSettings().width || o.width;
    const rawH = source.videoHeight || videoTrack.getSettings().height || o.height;
    width = Math.max(2, Math.floor(rawW / 2) * 2);
    height = Math.max(2, Math.floor(rawH / 2) * 2);

    const canvas = document.createElement('canvas') as CanvasWithCapture;
    canvas.width = width;
    canvas.height = height;
    ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('No se pudo preparar el lienzo de grabación.');

    // Primer cuadro antes de capturar: evita empezar con un fotograma negro.
    draw();
    // Con requestFrame (Chrome, Safari, Edge) los cuadros se piden a mano; con frameRate 0
    // el navegador solo entrega cuadros cuando se llama a requestFrame(). Si la pista no
    // trae requestFrame, se muestrea con captureStream(fps) mientras se dibuja cada rAF.
    let canvasStream = canvas.captureStream(0);
    let track = canvasStream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    manual = typeof track?.requestFrame === 'function';
    if (!manual) {
      track?.stop();
      canvasStream = canvas.captureStream(fps);
      track = canvasStream.getVideoTracks()[0] as (MediaStreamTrack & { requestFrame?: () => void }) | undefined;
    }
    if (!track) throw new Error('El navegador no creó la pista de video del lienzo.');
    capturedTrack = track;
    stream = new MediaStream([track, ...o.stream.getAudioTracks()]);

    rafId = requestAnimationFrame(loop);
  } catch (e) {
    stop();
    throw e instanceof Error ? e : new Error('No se pudo preparar la grabación.');
  }

  return {
    stream,
    width,
    height,
    fps,
    pause() {
      if (stopped || paused) return;
      paused = true;
      if (rafId) cancelAnimationFrame(rafId);
      rafId = 0;
      nextDue = 0;
    },
    resume() {
      if (stopped || !paused) return;
      paused = false;
      nextDue = 0;
      draw();
      rafId = requestAnimationFrame(loop);
    },
    stop,
  };
}
