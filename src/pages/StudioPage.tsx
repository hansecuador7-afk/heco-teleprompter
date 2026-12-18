import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Icon } from '../components/Icons';
import { MicMeter } from '../components/MicMeter';
import { PrompterControls, PrompterStyleEditor, PrompterSurface } from '../components/Prompter';
import { StudioPrefsEditor } from '../components/StudioPrefsEditor';
import { Segmented, Toggle, Range } from '../components/ui';
import { useCamera, type Camera } from '../hooks/useCamera';
import { useFullscreen } from '../hooks/useFullscreen';
import { useRecorder } from '../hooks/useRecorder';
import { useScroller } from '../hooks/useScroller';
import { useShortcuts } from '../hooks/useShortcuts';
import { useWakeLock } from '../hooks/useWakeLock';
import { effectiveBitrate, pickFormat, resolvePreset, type ResolutionPreset } from '../lib/media';
import { getStorageEstimate } from '../lib/db';
import type { OverlayPosition, PreviewMode, StudioPrefs } from '../lib/settings';
import { formatDuration } from '../lib/text';
import { useScripts } from '../state/ScriptsContext';
import { useSettings } from '../state/SettingsContext';
import { useToast } from '../state/ToastContext';
import type { Script } from '../types';

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex);
  if (!m) return `rgba(0,0,0,${alpha})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${alpha})`;
}

export default function StudioPage() {
  const [params] = useSearchParams();
  const { scripts, getScript, loading } = useScripts();
  const requested = params.get('script');
  const script: Script | undefined = requested ? getScript(requested) : undefined;

  if (loading && scripts.length === 0) return <div className="immersive-page muted">Cargando…</div>;
  return (
    <ErrorBoundary>
      <Studio key={script?.id ?? 'none'} script={script} scripts={scripts} />
    </ErrorBoundary>
  );
}

