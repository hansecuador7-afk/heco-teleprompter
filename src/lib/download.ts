/**
 * Descarga de archivos locales.
 *
 * Por qué se colgaba: al pulsar Descargar se volvía a leer el video completo desde
 * IndexedDB y se creaba otra copia en memoria; además el enlace no se insertaba en el
 * documento y se usaba un nombre con caracteres no válidos para archivos (como "/" y ":"),
 * y la URL se liberaba mientras el navegador aún podía estar escribiendo el archivo.
 *
 * Ahora se reutiliza la URL del reproductor cuando existe, se inserta el enlace en el DOM
 * y la URL se libera con margen suficiente. En iOS se ofrece la hoja de compartir
 * (Guardar video / Guardar en Archivos) cuando el navegador lo permite.
 */

export const REVOKE_DELAY_MS = 60_000;

export function isIOSDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (navigator.maxTouchPoints ?? 0) > 1);
}

/** Limpia un nombre para que sea válido en Windows, macOS, Android e iOS. */
export function sanitizeBaseName(name: string): string {
  const clean = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/^[\s.-]+|[\s.-]+$/g, '')
    .trim();
  const limited = clean.slice(0, 120).replace(/[\s.-]+$/g, '');
  return limited || 'grabacion';
}

/** Nombre final de archivo, por ejemplo `Grabación · 18-12-26, 14-30.mp4`. */
export function recordingFileName(name: string, ext: string): string {
  const cleanExt = ext.replace(/^\.+/, '').toLowerCase() || 'bin';
  return `${sanitizeBaseName(name)}.${cleanExt}`;
}

/** Dispara una descarga directa usando una URL ya creada. No libera la URL: eso es del dueño. */
export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
}

/**
 * Crea una URL temporal para un Blob, lanza la descarga y la libera tras un margen amplio.
 * Se usa para exportaciones pequeñas (por ejemplo, guiones en JSON) donde no hay URL previa.
 */
export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  triggerDownload(url, filename);
  if (typeof window !== 'undefined') window.setTimeout(() => URL.revokeObjectURL(url), REVOKE_DELAY_MS);
}

export type SaveResult = 'download' | 'share' | 'tab' | 'cancelled';

function isAbort(e: unknown): boolean {
  return typeof e === 'object' && e !== null && 'name' in e && (e as { name?: string }).name === 'AbortError';
}

async function shareFile(blob: Blob, filename: string): Promise<'share' | 'cancelled' | null> {
  try {
    if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') return null;
    if (typeof File === 'undefined') return null;
    const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
    if (!navigator.canShare({ files: [file] })) return null;
    await navigator.share({ files: [file], title: filename });
    return 'share';
  } catch (e) {
    return isAbort(e) ? 'cancelled' : null;
  }
}

/**
 * Guarda un Blob en el dispositivo.
 * - En iOS intenta primero la hoja de compartir con el archivo (Compartir → Guardar video/Archivos).
 * - En el resto de sistemas descarga directamente con el atributo `download`.
 * - Si `opts.url` ya existe (por ejemplo, la URL del reproductor) se reutiliza sin crear otra copia.
 */
export async function saveBlob(blob: Blob, filename: string, opts: { url?: string } = {}): Promise<SaveResult> {
  if (isIOSDevice()) {
    const shared = await shareFile(blob, filename);
    if (shared) return shared;
  }

  const existing = opts.url;
  let url = existing;
  let temporary = false;
  if (!url) {
    url = URL.createObjectURL(blob);
    temporary = true;
  }
  const scheduleRevoke = (delay: number) => {
    if (temporary && typeof window !== 'undefined') window.setTimeout(() => URL.revokeObjectURL(url as string), delay);
  };

  if (isIOSDevice()) {
    // iOS sin Web Share para archivos: abrir en una pestaña para usar Compartir → Guardar video.
    const win = typeof window !== 'undefined' ? window.open(url, '_blank') : null;
    if (win) {
      scheduleRevoke(REVOKE_DELAY_MS * 5);
      return 'tab';
    }
  }

  try {
    triggerDownload(url, filename);
  } catch (e) {
    if (temporary) URL.revokeObjectURL(url);
    throw e;
  }
  scheduleRevoke(REVOKE_DELAY_MS);
  return 'download';
}
