import { useCallback, useEffect, useRef, useState } from 'react';
import { extensionFromMime, isRecorderSupported, type FormatOption } from '../lib/media';
import { isCanvasCaptureSupported, startCanvasCapture, type CanvasCapture } from '../lib/canvasRecorder';
import { isWebCodecsRecordingSupported, startWebCodecsRecording, type WebCodecsRecorder } from '../lib/webcodecsRecorder';
import { saveRecording } from '../lib/db';
import { newId } from '../lib/text';
import type { RecordingMeta } from '../types';

export type RecorderState = 'idle' | 'recording' | 'paused' | 'saving';

export interface StartOptions {
  stream: MediaStream;
  preview: HTMLVideoElement | null;
  format: FormatOption;
  videoBitrate: number;
  requestedFps: number;
  width: number;
  height: number;
  scriptId?: string;
  scriptTitle?: string;
}

type VideoFrameCapable = HTMLVideoElement & {
  requestVideoFrameCallback: (cb: () => void) => number;
  cancelVideoFrameCallback: (id: number) => void;
};

/** Cuenta los fotogramas que el elemento de vista previa presenta, para medir los FPS reales. */
function countFrames(video: HTMLVideoElement, onFrame: () => void): () => void {
  const v = video as VideoFrameCapable;
  if (typeof v.requestVideoFrameCallback !== 'function') return () => undefined;
  let alive = true;
  let id = 0;
  const cb = () => {
    if (!alive) return;
    onFrame();
    id = v.requestVideoFrameCallback(cb);
  };
  id = v.requestVideoFrameCallback(cb);
  return () => {
    alive = false;
    v.cancelVideoFrameCallback(id);
  };
}

/**
 * Grabador con MediaRecorder. Graba exclusivamente el stream de cámara y micrófono,
 * sin canvas, sin filtros y sin superposición de texto.
 */
