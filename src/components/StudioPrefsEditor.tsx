import { useMemo } from 'react';
import { supportedFormats, type ResolutionPreset } from '../lib/media';
import type { FormatPref, StudioPrefs } from '../lib/settings';
import { formatBytes } from '../lib/text';
import type { Camera } from '../hooks/useCamera';
import { Field, Segmented, Toggle } from './ui';

export function StudioPrefsEditor({
  prefs,
  onChange,
  camera,
  preset,
  disabled,
}: {
  prefs: StudioPrefs;
  onChange: (p: Partial<StudioPrefs>) => void;
  camera: Camera;
  preset: ResolutionPreset;
  disabled: boolean;
}) {
  const formats = useMemo(() => supportedFormats(), []);
  const estimatePerMinute = ((preset.bitrate + 192_000) * 60) / 8;

  return (
    <div className="prefs">
      <Field label="Cámara">
        <select
          className="select"
          value={prefs.deviceId}
          disabled={disabled}
          onChange={(e) => onChange({ deviceId: e.target.value })}
        >
          <option value="">Predeterminada ({prefs.facing === 'user' ? 'frontal' : 'trasera'})</option>
          {camera.devices.video.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Cámara ${i + 1}`}
            </option>
          ))}
        </select>
      </Field>

      <div className="row-between">
        <span className="field-label">Cambiar cámara</span>
        <Segmented
          label="Cámara frontal o trasera"
          value={prefs.facing}
          options={[
            { value: 'user', label: 'Frontal' },
            { value: 'environment', label: 'Trasera' },
          ]}
          onChange={(v) => onChange({ facing: v, deviceId: '' })}
        />
      </div>

      <Field label="Micrófono">
        <select
          className="select"
          value={prefs.audioDeviceId}
          disabled={disabled}
          onChange={(e) => onChange({ audioDeviceId: e.target.value })}
        >
          <option value="">Predeterminado</option>
          {camera.devices.audio.map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `Micrófono ${i + 1}`}
            </option>
          ))}
        </select>
      </Field>

      <div className="row-between">
        <span className="field-label">Resolución</span>
        <Segmented
          label="Resolución"
          value={prefs.height}
          options={[
            { value: 1080, label: '1080p' },
            { value: 720, label: '720p' },
          ]}
          onChange={(v) => onChange({ height: v })}
        />
      </div>

      <div className="row-between">
        <span className="field-label">Cuadros por segundo</span>
        <Segmented
          label="FPS"
          value={prefs.fps}
          options={[
            { value: 60, label: '60 fps' },
            { value: 30, label: '30 fps' },
          ]}
          onChange={(v) => onChange({ fps: v })}
        />
      </div>

      <Field label="Formato" hint={formats.length ? undefined : 'Sin formatos compatibles'}>
        <select className="select" value={prefs.format} disabled={disabled} onChange={(e) => onChange({ format: e.target.value as FormatPref })}>
          <option value="auto">Automático (MP4 recomendado)</option>
          {formats.some((f) => f.ext === 'webm') && <option value="webm">WebM</option>}
          {formats.some((f) => f.ext === 'mp4') && <option value="mp4">MP4</option>}
        </select>
      </Field>
      <p className="muted small">MP4 (H.264 + AAC) es el formato más compatible con editores de video, móviles y redes sociales.</p>

      <Field
        label="Tasa de bits (Mbps)"
        hint={prefs.bitrateMbps > 0 ? undefined : `Automática: ${(preset.bitrate / 1_000_000).toFixed(0)} Mbps`}
      >
        <input
          type="number"
          className="input"
          min={0}
          max={25}
          step={1}
          value={prefs.bitrateMbps}
          disabled={disabled}
          onChange={(e) => onChange({ bitrateMbps: Math.max(0, Math.min(25, Number(e.target.value) || 0)) })}
        />
      </Field>
      <p className="muted small">Aprox. {formatBytes(estimatePerMinute)} por minuto con la configuración actual.</p>

      <div className="row-between">
        <span>Cuenta regresiva 3-2-1</span>
        <Toggle label="Cuenta regresiva" checked={prefs.countdown} onChange={(v) => onChange({ countdown: v })} />
      </div>
      <div className="row-between">
        <span>Iniciar texto al grabar</span>
        <Toggle label="Iniciar texto al grabar" checked={prefs.autoScroll} onChange={(v) => onChange({ autoScroll: v })} />
      </div>
      <Field label={`Retraso de lectura: ${prefs.startDelay} s`}>
        <input
          type="range"
          className="range"
          min={0}
          max={10}
          value={prefs.startDelay}
          onChange={(e) => onChange({ startDelay: Number(e.target.value) })}
        />
      </Field>
    </div>
  );
}
