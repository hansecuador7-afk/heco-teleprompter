import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icons';
import { PrompterControls, PrompterStyleEditor, PrompterSurface } from '../components/Prompter';
import { Empty, Range, Toggle } from '../components/ui';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { useCamera } from '../hooks/useCamera';
import { useFullscreen } from '../hooks/useFullscreen';
import { useScroller } from '../hooks/useScroller';
import { useShortcuts } from '../hooks/useShortcuts';
import { useWakeLock } from '../hooks/useWakeLock';
import { resolvePreset } from '../lib/media';
import { useScripts } from '../state/ScriptsContext';
import { useSettings } from '../state/SettingsContext';
import type { Script } from '../types';

export default function TeleprompterPage() {
  const { id } = useParams();
  const { scripts, loading } = useScripts();
  const navigate = useNavigate();

  const activeId = id ?? scripts[0]?.id ?? '';
  const script = scripts.find((s) => s.id === activeId);

  if (loading && scripts.length === 0) return <div className="immersive-page muted">Cargando…</div>;
  if (!script) {
    return (
      <div className="immersive-page">
        <TopBar title="Teleprompter" />
        <div className="immersive-empty">
          <Empty icon="scroll" title="No hay guion seleccionado">
            Crea un guion en el editor o elige uno de la lista para empezar a leer.
          </Empty>
          <div className="row-center">
            <Link to="/guiones" className="btn btn-primary">
              Ir a mis guiones
            </Link>
            {scripts.length > 0 && (
              <select className="select" aria-label="Elegir guion" value="" onChange={(e) => navigate(`/teleprompter/${e.target.value}`)}>
                <option value="" disabled>
                  Elegir guion…
                </option>
                {scripts.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <ErrorBoundary>
      <Teleprompter key={script.id} script={script} scripts={scripts} />
    </ErrorBoundary>
  );
}

function TopBar({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="immersive-top">
      <Link to="/" className="btn btn-ghost btn-sm" aria-label="Volver al inicio">
        <Icon name="back" size={18} /> Inicio
      </Link>
      <strong className="immersive-title">{title}</strong>
      <div className="immersive-actions">{children}</div>
    </header>
  );
}

function Teleprompter({ script, scripts }: { script: Script; scripts: Script[] }) {
  const { settings, update, setPrompter } = useSettings();
  const { updateScript } = useScripts();
  const navigate = useNavigate();
  const scroller = useScroller({ speed: settings.speed, readPosition: settings.prompter.readPosition });
  const camera = useCamera();
  const stageRef = useRef<HTMLDivElement>(null);
  const fs = useFullscreen(stageRef);
  const [drawer, setDrawer] = useState(false);
  const [locked, setLocked] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const pipRef = useRef<HTMLVideoElement>(null);

  useWakeLock(scroller.playing || fs.active || cameraOn);

  useEffect(() => {
    void updateScript(script.id, { lastUsedAt: Date.now() }, false);
  }, [script.id, updateScript]);

  useEffect(() => {
    if (!cameraOn) {
      camera.stop();
      return;
    }
    void camera.start({
      preset: resolvePreset(720, 30),
      deviceId: settings.studio.deviceId,
      audioDeviceId: '',
      facing: settings.studio.facing,
      withAudio: false,
    });
    // Solo reacciona a encender/apagar la cámara de referencia.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraOn]);

  useEffect(() => {
    if (pipRef.current) pipRef.current.srcObject = camera.stream;
  }, [camera.stream]);

  useShortcuts(
    {
      ' ': () => scroller.toggle(),
      ArrowUp: () => update({ speed: Math.min(100, settings.speed + 5) }),
      ArrowDown: () => update({ speed: Math.max(1, settings.speed - 5) }),
      ArrowRight: () => scroller.jumpBy(160),
      ArrowLeft: () => scroller.jumpBy(-160),
      r: () => scroller.reset(),
      Escape: () => {
        if (fs.active) void fs.exit();
        else if (drawer) setDrawer(false);
      },
    },
    true,
  );

  const tips = useMemo(
    () => (
      <span className="muted small">Espacio: iniciar/pausar · ↑↓ velocidad · ←→ avanzar/retroceder · R reiniciar</span>
    ),
    [],
  );

  return (
    <div className={`immersive-page ${fs.active ? 'is-fullscreen' : ''}`}>
      <TopBar title={script.title}>
        <select
          className="select select-sm"
          aria-label="Cambiar guion"
          value={script.id}
          onChange={(e) => navigate(`/teleprompter/${e.target.value}`)}
        >
          {scripts.map((s) => (
            <option key={s.id} value={s.id}>
              {s.title}
            </option>
          ))}
        </select>
        <button
          className={`btn btn-icon btn-ghost ${settings.mirror ? 'active' : ''}`}
          onClick={() => update({ mirror: !settings.mirror })}
          aria-pressed={settings.mirror}
          aria-label="Modo espejo"
          title="Modo espejo"
        >
          <Icon name="mirror" />
        </button>
        <button
          className={`btn btn-icon btn-ghost ${cameraOn ? 'active' : ''}`}
          onClick={() => setCameraOn((v) => !v)}
          aria-pressed={cameraOn}
          aria-label="Cámara de referencia"
          title="Cámara de referencia"
        >
          <Icon name="camera" />
        </button>
        <button
          className={`btn btn-icon btn-ghost ${locked ? 'active' : ''}`}
          onClick={() => setLocked((v) => !v)}
          aria-pressed={locked}
          aria-label={locked ? 'Desbloquear toque en el texto' : 'Bloquear toque en el texto'}
          title="Bloquear toques accidentales"
        >
          <Icon name={locked ? 'lock' : 'unlock'} />
        </button>
        <button className="btn btn-icon btn-ghost" onClick={() => setDrawer((v) => !v)} aria-label="Ajustes de lectura" title="Ajustes de lectura">
          <Icon name="settings" />
        </button>
        <button className="btn btn-icon btn-ghost" onClick={() => void fs.toggle()} aria-label={fs.active ? 'Salir de pantalla completa' : 'Pantalla completa'} title="Pantalla completa">
          <Icon name={fs.active ? 'exitFullscreen' : 'fullscreen'} />
        </button>
      </TopBar>

      <div className="stage-wrap">
        <div ref={stageRef} className="stage" onClick={() => !locked && scroller.toggle()}>
          <PrompterSurface content={script.content} style={settings.prompter} mirror={settings.mirror} scroller={scroller} className="stage-prompter" />
          {!script.content.trim() && <p className="stage-empty">Este guion está vacío. Escribe texto en el editor.</p>}
          {cameraOn && settings.showPreview && (
            <div className="pip">
              {camera.status === 'error' ? (
                <p className="small">{camera.error}</p>
              ) : (
                <video
                  ref={pipRef}
                  autoPlay
                  muted
                  playsInline
                  className={settings.studio.facing === 'user' ? 'mirror-preview' : ''}
                  aria-label="Cámara de referencia"
                />
              )}
            </div>
          )}
        </div>
      </div>

      <footer className="immersive-bottom" style={{ opacity: settings.controlsOpacity }}>
        <PrompterControls scroller={scroller} speed={settings.speed} onSpeed={(v) => update({ speed: v })} content={script.content} />
        <div className="bottom-hint">{tips}</div>
      </footer>

      {drawer && (
        <aside className="drawer" aria-label="Ajustes de lectura">
          <div className="drawer-head">
            <h2>Ajustes de lectura</h2>
            <button className="btn btn-icon btn-ghost" onClick={() => setDrawer(false)} aria-label="Cerrar ajustes">
              <Icon name="close" />
            </button>
          </div>
          <div className="drawer-body">
            <div className="row-between">
              <span>Modo espejo</span>
              <Toggle label="Modo espejo" checked={settings.mirror} onChange={(v) => update({ mirror: v })} />
            </div>
            <Range label="Transparencia de controles" value={Math.round(settings.controlsOpacity * 100)} min={30} max={100} onChange={(v) => update({ controlsOpacity: v / 100 })} format={(v) => `${v}%`} />
            <div className="row-between">
              <span>Mostrar cámara de referencia</span>
              <Toggle label="Mostrar cámara" checked={settings.showPreview} onChange={(v) => update({ showPreview: v })} />
            </div>
            <PrompterStyleEditor style={settings.prompter} onChange={setPrompter} />
          </div>
        </aside>
      )}
    </div>
  );
}
