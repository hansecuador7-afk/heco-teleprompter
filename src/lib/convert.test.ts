import { describe, expect, it } from 'vitest';
import {
  EXPORT_MIMES,
  abortError,
  buildExportOptions,
  encodeWav,
  estimateWavBytes,
  isAbortError,
  type AudioBufferLike,
  type ExportCapabilities,
} from './convert';

function fakeAudio(channels: number[][], sampleRate = 48_000): AudioBufferLike {
  return {
    numberOfChannels: channels.length,
    sampleRate,
    length: channels[0]?.length ?? 0,
    getChannelData: (i: number) => Float32Array.from(channels[i]),
  };
}

function ascii(view: DataView, offset: number, length: number): string {
  let s = '';
  for (let i = 0; i < length; i++) s += String.fromCharCode(view.getUint8(offset + i));
  return s;
}

const allCaps: ExportCapabilities = {
  videoMimes: { mp4: ['video/mp4;codecs=avc1,mp4a.40.2'], webm: ['video/webm;codecs=vp9,opus'] },
  canConvertVideo: true,
  canExtractAudio: true,
};

describe('formatos de descarga disponibles', () => {
  it('con una grabación WebM ofrece WebM original, MP4 y audio WAV', () => {
    const options = buildExportOptions('webm', allCaps);
    expect(options.map((o) => o.format)).toEqual(['original', 'mp4', 'wav']);
    expect(options[0]).toMatchObject({ ext: 'webm', original: true, kind: 'direct', title: 'WEBM original' });
    expect(options[1]).toMatchObject({ ext: 'mp4', original: false, kind: 'video', title: 'MP4' });
    expect(options[2]).toMatchObject({ ext: 'wav', original: false, kind: 'audio' });
  });

  it('con una grabación MP4 ofrece MP4 original, WebM y audio WAV', () => {
    const options = buildExportOptions('mp4', allCaps);
    expect(options.map((o) => o.format)).toEqual(['original', 'webm', 'wav']);
    expect(options[0]).toMatchObject({ ext: 'mp4', original: true });
    expect(options[1]).toMatchObject({ ext: 'webm', kind: 'video', title: 'WebM' });
  });

  it('no ofrece un formato de video si el navegador no declara códecs compatibles', () => {
    const caps: ExportCapabilities = { ...allCaps, videoMimes: { mp4: [], webm: ['video/webm'] } };
    expect(buildExportOptions('webm', caps).map((o) => o.format)).toEqual(['original', 'wav']);
  });

  it('no ofrece conversión de video si no hay captureStream, ni WAV si no hay Web Audio', () => {
    const caps: ExportCapabilities = { ...allCaps, canConvertVideo: false, canExtractAudio: false };
    expect(buildExportOptions('webm', caps).map((o) => o.format)).toEqual(['original']);
  });

  it('el archivo original siempre está disponible', () => {
    const caps: ExportCapabilities = {
      videoMimes: { mp4: [], webm: [] },
      canConvertVideo: false,
      canExtractAudio: true,
    };
    const options = buildExportOptions('webm', caps);
    expect(options[0].original).toBe(true);
    expect(options[0].ext).toBe('webm');
  });
});

describe('códecs candidatos', () => {
  it('prioriza MP4 con H.264 + AAC y WebM con VP9 + Opus', () => {
    expect(EXPORT_MIMES.mp4[0]).toBe('video/mp4;codecs=avc1,mp4a.40.2');
    expect(EXPORT_MIMES.mp4).toContain('video/mp4');
    expect(EXPORT_MIMES.webm).toEqual(['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm']);
  });
});

describe('encodeWav', () => {
  it('escribe una cabecera RIFF/WAVE válida y las muestras PCM de 16 bits', async () => {
    const blob = encodeWav(
      fakeAudio([
        [0, 0.5, -0.5],
        [-1, 1, 0],
      ]),
    );
    expect(blob.type).toBe('audio/wav');
    const view = new DataView(await blob.arrayBuffer());
    const dataSize = 3 * 2 * 2;

    expect(ascii(view, 0, 4)).toBe('RIFF');
    expect(view.getUint32(4, true)).toBe(36 + dataSize);
    expect(ascii(view, 8, 4)).toBe('WAVE');
    expect(ascii(view, 12, 4)).toBe('fmt ');
    expect(view.getUint32(16, true)).toBe(16);
    expect(view.getUint16(20, true)).toBe(1); // PCM
    expect(view.getUint16(22, true)).toBe(2); // estéreo
    expect(view.getUint32(24, true)).toBe(48_000);
    expect(view.getUint32(28, true)).toBe(48_000 * 4);
    expect(view.getUint16(32, true)).toBe(4);
    expect(view.getUint16(34, true)).toBe(16);
    expect(ascii(view, 36, 4)).toBe('data');
    expect(view.getUint32(40, true)).toBe(dataSize);
    expect(blob.size).toBe(44 + dataSize);

    expect(view.getInt16(44, true)).toBe(0);
    expect(view.getInt16(46, true)).toBe(-32768);
    expect(view.getInt16(48, true)).toBe(Math.round(0.5 * 0x7fff));
    expect(view.getInt16(50, true)).toBe(32767);
    expect(view.getInt16(52, true)).toBe(Math.round(-0.5 * 0x8000));
    expect(view.getInt16(54, true)).toBe(0);
  });

  it('limita valores fuera de rango y trata NaN como silencio', async () => {
    const view = new DataView(
      await encodeWav(
        fakeAudio([
          [2, -3, Number.NaN, Number.POSITIVE_INFINITY],
        ]),
      ).arrayBuffer(),
    );
    expect(view.getUint16(22, true)).toBe(1); // mono
    expect(view.getInt16(44, true)).toBe(32767);
    expect(view.getInt16(46, true)).toBe(-32768);
    expect(view.getInt16(48, true)).toBe(0);
    expect(view.getInt16(50, true)).toBe(0);
  });

  it('mezcla a lo sumo dos canales aunque el audio tenga más', async () => {
    const blob = encodeWav(
      fakeAudio([
        [0.25, 0.25],
        [-0.25, -0.25],
        [1, 1],
      ]),
    );
    const view = new DataView(await blob.arrayBuffer());
    expect(view.getUint16(22, true)).toBe(2);
    expect(blob.size).toBe(44 + 2 * 2 * 2);
    expect(view.getInt16(46, true)).toBe(Math.round(-0.25 * 0x8000));
  });

  it('estima el tamaño del WAV a 48 kHz estéreo y 16 bits', () => {
    expect(estimateWavBytes(60_000)).toBe(44 + 60 * 48_000 * 2 * 2);
    expect(estimateWavBytes(0)).toBe(44);
    expect(estimateWavBytes(-500)).toBe(44);
  });
});

describe('cancelación', () => {
  it('reconoce errores de cancelación', () => {
    const err = abortError();
    expect(err.name).toBe('AbortError');
    expect(isAbortError(err)).toBe(true);
    expect(isAbortError(new Error('otra cosa'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});
