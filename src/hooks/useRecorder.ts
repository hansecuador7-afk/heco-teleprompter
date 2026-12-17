import { useCallback, useEffect, useRef, useState } from 'react';
import { extensionFromMime, isRecorderSupported, type FormatOption } from '../lib/media';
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

  const finalize = useCallback(async (rec: MediaRecorder, opts: StartOptions, elapsed: number, frames: number) => {
    stopFramesRef.current?.();
    stopFramesRef.current = null;
    const mime = rec.mimeType || opts.format.mime;
    const blob = new Blob(chunksRef.current, { type: mime.split(';')[0] });
    chunksRef.current = [];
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

  const start = useCallback(
    (opts: StartOptions) => {
      if (!isRecorderSupported()) throw new Error('Este navegador no soporta la grabación de video.');
      if (stateRef.current !== 'idle') return;

      chunksRef.current = [];
      optsRef.current = opts;
      setError(null);

      let rec: MediaRecorder;
      try {
        rec = new MediaRecorder(opts.stream, {
          mimeType: opts.format.mime,
          videoBitsPerSecond: opts.videoBitrate,
          audioBitsPerSecond: 192_000,
        });
      } catch {
        // El navegador no acepta la tasa de bits o el formato exacto: se deja que elija.
        rec = new MediaRecorder(opts.stream);
      }

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onerror = () => {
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
    [elapsedNow, finalize, setRecState],
  );

  const pause = useCallback(() => {
    const rec = recRef.current;
    if (!rec || stateRef.current !== 'recording') return;
    rec.pause();
    accumRef.current = elapsedNow();
    setRecState('paused');
    setElapsedMs(accumRef.current);
  }, [elapsedNow, setRecState]);

  const resume = useCallback(() => {
    const rec = recRef.current;
    if (!rec || stateRef.current !== 'paused') return;
    rec.resume();
    segStartRef.current = performance.now();
    setRecState('recording');
  }, [setRecState]);

  const stop = useCallback(
    () =>
      new Promise<RecordingMeta>((resolve, reject) => {
        const rec = recRef.current;
        if (!rec || (stateRef.current !== 'recording' && stateRef.current !== 'paused')) {
          reject(new Error('No hay una grabación en curso.'));
          return;
        }
        resolveRef.current = resolve;
        rejectRef.current = reject;
        rec.stop();
      }),
    [],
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
    canPause: typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.prototype.pause === 'function',
    onAutoStopRef,
    setError,
  };
}
