/** Detección de plataforma y capacidades del navegador. */

export function isIOS(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export interface Capabilities {
  label: string;
  ok: boolean;
  detail?: string;
}

export function detectCapabilities(): Capabilities[] {
  const hasRecorder = typeof MediaRecorder !== 'undefined';
  const canPause = hasRecorder && typeof MediaRecorder.prototype.pause === 'function';
  return [
    { label: 'Acceso a cámara y micrófono', ok: !!navigator.mediaDevices?.getUserMedia },
    { label: 'Grabación (MediaRecorder)', ok: hasRecorder },
    { label: 'Pausar y reanudar grabación', ok: canPause },
    { label: 'Almacenamiento local (IndexedDB)', ok: typeof indexedDB !== 'undefined' },
    { label: 'Pantalla completa nativa', ok: !!document.fullscreenEnabled, detail: isIOS() ? 'En iPhone/iPad se usa modo inmersivo.' : undefined },
    { label: 'Mantener pantalla encendida', ok: 'wakeLock' in navigator },
    { label: 'Instalable como aplicación (PWA)', ok: 'serviceWorker' in navigator },
    { label: 'Requests de video con requestVideoFrameCallback', ok: 'requestVideoFrameCallback' in HTMLVideoElement.prototype },
  ];
}
