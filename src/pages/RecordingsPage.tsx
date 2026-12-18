import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { Dialog, Empty } from '../components/ui';
import { deleteRecording, getAllRecordingMeta, getRecordingBlob, getStorageEstimate } from '../lib/db';
import { recordingFileName, saveBlob } from '../lib/download';
import { formatBytes, formatDate, formatDuration } from '../lib/text';
import { useToast } from '../state/ToastContext';
import type { RecordingMeta } from '../types';

export default function RecordingsPage() {
  const toast = useToast();
  const [items, setItems] = useState<RecordingMeta[] | null>(null);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [deleting, setDeleting] = useState<RecordingMeta | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const list = await getAllRecordingMeta();
      setItems(list.sort((a, b) => b.createdAt - a.createdAt));
      setStorage(await getStorageEstimate());
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'No se pudieron leer las grabaciones.', 'error');
      setItems([]);
    }
  }, [toast]);

  useEffect(() => {
    void load();
  }, [load]);

  async function download(r: RecordingMeta) {
    if (downloadingId) return;
    setDownloadingId(r.id);
    try {
      const blob = await getRecordingBlob(r.id);
      if (!blob) {
        toast.show('El archivo de esta grabación ya no está disponible.', 'error');
        return;
      }
      const how = await saveBlob(blob, recordingFileName(r.name, r.extension));
      if (how === 'tab') toast.show('El video se abrió en otra pestaña. Usa Compartir → Guardar video.', 'info');
    } catch {
      toast.show('No se pudo descargar la grabación. Inténtalo de nuevo.', 'error');
    } finally {
      setDownloadingId(null);
    }
  }

  async function confirmDelete() {
    if (!deleting) return;
    try {
      await deleteRecording(deleting.id);
      toast.show('Grabación eliminada.', 'success');
      setItems((list) => (list ?? []).filter((x) => x.id !== deleting.id));
    } catch {
      toast.show('No se pudo eliminar la grabación.', 'error');
    }
    setDeleting(null);
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Mis grabaciones</h1>
          <p className="muted">
            Los videos se guardan solo en este dispositivo y nunca se suben a ningún servidor. Ábrelos con “Ver” para
            descargarlos también en MP4, WebM o solo audio WAV.
            {storage && storage.quota > 0 && ` Espacio del navegador usado: ${formatBytes(storage.usage)} de ${formatBytes(storage.quota)}.`}
          </p>
        </div>
        <Link to="/estudio" className="btn btn-primary">
          <Icon name="video" /> Ir al estudio
        </Link>
      </header>

      {items === null ? (
        <p className="muted">Cargando…</p>
      ) : items.length === 0 ? (
        <Empty icon="film" title="Aún no hay grabaciones">
          Graba desde el Estudio y tu video aparecerá aquí para revisarlo y descargarlo.
        </Empty>
      ) : (
        <ul className="rec-list">
          {items.map((r) => (
            <li key={r.id} className="card rec-item">
              <div className="rec-main">
                <Link to={`/grabaciones/${r.id}`} className="script-title">
                  {r.name}
                </Link>
                <p className="muted small">
                  {formatDate(r.createdAt)} · {formatDuration(r.durationMs)} · {r.width}×{r.height} · {r.requestedFps} fps
                  {r.effectiveFps ? ` (medidos ${r.effectiveFps})` : ''} · {r.extension.toUpperCase()} · {formatBytes(r.size)}
                </p>
              </div>
              <div className="rec-actions">
                <Link to={`/grabaciones/${r.id}`} className="btn btn-sm">
                  <Icon name="play" size={14} /> Ver
                </Link>
                <button className="btn btn-sm" onClick={() => void download(r)} disabled={downloadingId !== null}>
                  <Icon name="download" size={16} /> {downloadingId === r.id ? 'Preparando…' : 'Descargar'}
                </button>
                <button className="btn btn-sm btn-ghost danger" onClick={() => setDeleting(r)}>
                  <Icon name="trash" size={16} /> Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      {deleting && (
        <Dialog
          title="Eliminar grabación"
          onClose={() => setDeleting(null)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setDeleting(null)}>
                Cancelar
              </button>
              <button className="btn btn-danger" onClick={confirmDelete}>
                Eliminar
              </button>
            </>
          }
        >
          <p>¿Eliminar “{deleting.name}”? El video se borrará de este dispositivo. Descárgalo antes si lo necesitas.</p>
        </Dialog>
      )}
    </div>
  );
}
