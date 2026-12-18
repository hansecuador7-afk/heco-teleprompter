// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isCanvasCaptureSupported, startCanvasCapture } from './canvasRecorder';
import { recordingFps } from './media';

class FakeMediaStream {
  getVideoTracks() {
    return [];
  }
  getAudioTracks() {
    return [];
  }
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(HTMLCanvasElement.prototype, 'captureStream');
});

describe('respaldo de grabación con lienzo', () => {
  it('elige 30 fps si la cámara no entrega más de 45 fps reales', () => {
    expect(recordingFps(30, 20)).toBe(30);
    expect(recordingFps(60, 29.97)).toBe(30);
    expect(recordingFps(60, 30)).toBe(30);
    expect(recordingFps(60, 48)).toBe(60);
    expect(recordingFps(60, 60)).toBe(60);
    expect(recordingFps(60, undefined)).toBe(60);
    expect(recordingFps(60, Number.NaN)).toBe(60);
  });

  it('solo se activa si el navegador puede capturar un canvas', () => {
    expect(isCanvasCaptureSupported()).toBe(false);
    Object.defineProperty(HTMLCanvasElement.prototype, 'captureStream', {
      value: () => new FakeMediaStream(),
      configurable: true,
      writable: true,
    });
    expect(isCanvasCaptureSupported()).toBe(true);
  });

  it('rechaza el inicio si el stream no tiene video', async () => {
    const stream = new FakeMediaStream() as unknown as MediaStream;
    await expect(startCanvasCapture({ stream, width: 1920, height: 1080, fps: 30 })).rejects.toThrow(/video/i);
  });
});
