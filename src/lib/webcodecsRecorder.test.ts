// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { isChromiumBrowser, isWebCodecsRecordingSupported } from './webcodecsRecorder';

function setNavigator(ua: string, maxTouchPoints = 0) {
  Object.defineProperty(window.navigator, 'userAgent', { value: ua, configurable: true });
  Object.defineProperty(window.navigator, 'maxTouchPoints', { value: maxTouchPoints, configurable: true });
}

function stubWebCodecs(on: boolean) {
  for (const name of ['VideoEncoder', 'AudioEncoder', 'VideoFrame', 'AudioData']) {
    vi.stubGlobal(name, on ? class {} : undefined);
  }
}

const UA = {
  chromeWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Mobile Safari/537.36',
  edgeWindows:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/159.0.0.0 Safari/537.36 Edg/159.0.0.0',
  safariMac:
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15',
  iphone:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
  chromeIos:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/159.0.0.0 Mobile/15E148 Safari/604.1',
  firefox:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:150.0) Gecko/20100101 Firefox/150.0',
};

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window.navigator, 'userAgent');
  Reflect.deleteProperty(window.navigator, 'maxTouchPoints');
});

describe('detección de navegador para WebCodecs', () => {
  it('reconoce Chrome y Edge como Chromium', () => {
    setNavigator(UA.chromeWindows);
    expect(isChromiumBrowser()).toBe(true);
    setNavigator(UA.chromeAndroid);
    expect(isChromiumBrowser()).toBe(true);
    setNavigator(UA.edgeWindows);
    expect(isChromiumBrowser()).toBe(true);
  });

  it('excluye Safari de escritorio, Firefox y todos los navegadores de iPhone/iPad', () => {
    setNavigator(UA.safariMac);
    expect(isChromiumBrowser()).toBe(false);
    setNavigator(UA.firefox);
    expect(isChromiumBrowser()).toBe(false);
    setNavigator(UA.iphone);
    expect(isChromiumBrowser()).toBe(false);
    setNavigator(UA.chromeIos);
    expect(isChromiumBrowser()).toBe(false);
    // iPadOS con «sitio de escritorio» se presenta como Mac con pantalla táctil.
    setNavigator(UA.safariMac, 5);
    expect(isChromiumBrowser()).toBe(false);
  });

  it('no usa WebCodecs en iPhone/Safari aunque el navegador exponga las APIs', () => {
    stubWebCodecs(true);
    setNavigator(UA.iphone);
    expect(isWebCodecsRecordingSupported()).toBe(false);
    setNavigator(UA.chromeIos);
    expect(isWebCodecsRecordingSupported()).toBe(false);
    setNavigator(UA.safariMac);
    expect(isWebCodecsRecordingSupported()).toBe(false);
    setNavigator(UA.firefox);
    expect(isWebCodecsRecordingSupported()).toBe(false);
  });

  it('usa WebCodecs en Chrome cuando las APIs existen y no en caso contrario', () => {
    stubWebCodecs(true);
    setNavigator(UA.chromeWindows);
    expect(isWebCodecsRecordingSupported()).toBe(true);
    stubWebCodecs(false);
    expect(isWebCodecsRecordingSupported()).toBe(false);
  });
});