function Studio({ script, scripts }: { script: Script | undefined; scripts: Script[] }) {
  const { settings, update, setPrompter, setStudio } = useSettings();
  const toast = useToast();
  const navigate = useNavigate();
  const { updateScript } = useScripts();
  const camera = useCamera();
  const rec = useRecorder();
  const scroller = useScroller({ speed: settings.speed, readPosition: settings.prompter.readPosition });
  const stageRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const fs = useFullscreen(stageRef);
  const [panel, setPanel] = useState<'none' | 'studio' | 'style'>('none');
  const [countdown, setCountdown] = useState<number | null>(null);
  const cancelCountdown = useRef(false);
  const scrollWasPlaying = useRef(false);

  const studio = settings.studio;
  const preset: ResolutionPreset = resolvePreset(studio.height, studio.fps);
  const recording = rec.state === 'recording' || rec.state === 'paused' || rec.state === 'saving';
  const busy = recording || countdown !== null;
  const cameraLive = camera.status === 'live' && !!camera.stream;

  const startCamera = () =>
    camera.start({
      preset,
      deviceId: studio.deviceId,
      audioDeviceId: studio.audioDeviceId,
      facing: studio.facing,
    });

  const configKey = `${studio.deviceId}|${studio.audioDeviceId}|${studio.facing}|${preset.key}`;
  useEffect(() => {
    void startCamera();
    // La cámara se reinicia solo cuando cambia la configuración de captura.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configKey]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.srcObject = camera.stream;
  }, [camera.stream]);

  useEffect(() => {
    rec.onAutoStopRef.current = (meta) => navigate(`/grabaciones/${meta.id}`);
    return () => {
      rec.onAutoStopRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigate]);

  useEffect(() => {
    if (!recording) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [recording]);

  useWakeLock(true);

  useEffect(() => {
    if (script) void updateScript(script.id, { lastUsedAt: Date.now() }, false);
    // Solo al abrir el guion.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script?.id]);

  async function beginRecording() {
    if (!cameraLive || !camera.stream) {
      toast.show('Activa la cámara antes de grabar.', 'error');
      return;
    }
    const format = pickFormat(studio.format);
    if (!format) {
      toast.show('Este navegador no tiene un formato de grabación compatible.', 'error');
      return;
    }
    const est = await getStorageEstimate();
    if (est && est.quota > 0 && est.quota - est.usage < 500_000_000) {
      toast.show('Queda poco espacio en el dispositivo. Libera espacio antes de hacer grabaciones largas.', 'error');
    }

    if (studio.countdown) {
      cancelCountdown.current = false;
      for (const n of [3, 2, 1, 0]) {
        if (cancelCountdown.current) {
          setCountdown(null);
          return;
        }
        setCountdown(n);
        await wait(n === 0 ? 600 : 1000);
      }
      setCountdown(null);
    }

    try {
      await rec.start({
        stream: camera.stream,
        preview: videoRef.current,
        format,
        videoBitrate: effectiveBitrate(preset, studio.bitrateMbps),
        requestedFps: preset.fps,
        width: camera.applied?.width || preset.width,
        height: camera.applied?.height || preset.height,
        scriptId: script?.id,
        scriptTitle: script?.title,
      });
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'No se pudo iniciar la grabación.', 'error');
      return;
    }
    if (script && studio.autoScroll) scroller.play(studio.startDelay * 1000);
  }

  function pauseRecording() {
    scrollWasPlaying.current = scroller.playing;
    rec.pause();
    scroller.pause();
  }

  function resumeRecording() {
    rec.resume();
    if (scrollWasPlaying.current) scroller.play(0);
  }

  async function finishRecording() {
    cancelCountdown.current = true;
    setCountdown(null);
    if (rec.state === 'idle') return;
    scroller.pause();
    try {
      const meta = await rec.stop();
      toast.show('Grabación guardada en este dispositivo.', 'success');
      navigate(`/grabaciones/${meta.id}`);
    } catch (e) {
      toast.show(e instanceof Error ? e.message : 'No se pudo guardar la grabación.', 'error');
    }
  }

  function switchCamera() {
    setStudio({ facing: studio.facing === 'user' ? 'environment' : 'user', deviceId: '' });
  }

  useShortcuts(
    {
      ' ': () => script && scroller.toggle(),
      ArrowUp: () => update({ speed: Math.min(100, settings.speed + 5) }),
      ArrowDown: () => update({ speed: Math.max(1, settings.speed - 5) }),
      ArrowRight: () => scroller.jumpBy(160),
      ArrowLeft: () => scroller.jumpBy(-160),
      r: () => script && scroller.reset(),
      g: () => {
        if (rec.state === 'idle' && countdown === null) void beginRecording();
        else if (rec.state === 'recording' || rec.state === 'paused') void finishRecording();
      },
      Escape: () => {
        if (fs.active) void fs.exit();
        else if (panel !== 'none') setPanel('none');
      },
    },
  );

  const overlayBg = hexToRgba(settings.prompter.bgColor, settings.overlayOpacity);
  const overlayClass = `overlay overlay-${settings.overlayPosition}`;
  const previewClass = `studio-video ${studio.facing === 'user' ? 'mirror-preview' : ''} ${settings.showPreview ? '' : 'preview-hidden'}`;

  return (
    <div className={`immersive-page studio ${fs.active ? 'is-fullscreen' : ''}`}>
      <header className="immersive-top">
        <Link to="/" className="btn btn-ghost btn-sm">
          <Icon name="back" size={18} /> Inicio
        </Link>
        <strong className="immersive-title">{script ? script.title : 'Estudio de grabación'}</strong>
        <div className="immersive-actions">
          {scripts.length > 0 && (
            <select
              className="select select-sm"
              aria-label="Guion para leer"
              value={script?.id ?? ''}
              disabled={busy}
              onChange={(e) => navigate(e.target.value ? `/estudio?script=${e.target.value}` : '/estudio')}
            >
              <option value="">Sin guion</option>
              {scripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          )}
          <button className={`btn btn-icon btn-ghost ${panel === 'studio' ? 'active' : ''}`} onClick={() => setPanel(panel === 'studio' ? 'none' : 'studio')} aria-label="Ajustes de grabación" title="Ajustes de grabación">
            <Icon name="camera" />
          </button>
          <button className={`btn btn-icon btn-ghost ${panel === 'style' ? 'active' : ''}`} onClick={() => setPanel(panel === 'style' ? 'none' : 'style')} aria-label="Estilo del texto" title="Estilo del texto">
            <Icon name="settings" />
          </button>
          <button className="btn btn-icon btn-ghost" onClick={() => void fs.toggle()} aria-label={fs.active ? 'Salir de pantalla completa' : 'Pantalla completa'}>
            <Icon name={fs.active ? 'exitFullscreen' : 'fullscreen'} />
          </button>
        </div>
      </header>

      <div className="studio-body">
        <div ref={stageRef} className={`stage studio-stage ${settings.previewMode === 'pip' ? 'pip-mode' : ''}`}>
          <video ref={videoRef} autoPlay muted playsInline className={previewClass} aria-label="Vista previa de la cámara" />

          {!cameraLive && (
            <div className="stage-status">
              {camera.status === 'starting' || camera.status === 'idle' ? (
                <>
                  <p>Iniciando cámara…</p>
                  <p className="small">Si el navegador pide permiso para la cámara y el micrófono, acéptalo. Si no aparece, revisa el icono de cámara en la barra de direcciones.</p>
                </>
              ) : (
                <>
                  <p>{camera.error}</p>
                  <button className="btn btn-primary" onClick={() => void startCamera()}>
                    Reintentar
                  </button>
                </>
              )}
            </div>
          )}

          {script && (
            <PrompterSurface
              content={script.content}
              style={settings.prompter}
              mirror={settings.mirror}
              scroller={scroller}
              overlay
              overlayStyle={{ background: overlayBg }}
              className={overlayClass}
            />
          )}

          {countdown !== null && (
            <div className="countdown" aria-live="assertive">
              {countdown === 0 ? 'GRABANDO' : countdown}
            </div>
          )}

          {recording && (
            <div className={`rec-badge ${rec.state === 'paused' ? 'paused' : ''}`}>
              <span className="dot" />
              {rec.state === 'paused' ? 'PAUSA' : rec.state === 'saving' ? 'GUARDANDO' : 'REC'} · {formatDuration(rec.elapsedMs)}
            </div>
          )}
          {!recording && cameraLive && <div className="live-badge">EN VIVO</div>}
        </div>

        {panel === 'studio' && (
          <aside className="panel" aria-label="Ajustes de grabación">
            <div className="drawer-head">
              <h2>Grabación</h2>
              <button className="btn btn-icon btn-ghost" onClick={() => setPanel('none')} aria-label="Cerrar">
                <Icon name="close" />
              </button>
            </div>
            <div className="drawer-body">
              <StatusBlock camera={camera} recState={rec.state} />
              <StudioPrefsEditor prefs={studio} onChange={(p: Partial<StudioPrefs>) => setStudio(p)} camera={camera} preset={preset} disabled={busy} />
              <div className="row-between">
                <span>Mostrar vista previa</span>
                <Toggle label="Mostrar vista previa" checked={settings.showPreview} onChange={(v) => update({ showPreview: v })} />
              </div>
              <div className="row-between">
                <span>Vista previa</span>
                <Segmented<PreviewMode>
                  label="Modo de vista previa"
                  value={settings.previewMode}
                  options={[
                    { value: 'full', label: 'Completa' },
                    { value: 'pip', label: 'Pequeña' },
                  ]}
                  onChange={(v) => update({ previewMode: v })}
                />
              </div>
            </div>
          </aside>
        )}

        {panel === 'style' && (
          <aside className="panel" aria-label="Estilo del texto">
            <div className="drawer-head">
              <h2>Texto sobre la cámara</h2>
              <button className="btn btn-icon btn-ghost" onClick={() => setPanel('none')} aria-label="Cerrar">
                <Icon name="close" />
              </button>
            </div>
            <div className="drawer-body">
              <div className="row-between">
                <span>Modo espejo</span>
                <Toggle label="Modo espejo" checked={settings.mirror} onChange={(v) => update({ mirror: v })} />
              </div>
              <Field2 label="Posición del texto">
                <Segmented<OverlayPosition>
                  label="Posición del texto"
                  value={settings.overlayPosition}
                  options={[
                    { value: 'full', label: 'Todo' },
                    { value: 'top', label: 'Arriba' },
                    { value: 'bottom', label: 'Abajo' },
                  ]}
                  onChange={(v) => update({ overlayPosition: v })}
                />
              </Field2>
              <Range label="Opacidad del fondo del texto" value={Math.round(settings.overlayOpacity * 100)} min={0} max={100} onChange={(v) => update({ overlayOpacity: v / 100 })} format={(v) => `${v}%`} />
              <Range label="Transparencia de controles" value={Math.round(settings.controlsOpacity * 100)} min={30} max={100} onChange={(v) => update({ controlsOpacity: v / 100 })} format={(v) => `${v}%`} />
              <PrompterStyleEditor style={settings.prompter} onChange={setPrompter} />
            </div>
          </aside>
        )}
      </div>

      <footer className="studio-bottom" style={{ opacity: settings.controlsOpacity }}>
        <div className="rec-controls">
          {rec.state === 'idle' && countdown === null && (
            <button className="btn btn-record" onClick={() => void beginRecording()} disabled={!cameraLive} aria-label="Iniciar grabación (G)" title="Iniciar grabación (G)">
              <Icon name="rec" size={18} className="rec-icon" /> <span className="btn-label">Grabar</span>
            </button>
          )}
          {countdown !== null && (
            <button className="btn" onClick={() => { cancelCountdown.current = true; setCountdown(null); }}>
              Cancelar cuenta
            </button>
          )}
          {rec.state === 'recording' && (
            <button className="btn" onClick={pauseRecording} disabled={!rec.canPause} aria-label="Pausar grabación">
              <Icon name="pause" /> Pausar
            </button>
          )}
          {rec.state === 'paused' && (
            <button className="btn btn-primary" onClick={resumeRecording} aria-label="Reanudar grabación">
              <Icon name="play" /> Reanudar
            </button>
          )}
          {(rec.state === 'recording' || rec.state === 'paused') && (
            <button className="btn btn-danger" onClick={() => void finishRecording()} aria-label="Finalizar grabación">
              <Icon name="stop" /> Finalizar
            </button>
          )}
          {rec.state === 'saving' && <span className="muted">Guardando…</span>}
          <button className="btn btn-icon switch-btn" onClick={switchCamera} disabled={busy} aria-label="Cambiar de cámara" title="Cambiar de cámara">
            <Icon name="switch" />
          </button>
          <MicMeter stream={camera.stream} />
        </div>

        {script ? (
          <PrompterControls scroller={scroller} speed={settings.speed} onSpeed={(v) => update({ speed: v })} content={script.content} compact />
        ) : (
          <p className="muted small">Elige un guion arriba para ver el texto sobre la cámara.</p>
        )}

        {rec.error && <p className="error-text small">{rec.error}</p>}
      </footer>
    </div>
  );
}

function Field2({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      {children}
    </div>
  );
}

function StatusBlock({ camera, recState }: { camera: Camera; recState: string }) {
  const a = camera.applied;
  return (
    <div className="status-block">
      <div className="row-between">
        <span>Permiso de cámara</span>
        <span className="badge">{camera.permission === 'granted' ? 'Concedido' : camera.permission === 'denied' ? 'Denegado' : camera.permission === 'prompt' ? 'Pendiente' : 'Sin verificar'}</span>
      </div>
      <div className="row-between">
        <span>Estado</span>
        <span className="badge">{recState === 'idle' ? 'Listo' : recState}</span>
      </div>
      {a && (
        <p className="small muted">
          Capturando {a.width}×{a.height}
          {a.fps ? ` a ${a.fps} fps` : ''}
          {a.videoLabel ? ` · ${a.videoLabel}` : ''}
        </p>
      )}
    </div>
  );
}
