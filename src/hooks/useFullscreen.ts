import { useCallback, useEffect, useState, type RefObject } from 'react';

/**
 * Pantalla completa nativa cuando el navegador la permite.
 * Si no (iPhone, algunos navegadores), usa un modo inmersivo con el mismo aspecto dentro de la página.
 */
export function useFullscreen(targetRef: RefObject<HTMLElement | null>) {
  const nativeSupported = typeof document !== 'undefined' && document.fullscreenEnabled === true;
  const [nativeActive, setNativeActive] = useState(false);
  const [immersive, setImmersive] = useState(false);

  useEffect(() => {
    const sync = () => setNativeActive(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('immersive', immersive);
    return () => document.documentElement.classList.remove('immersive');
  }, [immersive]);

  const toggle = useCallback(async () => {
    if (nativeSupported && targetRef.current) {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await targetRef.current.requestFullscreen();
        return;
      } catch {
        /* el navegador rechazó la petición: se usa el modo inmersivo */
      }
    }
    setImmersive((v) => !v);
  }, [nativeSupported, targetRef]);

  const exit = useCallback(async () => {
    if (document.fullscreenElement) await document.exitFullscreen().catch(() => undefined);
    setImmersive(false);
  }, []);

  return {
    active: nativeActive || immersive,
    mode: nativeSupported ? ('native' as const) : ('immersive' as const),
    toggle,
    exit,
  };
}
