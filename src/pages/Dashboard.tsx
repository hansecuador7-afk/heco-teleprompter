import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { getAllRecordingMeta, getStorageEstimate } from '../lib/db';
import { useInstallPrompt } from '../hooks/useInstallPrompt';
import { formatBytes, formatDate, formatDuration, countWords } from '../lib/text';
import { useScripts } from '../state/ScriptsContext';
import type { RecordingMeta } from '../types';
import { Icon, type IconName } from '../components/Icons';
import { Empty, Stat } from '../components/ui';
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
  const totalWords = useMemo(() => scripts.reduce((n, s) => n + countWords(s.content), 0), [scripts]);
  const totalMs = recordings.reduce((n, r) => n + r.durationMs, 0);
  const recordingBytes = recordings.reduce((n, r) => n + r.size, 0);

  async function newScript() {
    const s = await createScript();
    if (s) navigate(`/editor/${s.id}`);
  }

  const actions: { to: string; label: string; icon: IconName; desc: string }[] = [
    { to: '/teleprompter', label: 'Teleprompter', icon: 'scroll', desc: 'Leer un guion con desplazamiento' },
    { to: '/estudio', label: 'Estudio', icon: 'video', desc: 'Grabar cámara y micrófono' },
    { to: '/grabaciones', label: 'Grabaciones', icon: 'film', desc: 'Revisar y descargar videos' },
  ];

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
        <button className="btn btn-primary" onClick={newScript}>
          <Icon name="plus" /> Nuevo guion
        </button>
      </header>

      <section className="quick-grid">
        {actions.map((a) => (
          <Link key={a.to} to={a.to} className="card quick">
            <span className="quick-icon">
              <Icon name={a.icon} size={22} />
            </span>
            <strong>{a.label}</strong>
            <span className="muted small">{a.desc}</span>
          </Link>
        ))}
      </section>

      <section className="stats card">
        <Stat label="Guiones" value={scripts.length} />
        <Stat label="Palabras escritas" value={totalWords.toLocaleString('es')} />
        <Stat label="Grabaciones" value={recordings.length} />
        <Stat label="Tiempo grabado" value={formatDuration(totalMs)} />
        <Stat
          label="Almacenamiento usado"
          value={storage ? formatBytes(storage.usage) : '—'}
        />
      </section>

      <div className="two-col">
        <section>
          <div className="section-head">
            <h2>Últimos guiones</h2>
            <Link to="/guiones" className="link">Ver todos</Link>
          </div>
          {loading ? null : recent.length === 0 ? (
            <Empty icon="doc" title="Aún no tienes guiones">
              Crea el primero o importa un archivo TXT desde Mis guiones.
            </Empty>
          ) : (
            <ul className="list">
              {recent.map((s) => (
                <li key={s.id}>
                  <Link to={`/editor/${s.id}`} className="list-item">
                    <span className="list-title">{s.favorite && '★ '}{s.title}</span>
                    <span className="muted small">
                      {countWords(s.content)} palabras · {formatDate(s.lastUsedAt ?? s.updatedAt)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section>
          <div className="section-head">
            <h2>Últimas grabaciones</h2>
            <Link to="/grabaciones" className="link">Ver todas</Link>
          </div>
          {recordings.length === 0 ? (
            <Empty icon="film" title="Sin grabaciones">
              Tus videos aparecerán aquí después de grabarlos en el Estudio.
            </Empty>
          ) : (
            <ul className="list">
              {recordings.slice(0, 4).map((r) => (
                <li key={r.id}>
                  <Link to={`/grabaciones/${r.id}`} className="list-item">
                    <span className="list-title">{r.name}</span>
                    <span className="muted small">
                      {formatDuration(r.durationMs)} · {r.height}p · {formatBytes(r.size)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {recordingBytes > 0 && <p className="muted small">Grabaciones: {formatBytes(recordingBytes)} en este dispositivo.</p>}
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
    </div>
  );
}
