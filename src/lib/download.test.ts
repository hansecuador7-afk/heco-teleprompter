// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  REVOKE_DELAY_MS,
  downloadBlob,
  isIOSDevice,
  recordingFileName,
  sanitizeBaseName,
  saveBlob,
  triggerDownload,
} from './download';

const originalCreate = URL.createObjectURL;
const originalRevoke = URL.revokeObjectURL;

function setUA(ua: string) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
}

function setExtraNavigator(props: Record<string, unknown>) {
  for (const [k, v] of Object.entries(props)) {
    Object.defineProperty(window.navigator, k, { value: v, configurable: true });
  }
}

describe('nombres de archivo', () => {
  it('quita caracteres no válidos de sistemas de archivos', () => {
    expect(sanitizeBaseName('Guion · 18/12/26, 14:30')).toBe('Guion · 18-12-26, 14-30');
    expect(sanitizeBaseName('a\\b:c*d?e"f<g>h|i')).toBe('a-b-c-d-e-f-g-h-i');
    expect(sanitizeBaseName('  nombre   con   espacios  ')).toBe('nombre con espacios');
  });

  it('conserva acentos y usa un nombre de reserva si todo queda vacío', () => {
    expect(sanitizeBaseName('Presentación año nuevo')).toBe('Presentación año nuevo');
    expect(sanitizeBaseName('///:::***')).toBe('grabacion');
    expect(sanitizeBaseName('')).toBe('grabacion');
  });

  it('limita nombres muy largos sin dejar puntos ni espacios al final', () => {
    const long = sanitizeBaseName(`${'a'.repeat(130)}....`);
    expect(long.length).toBeLessThanOrEqual(120);
    expect(long.endsWith('.')).toBe(false);
  });

  it('añade la extensión correcta en minúsculas', () => {
    expect(recordingFileName('Clase 1 · 18/12/26', 'WEBM')).toBe('Clase 1 · 18-12-26.webm');
    expect(recordingFileName('Clase 1', '.MP4')).toBe('Clase 1.mp4');
    expect(recordingFileName('', 'wav')).toBe('grabacion.wav');
  });
});

describe('descarga de archivos', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:http://localhost/creado');
    URL.revokeObjectURL = vi.fn();
    setUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0 Safari/537.36');
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    Reflect.deleteProperty(window.navigator, 'userAgent');
    Reflect.deleteProperty(window.navigator, 'share');
    Reflect.deleteProperty(window.navigator, 'canShare');
  });

  it('inserta el enlace en el documento, hace clic y lo quita', () => {
    let inDocument = false;
    let attrs: { href: string; download: string } | null = null;
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      inDocument = document.body.contains(this);
      attrs = { href: this.getAttribute('href') ?? '', download: this.getAttribute('download') ?? '' };
    });

    triggerDownload('blob:http://localhost/video', 'Grabación · 18-12-26, 14-30.webm');

    expect(inDocument).toBe(true);
    expect(attrs).toEqual({ href: 'blob:http://localhost/video', download: 'Grabación · 18-12-26, 14-30.webm' });
    expect(document.querySelectorAll('a[download]').length).toBe(0);
    // triggerDownload no es dueña de la URL: no la libera.
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('downloadBlob crea la URL, descarga y la libera pasado el margen', () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    downloadBlob(new Blob(['hola'], { type: 'text/plain' }), 'guiones.json');

    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(click).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_DELAY_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/creado');
  });

  it('saveBlob reutiliza la URL existente sin crear ni liberar otra copia', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const res = await saveBlob(new Blob(['video']), 'clip.webm', { url: 'blob:http://localhost/reproductor' });

    expect(res).toBe('download');
    expect(URL.createObjectURL).not.toHaveBeenCalled();
    expect(click).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REVOKE_DELAY_MS * 2);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  });

  it('saveBlob sin URL previa descarga directamente y libera la URL más tarde', async () => {
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    const res = await saveBlob(new Blob(['video']), 'clip.webm');

    expect(res).toBe('download');
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(REVOKE_DELAY_MS);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/creado');
  });

  it('en iOS usa la hoja de compartir con el archivo cuando está disponible', async () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1');
    const share = vi.fn(async () => undefined);
    const canShare = vi.fn(() => true);
    setExtraNavigator({ share, canShare });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const res = await saveBlob(new Blob(['video'], { type: 'video/mp4' }), 'clip.mp4');

    expect(res).toBe('share');
    expect(canShare).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
    const arg = (share.mock.calls[0] as unknown[])[0] as { files: File[]; title: string };
    expect(arg.files[0].name).toBe('clip.mp4');
    expect(arg.files[0].type).toBe('video/mp4');
    expect(click).not.toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it('en iOS si se cancela el compartir no descarga ni muestra error', async () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1');
    const abort = Object.assign(new Error('cancelado'), { name: 'AbortError' });
    setExtraNavigator({ share: vi.fn(async () => Promise.reject(abort)), canShare: vi.fn(() => true) });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const res = await saveBlob(new Blob(['video']), 'clip.mp4');

    expect(res).toBe('cancelled');
    expect(click).not.toHaveBeenCalled();
  });

  it('en iOS sin Web Share abre el video en otra pestaña', async () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1');
    const open = vi.spyOn(window, 'open').mockReturnValue({} as Window);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);

    const res = await saveBlob(new Blob(['video']), 'clip.mp4');

    expect(res).toBe('tab');
    expect(open).toHaveBeenCalledWith('blob:http://localhost/creado', '_blank');
    expect(click).not.toHaveBeenCalled();
    vi.advanceTimersByTime(REVOKE_DELAY_MS * 5);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:http://localhost/creado');
  });

  it('detecta iPhone, iPad y iPadOS de escritorio, pero no Windows ni Mac de escritorio', () => {
    setUA('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15');
    expect(isIOSDevice()).toBe(true);
    setUA('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15');
    expect(isIOSDevice()).toBe(false);
    Object.defineProperty(window.navigator, 'maxTouchPoints', { value: 5, configurable: true });
    expect(isIOSDevice()).toBe(true);
    Reflect.deleteProperty(window.navigator, 'maxTouchPoints');
    setUA('Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0');
    expect(isIOSDevice()).toBe(false);
  });
});
