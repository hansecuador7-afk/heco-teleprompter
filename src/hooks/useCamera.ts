import { useCallback, useEffect, useRef, useState } from 'react';
import {
  audioConstraints,
  describeMediaError,
  listDevices,
  queryPermission,
  videoConstraints,
  type PermissionUi,
  type ResolutionPreset,
} from '../lib/media';
import type { Facing } from '../lib/settings';

export interface CameraConfig {
  preset: ResolutionPreset;
  deviceId: string;
  audioDeviceId: string;
  facing: Facing;
  /** Sin micrófono cuando solo se muestra la cámara de referencia. */
  withAudio?: boolean;
}

export interface AppliedInfo {
  width: number;
  height: number;
  fps: number | null;
  videoLabel: string;
  audioLabel: string;
}

type CameraStatus = 'idle' | 'starting' | 'live' | 'error';

function errorName(e: unknown): string {
  return e instanceof Error ? e.name : '';
}

/** Gestiona el stream de cámara y micrófono. Cada arranque invalida los anteriores (evita fugas en StrictMode). */
export function useCamera() {
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [applied, setApplied] = useState<AppliedInfo | null>(null);
  const [devices, setDevices] = useState<{ video: MediaDeviceInfo[]; audio: MediaDeviceInfo[] }>({ video: [], audio: [] });
  const [permission, setPermission] = useState<PermissionUi>('unknown');
  const [status, setStatus] = useState<CameraStatus>('idle');
  const [error, setError] = useState<string | null>(null);

  const sessionRef = useRef(0);
  const streamRef = useRef<MediaStream | null>(null);

  const refreshDevices = useCallback(async () => {
    try {
      setDevices(await listDevices());
    } catch {
      /* enumerar dispositivos puede fallar en navegadores restringidos */
    }
  }, []);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  const stop = useCallback(() => {
    sessionRef.current++;
    releaseStream();
    setStream(null);
    setApplied(null);
    setStatus('idle');
  }, [releaseStream]);

  const start = useCallback(
    async (cfg: CameraConfig) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('error');
        setError('Este navegador no permite usar la cámara. Usa Safari, Chrome o Edge actualizados, con HTTPS.');
        return;
      }
      const session = ++sessionRef.current;
      releaseStream();
      setStream(null);
      setStatus('starting');
      setError(null);

      const request = (video: MediaTrackConstraints, audio: MediaTrackConstraints | false) =>
        navigator.mediaDevices.getUserMedia({ video, audio });

      try {
        let s: MediaStream;
        try {
          s = await request(
            videoConstraints(cfg.preset, { deviceId: cfg.deviceId || undefined, facing: cfg.facing }),
            cfg.withAudio === false ? false : audioConstraints(cfg.audioDeviceId || undefined),
          );
        } catch (e) {
          // Dispositivo elegido ya no disponible: se vuelve a pedir el predeterminado.
          if (errorName(e) !== 'OverconstrainedError') throw e;
          s = await request(
            videoConstraints(cfg.preset, { facing: cfg.facing }),
            cfg.withAudio === false ? false : audioConstraints(),
          );
        }

        if (session !== sessionRef.current) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = s;
        setStream(s);
        const vt = s.getVideoTracks()[0];
        const st = vt?.getSettings();
        setApplied({
          width: st?.width ?? 0,
          height: st?.height ?? 0,
          fps: st?.frameRate ? Math.round(st.frameRate) : null,
          videoLabel: vt?.label ?? '',
          audioLabel: s.getAudioTracks()[0]?.label ?? '',
        });
        vt?.addEventListener('ended', () => {
          if (session !== sessionRef.current) return;
          setStatus('error');
          setError('La cámara se desconectó o el sistema la detuvo. Vuelve a iniciarla.');
          setStream(null);
        });
        setPermission('granted');
        setStatus('live');
        void refreshDevices();
      } catch (e) {
        if (session !== sessionRef.current) return;
        setStatus('error');
        setError(describeMediaError(e));
        if (errorName(e) === 'NotAllowedError') setPermission('denied');
      }
    },
    [refreshDevices, releaseStream],
  );

  useEffect(() => {
    void refreshDevices();
    void queryPermission('camera').then(setPermission);
    const md = navigator.mediaDevices;
    md?.addEventListener?.('devicechange', refreshDevices);
    return () => md?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices]);

  useEffect(
    () => () => {
      sessionRef.current++;
      releaseStream();
    },
    [releaseStream],
  );

  return { stream, applied, devices, permission, status, error, start, stop, refreshDevices };
}

export type Camera = ReturnType<typeof useCamera>;
