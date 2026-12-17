import { useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icons';
import { PrompterStyleEditor } from '../components/Prompter';
import { Dialog, Segmented, Toggle } from '../components/ui';
import { StudioPrefsEditor } from '../components/StudioPrefsEditor';
import { deleteAllRecordings, getAllScripts, getStorageEstimate, requestPersistentStorage } from '../lib/db';
import { downloadBlob } from '../lib/download';
import { useCamera } from '../hooks/useCamera';
import { useInstallPrompt } from '../hooks/useInstallPrompt';
import { detectCapabilities } from '../lib/platform';
import { resolvePreset } from '../lib/media';
import { formatBytes } from '../lib/text';
import { useSettings } from '../state/SettingsContext';
import { useToast } from '../state/ToastContext';
import { useScripts } from '../state/ScriptsContext';
import type { ThemeMode } from '../lib/settings';

export default function SettingsPage() {
  const { settings, update, setPrompter, setStudio } = useSettings();
  const { scripts } = useScripts();
  const toast = useToast();
  const camera = useCamera();
  const install = useInstallPrompt();
  const [storage, setStorage] = useState<{ usage: number; quota: number } | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const previewRef = useRef<HTMLVideoElement>(null);
  const caps = detectCapabilities();
  const preset = resolvePreset(settings.studio.height, settings.studio.fps);

  useEffect(() => {
    void getStorageEstimate().then(setStorage);
    void navigator.storage?.persisted?.().then(setPersisted).catch(() => setPersisted(null));
  }, []);

  useEffect(() => {
    if (previewRef.current) previewRef.current.srcObject = camera.stream;
  }, [camera.stream, camera.status]);

  async function exportScripts() {
    const all = await getAllScripts();
    const blob = new Blob([JSON.stringify({ app: 'HECOtelempromter', version: 1, scripts: all }, null, 2)], {
      type: 'application/json',
    });
    downloadBlob(blob, `HECOtelempromter-guiones-${new Date().toISOString().slice(0, 10)}.json`);
    toast.show(`${all.length} guion(es) exportado(s).`, 'success');
  }

  async function requestPersist() {
    const ok = await requestPersistentStorage();
    setPersisted(ok);
    toast.show(ok ? 'El navegador protegerá tus datos locales.' : 'El navegador no concedió almacenamiento persistente.', ok ? 'success' : 'info');
  }

  async function clearRecordings() {
    try {
      await deleteAllRecordings();
      toast.show('Todas las grabaciones se eliminaron.', 'success');
      setStorage(await getStorageEstimate());
    } catch {
      toast.show('No se pudieron eliminar las grabaciones.', 'error');
    }
    setConfirmClear(false);
  }

  const themes: { value: ThemeMode; label: string }[] = [
    { value: 'dark', label: 'Oscuro' },
    { value: 'light', label: 'Claro' },
  ];

  return (
    <div className="page settings">
      <header className="page-head">
        <div>
          <h1>Configuración</h1>
          <p className="muted">Todos los ajustes se guardan en este dispositivo.</p>
        </div>
      </header>

      <section className="card settings-section">
        <h2>Apariencia</h2>
        <div className="row-between">
          <span>Tema</span>
          <Segmented<ThemeMode> label="Tema" value={settings.theme} options={themes} onChange={(v) => update({ theme: v })} />
        </div>
      </section>

      <section className="card settings-section">
        <h2>Texto del teleprompter</h2>
        <p className="muted small">Estos valores se aplican a todos los guiones.</p>
        <PrompterStyleEditor style={settings.prompter} onChange={setPrompter} />
        <div className="row-between">
          <span>Modo espejo</span>
          <Toggle label="Modo espejo" checked={settings.mirror} onChange={(v) => update({ mirror: v })} />
        </div>
      </section>

      <section className="card settings-section">
        <h2>Estudio de grabación</h2>
        <div className="test-cam">
          {camera.status === 'live' ? (
            <video ref={previewRef} autoPlay muted playsInline aria-label="Prueba de cámara" />
          ) : (
            <p className="muted small">{camera.status === 'starting' ? 'Iniciando cámara…' : 'Pulsa “Probar cámara” para comprobar la cámara y el micrófono.'}</p>
          )}
        </div>
        <div className="head-actions">
          <button
            className="btn"
            onClick={() =>
              camera.status === 'live'
                ? camera.stop()
                : void camera.start({ preset, deviceId: settings.studio.deviceId, audioDeviceId: settings.studio.audioDeviceId, facing: settings.studio.facing })
            }
          >
            <Icon name="camera" /> {camera.status === 'live' ? 'Apagar cámara' : 'Probar cámara'}
          </button>
        </div>
        {camera.applied && camera.status === 'live' && (
          <p className="muted small">
            Capturando {camera.applied.width}×{camera.applied.height}
            {camera.applied.fps ? ` a ${camera.applied.fps} fps` : ''}.
          </p>
        )}
        {camera.error && <p className="error-text small">{camera.error}</p>}
        <StudioPrefsEditor prefs={settings.studio} onChange={setStudio} camera={camera} preset={preset} disabled={false} />
        <p className="muted small">Permiso de cámara: {camera.permission === 'granted' ? 'concedido' : camera.permission === 'denied' ? 'denegado (revísalo en el navegador)' : 'pendiente'}.</p>
      </section>

      <section className="card settings-section">
        <h2>Instalación</h2>
        {install.installed ? (
          <p>HECOtelempromter ya está instalada en este dispositivo.</p>
        ) : install.canInstall ? (
          <button className="btn btn-primary" onClick={() => void install.install()}>
            Instalar HECOtelempromter
          </button>
        ) : install.ios ? (
          <ol className="steps">
            <li>Abre esta página en Safari.</li>
            <li>Toca el botón Compartir.</li>
            <li>Elige “Añadir a pantalla de inicio”.</li>
          </ol>
        ) : (
          <p className="muted small">
            Si tu navegador lo permite, verás la opción “Instalar” en la barra de direcciones o en el menú del navegador.
          </p>
        )}
      </section>

      <section className="card settings-section">
        <h2>Almacenamiento y privacidad</h2>
        <p className="small">
          Guiones: {scripts.length} · Uso del navegador: {storage ? `${formatBytes(storage.usage)} de ${formatBytes(storage.quota)}` : 'no disponible'}
        </p>
        <p className="small">Protección contra borrado automático: {persisted === null ? 'no disponible' : persisted ? 'activa' : 'inactiva'}</p>
        <div className="head-actions">
          <button className="btn" onClick={requestPersist} disabled={persisted === true}>
            Solicitar almacenamiento persistente
          </button>
          <button className="btn" onClick={exportScripts}>
            <Icon name="download" /> Exportar guiones (JSON)
          </button>
          <button className="btn btn-danger" onClick={() => setConfirmClear(true)}>
            <Icon name="trash" /> Borrar todas las grabaciones
          </button>
        </div>
        <p className="muted small">
          Tus guiones y videos no se envían a ningún servidor. Las grabaciones tienen el límite de espacio que ofrezca el navegador.
        </p>
      </section>

      <section className="card settings-section">
        <h2>Compatibilidad de este navegador</h2>
        <ul className="caps">
          {caps.map((c) => (
            <li key={c.label}>
              <span className={c.ok ? 'ok' : 'no'}>
                <Icon name={c.ok ? 'check' : 'close'} size={16} />
              </span>
              <span>
                {c.label}
                {c.detail && <span className="muted small"> — {c.detail}</span>}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card settings-section">
        <h2>Acerca de</h2>
        <p className="small">HECOtelempromter 1.0.0 · Teleprompter y grabación local para PWA.</p>
      </section>

      {confirmClear && (
        <Dialog
          title="Borrar grabaciones"
          onClose={() => setConfirmClear(false)}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => setConfirmClear(false)}>
                Cancelar
              </button>
              <button className="btn btn-danger" onClick={clearRecordings}>
                Borrar todo
              </button>
            </>
          }
        >
          <p>Se eliminarán todos los videos grabados en este dispositivo. Los guiones no se borran.</p>
        </Dialog>
      )}
    </div>
  );
}