export function useRecorder() {
  const [state, setState] = useState<RecorderState>('idle');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const stateRef = useRef<RecorderState>('idle');
  const recRef = useRef<MediaRecorder | null>(null);
  const wcRef = useRef<WebCodecsRecorder | null>(null);
  const canvasRef = useRef<CanvasCapture | null>(null);
  const startingRef = useRef(false);
  const chunksRef = useRef<Blob[]>([]);
  const optsRef = useRef<StartOptions | null>(null);
  const accumRef = useRef(0);
  const segStartRef = useRef(0);
  const framesRef = useRef(0);
  const stopFramesRef = useRef<(() => void) | null>(null);
  const resolveRef = useRef<((m: RecordingMeta) => void) | null>(null);
  const rejectRef = useRef<((e: Error) => void) | null>(null);
  const onAutoStopRef = useRef<((m: RecordingMeta) => void) | null>(null);

  const setRecState = useCallback((s: RecorderState) => {
    stateRef.current = s;
    setState(s);
  }, []);

  const elapsedNow = useCallback(
    () => accumRef.current + (stateRef.current === 'recording' ? performance.now() - segStartRef.current : 0),
    [],
  );

  useEffect(() => {
    if (state !== 'recording' && state !== 'paused') return;
    const id = window.setInterval(() => setElapsedMs(elapsedNow()), 250);
    return () => window.clearInterval(id);
  }, [state, elapsedNow]);

  /** Guarda el video en IndexedDB con sus metadatos. */
  const persist = useCallback(async (blob: Blob, mime: string, opts: StartOptions, elapsed: number, frames: number) => {
    stopFramesRef.current?.();
    stopFramesRef.current = null;
    if (blob.size === 0) throw new Error('La grabación no contiene datos.');
    const ext = extensionFromMime(mime);
    const durationMs = Math.round(elapsed);
    const seconds = elapsed / 1000;
    const meta: RecordingMeta = {
      id: newId('rec'),
      name: `${opts.scriptTitle ?? 'Grabación'} · ${new Date().toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' })}`,
      scriptId: opts.scriptId,
      scriptTitle: opts.scriptTitle,
      createdAt: Date.now(),
      durationMs,
      width: opts.width,
      height: opts.height,
      requestedFps: opts.requestedFps,
      effectiveFps: seconds >= 1 && frames > 0 ? Math.round((frames / seconds) * 10) / 10 : null,
      videoBitrate: opts.videoBitrate,
      mimeType: mime,
      extension: ext,
      size: blob.size,
    };
    await saveRecording(meta, blob);
    return meta;
  }, []);

  const finalize = useCallback(async (rec: MediaRecorder, opts: StartOptions, elapsed: number, frames: number) => {
    const mime = rec.mimeType || opts.format.mime;
    const blob = new Blob(chunksRef.current, { type: mime.split(';')[0] });
    chunksRef.current = [];
    return persist(blob, mime, opts, elapsed, frames);
  }, [persist]);

  const start = useCallback(
    async (opts: StartOptions) => {
      if (stateRef.current !== 'idle' || startingRef.current) return;
      if (!isWebCodecsRecordingSupported() && !isRecorderSupported()) {
        throw new Error('Este navegador no soporta la grabación de video.');
      }

      startingRef.current = true;
      chunksRef.current = [];
      optsRef.current = opts;
      setError(null);

      // MP4 se graba con WebCodecs (H.264/AAC) para obtener cuadros a intervalo fijo,
      // duración real e índice al inicio: así los editores no se traban.
      let wc: WebCodecsRecorder | null = null;
      if (opts.format.ext === 'mp4' && isWebCodecsRecordingSupported()) {
        try {
          wc = await startWebCodecsRecording({
            stream: opts.stream,
            preview: opts.preview,
            width: opts.width,
            height: opts.height,
            fps: opts.requestedFps,
            videoBitrate: opts.videoBitrate,
          });
        } catch (e) {
          if (!isRecorderSupported()) {
            startingRef.current = false;
            optsRef.current = null;
            throw e instanceof Error ? e : new Error('No se pudo iniciar la grabación.');
          }
          wc = null;
        }
      } else if (!isRecorderSupported()) {
        startingRef.current = false;
        optsRef.current = null;
        throw new Error('Este navegador no soporta la grabación de video.');
      }

      if (wc) {
        wcRef.current = wc;
        startingRef.current = false;
        framesRef.current = 0;
        accumRef.current = 0;
        segStartRef.current = performance.now();
        if (opts.preview) {
          stopFramesRef.current = countFrames(opts.preview, () => {
            if (stateRef.current === 'recording') framesRef.current++;
          });
        }
        setElapsedMs(0);
        setRecState('recording');
        return;
      }

      // Respaldo MP4 sin WebCodecs (Safari/iPhone/iPad): se dibuja la cámara en un lienzo
      // y se graba el lienzo a ritmo fijo con MediaRecorder, para evitar saltos y giros.
      let recordingStream = opts.stream;
      let canvasCapture: CanvasCapture | null = null;
      if (opts.format.ext === 'mp4' && isCanvasCaptureSupported()) {
        try {
          canvasCapture = await startCanvasCapture({
            stream: opts.stream,
            preview: opts.preview,
            width: opts.width,
            height: opts.height,
            fps: opts.requestedFps,
          });
          recordingStream = canvasCapture.stream;
          optsRef.current = { ...opts, width: canvasCapture.width, height: canvasCapture.height };
        } catch {
          canvasCapture = null;
          recordingStream = opts.stream;
        }
      }

      let rec: MediaRecorder;
      try {
        rec = new MediaRecorder(recordingStream, {
          mimeType: opts.format.mime,
          videoBitsPerSecond: opts.videoBitrate,
          audioBitsPerSecond: 192_000,
        });
      } catch {
        // El navegador no acepta la tasa de bits o el formato exacto: se deja que elija.
        try {
          rec = new MediaRecorder(recordingStream);
        } catch (e) {
          canvasCapture?.stop();
          startingRef.current = false;
          optsRef.current = null;
          throw e instanceof Error ? e : new Error('No se pudo iniciar la grabación.');
        }
      }
      canvasRef.current = canvasCapture;

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onerror = () => {
        canvasRef.current?.stop();
        canvasRef.current = null;
        setError('El grabador se detuvo por un error del navegador.');
      };
      rec.onstop = () => {
        const current = optsRef.current;
        const elapsed = elapsedNow();
        const frames = framesRef.current;
        const resolve = resolveRef.current;
        const reject = rejectRef.current;
        resolveRef.current = null;
        rejectRef.current = null;
        recRef.current = null;
        canvasRef.current?.stop();
        canvasRef.current = null;
        setRecState('saving');
        if (!current) {
          setRecState('idle');
          return;
        }
        finalize(rec, current, elapsed, frames).then(
          (meta) => {
            optsRef.current = null;
            setRecState('idle');
            setElapsedMs(0);
            if (resolve) resolve(meta);
            else {
              setError('La grabación se detuvo inesperadamente. Se guardó lo capturado hasta ese momento.');
              onAutoStopRef.current?.(meta);
            }
          },
          (err: unknown) => {
            optsRef.current = null;
            setRecState('idle');
            const e = err instanceof Error ? err : new Error('No se pudo guardar la grabación.');
            if (reject) reject(e);
            else setError(e.message);
          },
        );
      };

      recRef.current = rec;
      startingRef.current = false;
      framesRef.current = 0;
      accumRef.current = 0;
      segStartRef.current = performance.now();
      rec.start(1000);
      if (opts.preview) {
        stopFramesRef.current = countFrames(opts.preview, () => {
          if (stateRef.current === 'recording') framesRef.current++;
        });
      }
      setElapsedMs(0);
      setRecState('recording');
    },
    [elapsedNow, finalize, setRecState, persist],
  );

  const pause = useCallback(() => {
    if (stateRef.current !== 'recording') return;
    const wc = wcRef.current;
    const rec = recRef.current;
    if (!wc && !rec) return;
    if (wc) wc.pause();
    else {
      rec!.pause();
      canvasRef.current?.pause();
    }
    accumRef.current = elapsedNow();
    setRecState('paused');
    setElapsedMs(accumRef.current);
  }, [elapsedNow, setRecState]);

  const resume = useCallback(() => {
    if (stateRef.current !== 'paused') return;
    const wc = wcRef.current;
    const rec = recRef.current;
    if (!wc && !rec) return;
    if (wc) wc.resume();
    else {
      rec!.resume();
      canvasRef.current?.resume();
    }
    segStartRef.current = performance.now();
    setRecState('recording');
  }, [setRecState]);

  const stop = useCallback(
    () =>
      new Promise<RecordingMeta>((resolve, reject) => {
        if (stateRef.current !== 'recording' && stateRef.current !== 'paused') {
          reject(new Error('No hay una grabación en curso.'));
          return;
        }

        const wc = wcRef.current;
        if (wc) {
          const current = optsRef.current;
          const elapsed = elapsedNow();
          const frames = framesRef.current;
          wcRef.current = null;
          optsRef.current = null;
          if (!current) {
            reject(new Error('No hay una grabación en curso.'));
            return;
          }
          stopFramesRef.current?.();
          stopFramesRef.current = null;
          setRecState('saving');
          wc.stop()
            .then((res) => persist(res.blob, res.mime, current, elapsed, frames))
            .then(
              (meta) => {
                setRecState('idle');
                setElapsedMs(0);
                resolve(meta);
              },
              (err: unknown) => {
                setRecState('idle');
                reject(err instanceof Error ? err : new Error('No se pudo guardar la grabación.'));
              },
            );
          return;
        }

        const rec = recRef.current;
        if (!rec) {
          reject(new Error('No hay una grabación en curso.'));
          return;
        }
        resolveRef.current = resolve;
        rejectRef.current = reject;
        rec.stop();
      }),
    [elapsedNow, persist, setRecState],
  );

  /** Detiene y guarda la grabación si la pantalla se cierra mientras se graba. */
  const stopRef = useRef(stop);
  stopRef.current = stop;
  useEffect(
    () => () => {
      if (stateRef.current === 'recording' || stateRef.current === 'paused') {
        stopRef.current().catch(() => undefined);
      }
    },
    [],
  );

  return {
    state,
    elapsedMs,
    error,
    start,
    pause,
    resume,
    stop,
    canPause:
      (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.prototype.pause === 'function') ||
      isWebCodecsRecordingSupported(),
    onAutoStopRef,
    setError,
  };
}
