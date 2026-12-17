import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { Dialog } from '../components/ui';
import { deleteRecording, getAllRecordingMeta, getRecordingBlob } from '../lib/db';
import { downloadBlob } from '../lib/download';
import { formatBytes, formatDate, formatDuration } from '../lib/text';
import { useToast } from '../state/ToastContext';
import type { RecordingMeta } from '../types';

export default function RecordingDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [meta, setMeta] = useState<RecordingMeta | null | undefined>(undefined);
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [confirm, setConfirm] = useState(false);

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

  const rows: [string, string][] = [
    ['Duración', formatDuration(meta.durationMs)],
    ['Resolución', `${meta.width}×${meta.height}`],
    ['FPS solicitados', String(meta.requestedFps)],
    ['FPS efectivos (medidos)', meta.effectiveFps ? String(meta.effectiveFps) : 'No disponible'],
    ['Formato', `${meta.extension.toUpperCase()} (${meta.mimeType.split(';')[0]})`],
    ['Tasa de bits solicitada', `${(meta.videoBitrate / 1_000_000).toFixed(1)} Mbps`],
    ['Tamaño', formatBytes(meta.size)],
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
          <dl>
            {rows.map(([k, v]) => (
              <div key={k} className="info-row">
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="review-actions">
            <button
              className="btn btn-primary"
              disabled={!blob}
              onClick={() => blob && downloadBlob(blob, `${meta.name}.${meta.extension}`)}
            >
              <Icon name="download" /> Descargar video
            </button>
            <button className="btn" onClick={() => navigate(meta.scriptId ? `/estudio?script=${meta.scriptId}` : '/estudio')}>
              <Icon name="video" /> Volver a grabar
            </button>
            <button className="btn btn-danger" onClick={() => setConfirm(true)}>
              <Icon name="trash" /> Eliminar video
            </button>
          </div>
          <p className="muted small">
            El video está guardado en este dispositivo. Si el navegador o el sistema interrumpen una grabación, solo se guarda lo capturado hasta ese momento.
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
