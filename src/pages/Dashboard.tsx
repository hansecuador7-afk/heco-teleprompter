import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getAllRecordingMeta, getStorageEstimate } from '../lib/db';
import { useInstallPrompt } from '../hooks/useInstallPrompt';
import { formatBytes, formatDate, countWords } from '../lib/text';
import { useScripts } from '../state/ScriptsContext';
import type { RecordingMeta } from '../types';
import { Icon } from '../components/Icons';
import { Empty } from '../components/ui';
import { useToast } from '../state/ToastContext';

function greeting(): string {
  const h = new Date().getHours();
  if (h < 12) return 'Buenos días';
  if (h < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

export default function Dashboard() {
  const { scripts, createScript, loading } = useScripts();
  const navigate = useNavigate();
  const toast = useToast();
  const install = useInstallPrompt();
  const [recordings, setRecordings] = useState<RecordingMeta[]>([]);
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);

  useEffect(() => {
    getAllRecordingMeta()
      .then((r) => setRecordings(r.sort((a, b) => b.createdAt - a.createdAt)))
      .catch(() => toast.show('No se pudieron leer las grabaciones.', 'error'));
    void getStorageEstimate().then(setStorage);
  }, [toast]);

  const recent = useMemo(
    () => [...scripts].sort((a, b) => (b.lastUsedAt ?? b.updatedAt) - (a.lastUsedAt ?? a.updatedAt)).slice(0, 4),
    [scripts],
  );
  const readLink = recent[0] ? `/teleprompter/${recent[0].id}` : '/teleprompter';

  async function newScript() {
    const s = await createScript();
    if (s) navigate(`/editor/${s.id}`);
  }

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <p className="eyebrow">HECOtelempromter</p>
          <h1>{greeting()}</h1>
          <p className="muted">
            Te saluda Hans. Graba tu video de la manera más fácil posible, sin limitaciones de cantidad de texto.
          </p>
        </div>
        <div className="head-actions">
          <Link to="/configuracion" className="btn btn-icon btn-ghost" aria-label="Configuración" title="Configuración">
            <Icon name="settings" />
          </Link>
          <button className="btn btn-primary" onClick={newScript}>
            <Icon name="plus" /> Nuevo guion
          </button>
        </div>
      </header>

      <section className="home-actions" aria-label="Acciones principales">
        <Link to="/estudio" className="action-card primary">
          <span className="quick-icon">
            <Icon name="video" size={24} />
          </span>
          <span className="action-text">
            <strong>Grabar video</strong>
            <span className="muted small">Abre la cámara y graba con tu guion en pantalla.</span>
          </span>
        </Link>
        <Link to={readLink} className="action-card">
          <span className="quick-icon">
            <Icon name="scroll" size={24} />
          </span>
          <span className="action-text">
            <strong>Leer guion</strong>
            <span className="muted small">
              {recent.length > 0 ? 'Desplaza el texto para leer frente a la cámara.' : 'Crea o elige un guion para leerlo.'}
            </span>
          </span>
        </Link>
      </section>

      <div className="two-col">
        <section>
          <div className="section-head">
            <h2>Guiones recientes</h2>
            <Link to="/guiones" className="link">
              Ver todos
            </Link>
          </div>
          {loading ? null : recent.length === 0 ? (
            <Empty icon="doc" title="Aún no tienes guiones">
              Pulsa «Nuevo guion» o importa un archivo TXT desde Guiones.
            </Empty>
          ) : (
            <ul className="list">
              {recent.map((s) => (
                <li key={s.id} className="list-row">
                  <Link to={`/editor/${s.id}`} className="list-item">
                    <span className="list-title">{s.favorite && '★ '}{s.title}</span>
                    <span className="muted small">
                      {countWords(s.content)} palabras · {formatDate(s.lastUsedAt ?? s.updatedAt)}
                    </span>
                  </Link>
                  <Link to={`/teleprompter/${s.id}`} className="btn btn-sm list-action" aria-label={`Leer «${s.title}»`}>
                    <Icon name="play" size={14} /> Leer
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <div className="section-head">
            <h2>Grabaciones recientes</h2>
            <Link to="/grabaciones" className="link">
              Ver todas
            </Link>
          </div>
          {recordings.length === 0 ? (
            <Empty icon="film" title="Sin grabaciones">
              Tus videos aparecerán aquí después de grabarlos.
            </Empty>
          ) : (
            <ul className="list">
              {recordings.slice(0, 4).map((r) => (
                <li key={r.id}>
                  <Link to={`/grabaciones/${r.id}`} className="list-item">
                    <span className="list-title">{r.name}</span>
                    <span className="muted small">
                      {formatBytes(r.size)} · {r.height}p · {r.extension.toUpperCase()}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {(install.canInstall || install.ios) && !install.installed && (
        <section className="card install-card">
          <div>
            <strong>Instala HECOtelempromter</strong>
            <p className="muted small">
              {install.ios
                ? 'En Safari toca Compartir y luego “Añadir a pantalla de inicio”.'
                : 'Instálala para abrirla como una app propia, a pantalla completa.'}
            </p>
          </div>
          {install.canInstall && (
            <button className="btn btn-primary" onClick={() => void install.install()}>
              Instalar
            </button>
          )}
        </section>
      )}

      <p className="muted small home-summary">
        {scripts.length} {scripts.length === 1 ? 'guion' : 'guiones'} · {recordings.length}{' '}
        {recordings.length === 1 ? 'grabación' : 'grabaciones'}
        {storage ? ` · ${formatBytes(storage.usage)} usados en este dispositivo` : ''}. Todo se guarda solo en este
        dispositivo.
      </p>
    </div>
  );
}
