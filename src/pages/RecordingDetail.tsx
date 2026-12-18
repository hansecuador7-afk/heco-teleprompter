import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { Dialog } from '../components/ui';
import { deleteRecording, getAllRecordingMeta, getRecordingBlob } from '../lib/db';
import { useWakeLock } from '../hooks/useWakeLock';
import { isIOSDevice, recordingFileName, saveBlob, triggerDownload } from '../lib/download';
import {
  buildExportOptions,
  convertVideo,
  estimateWavBytes,
  extractAudioWav,
  getExportCapabilities,
  isAbortError,
  type ExportFormat,
  type ExportOption,
} from '../lib/convert';
import { formatBytes, formatDate, formatDuration } from '../lib/text';
import { useToast } from '../state/ToastContext';
import type { RecordingMeta } from '../types';

type ConvertedFormat = Exclude<ExportFormat, 'original'>;

interface ConvertedFile {
  format: ConvertedFormat;
  blob: Blob;
  url: string;
  filename: string;
  size: number;
}

export default function RecordingDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [meta, setMeta] = useState<RecordingMeta | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState<'original' | ConvertedFormat | null>(null);
  const [progress, setProgress] = useState<{ format: ConvertedFormat; ratio: number } | null>(null);
  const [result, setResult] = useState<ConvertedFile | null>(null);
  const [convertError, setConvertError] = useState<string | null>(null);

  // Evita que la pantalla se apague mientras se convierte un video en tiempo real.
  useWakeLock(busy !== null);

  const abortRef = useRef<AbortController | null>(null);
  const resultRef = useRef<ConvertedFile | null>(null);
  useEffect(() => {
    resultRef.current = result;
  }, [result]);

  // Al salir de la pantalla se cancela cualquier conversión en curso y se liberan las URLs temporales.
  useEffect(
    () => () => {
      abortRef.current?.abort();
      if (resultRef.current) URL.revokeObjectURL(resultRef.current.url);
    },
    [],
  );

  useEffect(() => {
    let objectUrl: string | null = null;
    let alive = true;
    (async () => {
      const all = await getAllRecordingMeta();
      const found = all.find((r) => r.id === id) ?? null;
      if (!alive) return;
      setMeta(found);
      if (!found) return;
      const data = await getRecordingBlob(found.id);
      if (!alive) return;
      if (!data) {
        toast.show('El archivo de esta grabación no está disponible.', 'error');
        return;
      }
      setBlob(data);
      objectUrl = URL.createObjectURL(data);
      setUrl(objectUrl);
    })().catch((e: unknown) => {
      toast.show(e instanceof Error ? e.message : 'No se pudo abrir la grabación.', 'error');
      setMeta(null);
    });
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [id, toast]);

  if (meta === undefined) return <div className="page muted">Cargando grabación…</div>;
  if (meta === null) {
    return (
      <div className="page">
        <div className="card error-card">
          <h2>Grabación no encontrada</h2>
          <Link to="/grabaciones" className="btn btn-primary">
            Volver a grabaciones
          </Link>
        </div>
      </div>
    );
  }

  const ios = isIOSDevice();
  const exportOptions = buildExportOptions(meta.extension, getExportCapabilities());

  async function remove() {
    if (!meta) return;
    try {
      await deleteRecording(meta.id);
      toast.show('Grabación eliminada.', 'success');
      navigate('/grabaciones');
    } catch {
      toast.show('No se pudo eliminar la grabación.', 'error');
    }
  }

  async function saveOriginal() {
    if (!meta || !blob || busy) return;
    setBusy('original');
    try {
      const how = await saveBlob(blob, recordingFileName(meta.name, meta.extension), { url: url ?? undefined });
      if (how === 'tab') toast.show('El video se abrió en otra pestaña. Usa Compartir → Guardar video.', 'info');
    } catch {
      toast.show('No se pudo descargar el video. Inténtalo de nuevo.', 'error');
    } finally {
      setBusy(null);
    }
  }

  function discardResult() {
    if (result) URL.revokeObjectURL(result.url);
    setResult(null);
  }

  async function beginExport(opt: ExportOption) {
    if (!meta || !blob || busy) return;
    if (opt.kind === 'direct') {
      await saveOriginal();
      return;
    }

    if (result) {
      URL.revokeObjectURL(result.url);
      setResult(null);
    }
    const format = opt.format as ConvertedFormat;
    setConvertError(null);
    setBusy(format);
    setProgress({ format, ratio: 0 });

    const ac = new AbortController();
    abortRef.current = ac;
    const onProgress = (ratio: number) => {
      if (!ac.signal.aborted) setProgress({ format, ratio: Math.max(0, Math.min(1, ratio)) });
    };

    try {
      let outBlob: Blob;
      let ext: 'mp4' | 'webm' | 'wav';
      if (opt.kind === 'audio') {
        outBlob = await extractAudioWav(blob, { signal: ac.signal, onProgress });
        ext = 'wav';
      } else {
        ext = opt.ext === 'webm' ? 'webm' : 'mp4';
        outBlob = await convertVideo(blob, {
          target: ext,
          durationMs: meta.durationMs,
          videoBitrate: meta.videoBitrate,
          signal: ac.signal,
          onProgress,
        });
      }
      if (ac.signal.aborted) return;

      const filename = recordingFileName(meta.name, ext);
      const outUrl = URL.createObjectURL(outBlob);
      setResult({ format, blob: outBlob, url: outUrl, filename, size: outBlob.size });

      // En escritorio y Android la descarga empieza sola; en iOS se guarda desde el botón (hoja de compartir).
      let started = false;
      if (!ios) {
        try {
          triggerDownload(outUrl, filename);
          started = true;
        } catch {
          started = false;
        }
      }
      toast.show(
        started
          ? `Conversión lista (${formatBytes(outBlob.size)}). Descarga iniciada.`
          : 'Conversión lista. Pulsa “Guardar / Compartir” para descargarla.',
        'success',
      );
    } catch (e) {
      if (isAbortError(e)) {
        toast.show('Conversión cancelada.', 'info');
      } else {
        setConvertError(e instanceof Error ? e.message : 'No se pudo convertir la grabación.');
      }
    } finally {
      if (abortRef.current === ac) abortRef.current = null;
      setProgress(null);
      setBusy(null);
    }
  }

  async function saveResult() {
    if (!result || busy) return;
    setBusy(result.format);
    try {
      const how = await saveBlob(result.blob, result.filename, { url: result.url });
      if (how === 'tab') toast.show('El video se abrió en otra pestaña. Usa Compartir → Guardar video.', 'info');
    } catch {
      toast.show('No se pudo guardar el archivo. Inténtalo de nuevo.', 'error');
    } finally {
      setBusy(null);
    }
  }

  function cancelExport() {
    abortRef.current?.abort();
  }

  const rows: [string, string][] = [
    ['Duración', formatDuration(meta.durationMs)],
    ['Resolución', `${meta.width}×${meta.height}`],
    ['FPS solicitados', String(meta.requestedFps)],
    ['FPS efectivos (medidos)', meta.effectiveFps ? String(meta.effectiveFps) : 'No disponible'],
    ['Formato original', `${meta.extension.toUpperCase()} (${meta.mimeType.split(';')[0]})`],
    ['Tasa de bits solicitada', `${(meta.videoBitrate / 1_000_000).toFixed(1)} Mbps`],
    ['Tamaño original', formatBytes(meta.size)],
    ['Fecha de grabación', formatDate(meta.createdAt)],
    ...(meta.scriptTitle ? [['Guion', meta.scriptTitle] as [string, string]] : []),
  ];

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <Link to="/grabaciones" className="btn btn-ghost btn-sm">
            <Icon name="back" size={16} /> Mis grabaciones
          </Link>
          <h1>{meta.name}</h1>
        </div>
      </header>

      <div className="review">
        <div className="review-video card">
          {url ? (
            <video src={url} controls playsInline preload="metadata" className="player" />
          ) : (
            <p className="muted">Cargando video…</p>
          )}
        </div>

        <aside className="card review-info">
          <section className="export-box" aria-label="Descargar grabación">
            <h2>Descargar</h2>
            <ul className="export-list">
              {exportOptions.map((opt) => {
                const working = busy === opt.format;
                const isProgress = working && progress?.format === opt.format;
                const pct = isProgress && progress ? Math.round(progress.ratio * 100) : 0;
                const hint =
                  opt.kind === 'direct'
                    ? formatBytes(meta.size)
                    : opt.kind === 'audio'
                      ? `~${formatBytes(estimateWavBytes(meta.durationMs))}`
                      : `~${formatDuration(meta.durationMs)}`;
                return (
                  <li key={opt.format} className={`export-option ${opt.original ? 'is-original' : ''}`}>
                    <div className="export-option-head">
                      <strong>{opt.title}</strong>
                      <span className="badge">{hint}</span>
                    </div>
                    <p className="muted small">{opt.description}</p>
                    {opt.kind === 'video' && (
                      <p className="muted small">Se convierte en tiempo real: tarda aproximadamente lo que dura el video.</p>
                    )}
                    <button
                      className={`btn ${opt.original ? 'btn-primary' : ''}`}
                      disabled={!blob || busy !== null}
                      onClick={() => void beginExport(opt)}
                    >
                      {opt.kind === 'direct' ? (
                        <>
                          <Icon name="download" size={18} /> {working ? 'Preparando…' : `Descargar ${opt.ext.toUpperCase()}`}
                        </>
                      ) : opt.kind === 'video' ? (
                        <>{working ? 'Convirtiendo…' : `Convertir a ${opt.ext === 'webm' ? 'WebM' : 'MP4'}`}</>
                      ) : (
                        <>{working ? 'Extrayendo…' : 'Extraer audio WAV'}</>
                      )}
                    </button>
                    {isProgress && opt.kind === 'video' && (
                      <div className="export-progress" role="status" aria-live="polite">
                        <div className="progress-row">
                          <div
                            className="progress static"
                            role="progressbar"
                            aria-label={`Progreso de conversión a ${opt.ext.toUpperCase()}`}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={pct}
                          >
                            <span style={{ width: `${Math.max(3, pct)}%` }} />
                          </div>
                          <span className="progress-text">{pct}%</span>
                        </div>
                        <p className="muted small">
                          Se está reconvirtiendo en tiempo real en este dispositivo. No cierres esta pantalla.
                        </p>
                        <button className="btn btn-sm" onClick={cancelExport}>
                          Cancelar conversión
                        </button>
                      </div>
                    )}
                    {isProgress && opt.kind === 'audio' && (
                      <div className="export-progress" role="status" aria-live="polite">
                        <p className="muted small">Extrayendo la pista de audio en este dispositivo…</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>

            {result && (
              <div className="export-result" role="status">
                <div className="export-result-head">
                  <span className="export-result-icon">
                    <Icon name="check" size={16} />
                  </span>
                  <div>
                    <strong>{result.filename}</strong>
                    <p className="muted small">
                      {result.format.toUpperCase()} · {formatBytes(result.size)} · listo para guardar
                    </p>
                  </div>
                </div>
                <div className="row-center">
                  <button className="btn btn-primary btn-sm" onClick={() => void saveResult()} disabled={busy !== null}>
                    <Icon name="download" size={16} /> {ios ? 'Guardar / Compartir' : 'Descargar de nuevo'}
                  </button>
                  <button className="btn btn-ghost btn-sm" onClick={discardResult} disabled={busy !== null}>
                    Descartar
                  </button>
                </div>
              </div>
            )}
            {convertError && (
              <p className="error-text small" role="alert">
                {convertError}
              </p>
            )}
          </section>

          <div className="review-actions">
            <button
              className="btn"
              disabled={busy !== null}
              onClick={() => navigate(meta.scriptId ? `/estudio?script=${meta.scriptId}` : '/estudio')}
            >
              <Icon name="video" /> Volver a grabar
            </button>
            <button className="btn btn-danger" disabled={busy !== null} onClick={() => setConfirm(true)}>
              <Icon name="trash" /> Eliminar video
            </button>
          </div>

          <dl>
            {rows.map(([k, v]) => (
              <div key={k} className="info-row">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>

          <p className="muted small">
            Los videos se guardan y se convierten en este dispositivo; nada se sube a un servidor. Si el navegador o el sistema
            interrumpen una grabación, solo se guarda lo capturado hasta ese momento.
          </p>
        </aside>
      </div>

      {confirm && (
        <Dialog
          title="Eliminar grabación"
          onClose={() => setConfirm(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirm(false)}>
                Cancelar
              </button>
              <button className="btn btn-danger" onClick={remove}>
                Eliminar
              </button>
            </>
          }
        >
          <p>Se borrará el video de este dispositivo. Esta acción no se puede deshacer.</p>
        </Dialog>
      )}
    </div>
  );
}
