import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Motor de desplazamiento del teleprompter.
 * - Posición en píxeles guardada en una ref: cambiar la velocidad no reinicia la lectura.
 * - Se desplaza con transform (sin layout), en un bucle requestAnimationFrame.
 * - El delta de tiempo se limita para evitar saltos al volver de segundo plano.
 */

/** Convierte el valor de velocidad 1–100 en píxeles por segundo. */
export function speedToPxPerSecond(speed: number): number {
  return 8 + speed * 2.6;
}

export function useScroller(opts: { speed: number; readPosition: number }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  const offsetRef = useRef(0);
  const speedRef = useRef(opts.speed);
  const readRef = useRef(opts.readPosition);
  const playingRef = useRef(false);
  const delayRef = useRef(0);
  const frameRef = useRef(0);
  const lastTickRef = useRef(0);
  const lastUiRef = useRef(0);

  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  speedRef.current = opts.speed;
  readRef.current = opts.readPosition;

  const maxOffset = useCallback(() => textRef.current?.offsetHeight ?? 0, []);

  const render = useCallback(() => {
    const track = trackRef.current;
    const container = containerRef.current;
    if (!track || !container) return;
    const readLine = container.clientHeight * readRef.current;
    track.style.transform = `translate3d(0, ${readLine - offsetRef.current}px, 0)`;
  }, []);

  const publish = useCallback(() => {
    const max = maxOffset();
    setProgress(max > 0 ? Math.min(100, (offsetRef.current / max) * 100) : 0);
  }, [maxOffset]);

  const stop = useCallback(() => {
    playingRef.current = false;
    cancelAnimationFrame(frameRef.current);
    setPlaying(false);
    publish();
  }, [publish]);

  const loop = useCallback(
    function tick(now: number) {
      if (!playingRef.current) return;
      const dt = Math.min(0.1, (now - lastTickRef.current) / 1000);
      lastTickRef.current = now;

      if (delayRef.current > 0) {
        delayRef.current = Math.max(0, delayRef.current - dt * 1000);
      } else {
        const max = maxOffset();
        const next = Math.min(max, offsetRef.current + speedToPxPerSecond(speedRef.current) * dt);
        offsetRef.current = next;
        if (next >= max && max > 0) {
          render();
          stop();
          return;
        }
      }

      render();
      if (now - lastUiRef.current > 120) {
        lastUiRef.current = now;
        publish();
      }
      frameRef.current = requestAnimationFrame(tick);
    },
    [maxOffset, render, publish, stop],
  );

  const play = useCallback(
    (delayMs = 0) => {
      if (playingRef.current) return;
      if (maxOffset() > 0 && offsetRef.current >= maxOffset()) offsetRef.current = 0;
      delayRef.current = delayMs;
      playingRef.current = true;
      lastTickRef.current = performance.now();
      setPlaying(true);
      frameRef.current = requestAnimationFrame(loop);
    },
    [loop, maxOffset],
  );

  const pause = useCallback(() => {
    if (!playingRef.current) return;
    stop();
  }, [stop]);

  const toggle = useCallback(() => {
    if (playingRef.current) stop();
    else play(0);
  }, [play, stop]);

  const reset = useCallback(() => {
    stop();
    offsetRef.current = 0;
    delayRef.current = 0;
    render();
    publish();
  }, [publish, render, stop]);

  const jumpBy = useCallback(
    (px: number) => {
      offsetRef.current = Math.min(maxOffset(), Math.max(0, offsetRef.current + px));
      render();
      publish();
    },
    [maxOffset, publish, render],
  );

  const seek = useCallback(
    (fraction: number) => {
      offsetRef.current = maxOffset() * Math.min(1, Math.max(0, fraction));
      render();
      publish();
    },
    [maxOffset, publish, render],
  );

  useEffect(() => {
    render();
    const container = containerRef.current;
    if (!container) return;
    const ro = new ResizeObserver(() => {
      render();
      publish();
    });
    ro.observe(container);
    return () => ro.disconnect();
  }, [render, publish, opts.readPosition]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stop();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      cancelAnimationFrame(frameRef.current);
      playingRef.current = false;
    };
  }, [stop]);

  return {
    containerRef,
    trackRef,
    textRef,
    playing,
    progress,
    play,
    pause,
    toggle,
    reset,
    jumpBy,
    seek,
    render,
    offsetRef,
    maxOffset,
  };
}

export type Scroller = ReturnType<typeof useScroller>;
