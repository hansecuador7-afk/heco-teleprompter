/**
 * Prueba de extremo a extremo de grabación, descarga y conversión de formatos.
 *
 * Usa el Chrome instalado en el sistema (no descarga navegadores) con cámara y micrófono
 * simulados. Sirve `dist/` en localhost, así que antes hay que compilar:
 *
 *   npm run build
 *   node e2e/export-formats.e2e.mjs
 *
 * Variables opcionales: CHROME_PATH (ruta a Chrome/Chromium/Edge) y HEADED=1 para ver la ventana.
 */
import { chromium } from 'playwright-core';
import { spawnSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const shotDir = process.env.E2E_SHOTS || path.join(os.tmpdir(), 'heco-e2e-shots');
fs.mkdirSync(shotDir, { recursive: true });

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error('No se encontró Chrome/Edge. Define CHROME_PATH con la ruta del navegador.');
  return found;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
  '.json': 'application/json',
};

function startServer() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer((req, res) => {
      try {
        const url = new URL(req.url, 'http://localhost');
        let rel = decodeURIComponent(url.pathname);
        if (rel === '/' || rel === '') rel = '/index.html';
        const file = path.join(dist, rel);
        if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
          res.writeHead(404).end('not found');
          return;
        }
        res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
      } catch (e) {
        res.writeHead(500).end(String(e));
      }
    });
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => resolve({ srv, port: srv.address().port }));
  });
}

const checks = [];
function check(name, condition, detail = '') {
  checks.push({ name, ok: !!condition, detail });
  console.log(`${condition ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!condition) throw new Error(`Comprobación fallida: ${name} ${detail}`);
}

function assertMediaFile(buf, ext) {
  const info = { ext, size: buf.length };
  if (ext === 'webm') {
    info.head = buf.subarray(0, 4).toString('hex');
    check('WEBM tiene cabecera EBML', buf.length > 1000 && buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3, `${buf.length} bytes`);
  } else if (ext === 'mp4') {
    check('MP4 tiene caja ftyp', buf.length > 1000 && buf.subarray(4, 8).toString('latin1') === 'ftyp', `${buf.length} bytes`);
    check('MP4 contiene video H.264 (avc1)', buf.includes(Buffer.from('avc1', 'latin1')));
    check('MP4 contiene audio AAC (mp4a)', buf.includes(Buffer.from('mp4a', 'latin1')));
  } else if (ext === 'wav') {
    const riff = buf.subarray(0, 4).toString('latin1');
    const wave = buf.subarray(8, 12).toString('latin1');
    const data = buf.subarray(36, 40).toString('latin1');
    const channels = buf.readUInt16LE(22);
    const rate = buf.readUInt32LE(24);
    const bits = buf.readUInt16LE(34);
    const dataSize = buf.readUInt32LE(40);
    info.wav = { riff, wave, data, channels, rate, bits, dataSize, seconds: Math.round((dataSize / (rate * channels * (bits / 8))) * 100) / 100 };
    check('WAV tiene cabecera RIFF/WAVE/data', riff === 'RIFF' && wave === 'WAVE' && data === 'data' && dataSize === buf.length - 44, JSON.stringify(info.wav));
    check('WAV es PCM de 16 bits a 48 kHz', bits === 16 && rate === 48000 && (channels === 1 || channels === 2), JSON.stringify(info.wav));
    check('WAV dura aproximadamente lo grabado', info.wav.seconds > 1.5 && info.wav.seconds < 60, `${info.wav.seconds} s`);
  }
  return info;
}

/**
 * Analiza el video con ffprobe si está instalado. Devuelve null cuando no lo está
 * (por ejemplo, en un equipo sin FFmpeg), para que la prueba siga funcionando.
 */
function probeVideoWithFfmpeg(buf, ext) {
  const available = spawnSync('ffprobe', ['-version'], { encoding: 'utf8' });
  if (available.error || available.status !== 0) return null;
  const file = path.join(os.tmpdir(), `heco-probe-${process.pid}-${Date.now()}.${ext}`);
  fs.writeFileSync(file, buf);
  try {
    const meta = spawnSync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=codec_name,avg_frame_rate,r_frame_rate,nb_frames,duration',
        '-show_entries', 'format=duration',
        '-of', 'json',
        file,
      ],
      { encoding: 'utf8' },
    );
    const frames = spawnSync(
      'ffprobe',
      ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', file],
      { encoding: 'utf8' },
    );
    const json = JSON.parse(meta.stdout || '{}');
    const stream = json.streams?.[0] ?? {};
    const ts = (frames.stdout || '')
      .trim()
      .split(/\r?\n/)
      .map(Number)
      .filter((n) => Number.isFinite(n));
    const deltas = ts.slice(1).map((v, i) => v - ts[i]);
    const [num, den] = String(stream.avg_frame_rate || '0/1').split('/').map(Number);
    const avgFps = den ? num / den : 0;
    return {
      codec: stream.codec_name,
      avgFps: Math.round(avgFps * 100) / 100,
      frames: ts.length,
      duration: Number(json.format?.duration ?? stream.duration ?? 0),
      maxDelta: deltas.length ? Math.max(...deltas) : Infinity,
      medianDelta: deltas.length ? [...deltas].sort((a, b) => a - b)[Math.floor(deltas.length / 2)] : Infinity,
    };
  } finally {
    fs.unlinkSync(file);
  }
}

async function inspectMediaInPage(page, buf, mime) {
  return page.evaluate(
    async ({ b64, mime }) => {
      const bin = atob(b64);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      const blob = new Blob([arr], { type: mime });
      const url = URL.createObjectURL(blob);
      const v = document.createElement('video');
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      v.src = url;
      document.body.appendChild(v);
      try {
        await new Promise((res, rej) => {
          v.onloadedmetadata = res;
          v.onerror = () => rej(new Error('error al cargar el video'));
          setTimeout(() => rej(new Error('tiempo agotado cargando metadatos')), 8000);
        });
        const duration = v.duration;
        v.currentTime = Math.min(0.6, Number.isFinite(duration) ? duration / 2 : 0.6);
        await new Promise((res) => {
          v.onseeked = res;
          setTimeout(res, 2500);
        });
        const c = document.createElement('canvas');
        c.width = 64;
        c.height = 36;
        const cx = c.getContext('2d');
        cx.drawImage(v, 0, 0, 64, 36);
        const d = cx.getImageData(0, 0, 64, 36).data;
        let sum = 0;
        let sum2 = 0;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) {
          const y = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          sum += y;
          sum2 += y * y;
          n++;
        }
        const mean = sum / n;
        let audio = null;
        const ac = new AudioContext();
        try {
          const audioBuf = await ac.decodeAudioData(arr.slice().buffer);
          let sq = 0;
          let cnt = 0;
          for (let ch = 0; ch < audioBuf.numberOfChannels; ch++) {
            const data = audioBuf.getChannelData(ch);
            for (let i = 0; i < data.length; i += 11) {
              sq += data[i] * data[i];
              cnt++;
            }
          }
          audio = {
            channels: audioBuf.numberOfChannels,
            sampleRate: audioBuf.sampleRate,
            duration: Math.round(audioBuf.duration * 100) / 100,
            rms: Math.round(Math.sqrt(sq / cnt) * 1000) / 1000,
          };
        } catch (e) {
          audio = { error: String(e) };
        } finally {
          await ac.close().catch(() => undefined);
        }
        return {
          duration: Number.isFinite(duration) ? Math.round(duration * 100) / 100 : String(duration),
          width: v.videoWidth,
          height: v.videoHeight,
          frameMean: Math.round(mean),
          frameStd: Math.round(Math.sqrt(Math.max(0, sum2 / n - mean * mean))),
          audio,
        };
      } finally {
        v.remove();
        URL.revokeObjectURL(url);
      }
    },
    { b64: buf.toString('base64'), mime },
  );
}

async function main() {
  if (!fs.existsSync(path.join(dist, 'index.html'))) throw new Error('No existe dist/index.html. Ejecuta antes: npm run build');
  const { srv, port } = await startServer();
  const base = `http://127.0.0.1:${port}/`;

  const browser = await chromium.launch({
    executablePath: findChrome(),
    headless: !process.env.HEADED,
    args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'],
  });

  const errors = [];
  try {
    const ctx = await browser.newContext({ acceptDownloads: true, serviceWorkers: 'block', viewport: { width: 1280, height: 1000 } });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' && !/ERR_REQUEST_RANGE_NOT_SATISFIABLE/.test(m.text())) errors.push(`console: ${m.text()}`);
    });

    // 1. Grabar desde el estudio con cámara simulada
    await page.goto(`${base}#/estudio`);
    const recordBtn = page.locator('button.btn-record');
    await recordBtn.waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(() => {
      const b = document.querySelector('button.btn-record');
      return !!b && !b.disabled;
    }, null, { timeout: 20000 });
    await page.waitForTimeout(1500); // deja que la vista previa y el codificador se estabilicen
    await recordBtn.click();

    const badge = page.locator('.rec-badge');
    await badge.waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => document.querySelector('.rec-badge')?.textContent?.includes('REC'), null, { timeout: 5000 });
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Pausar grabación' }).click();
    await page.waitForTimeout(900);
    const pausedText = (await badge.textContent()) ?? '';
    check('La pausa se muestra en el indicador', /PAUSA/.test(pausedText), pausedText.trim());
    await page.getByRole('button', { name: 'Reanudar grabación' }).click();
    await page.waitForTimeout(1600);
    const recText = (await badge.textContent()) ?? '';
    check('La grabación avanza y muestra REC', /REC/.test(recText), recText.trim());

    // Bloquea el hilo principal a propósito: el grabador debe rellenar los cuadros que
    // falten sin saltarse marcas de tiempo (el archivo tiene que seguir siendo de tasa fija).
    await page.evaluate(() => {
      const end = performance.now() + 700;
      while (performance.now() < end) {
        // espera ocupada
      }
    });
    await page.waitForTimeout(500);

    await page.getByRole('button', { name: 'Finalizar grabación' }).click();
    await page.waitForURL(/#\/grabaciones\/rec_/, { timeout: 20000 });
    await page.locator('video.player').waitFor({ state: 'visible', timeout: 15000 });
    const heading = page.locator('h1');
    const recName = (await heading.textContent()) ?? '';
    check('La grabación se guarda y abre su ficha', recName.startsWith('Grabación'), recName);
    await page.getByRole('button', { name: /^Descargar MP4$/ }).waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('.export-option button')].find((x) => /Descargar MP4/.test(x.textContent || ''));
      return !!b && !b.disabled;
    }, null, { timeout: 15000 });

    const optionTitles = await page.locator('.export-option-head strong').allTextContents();
    check('Se ofrecen MP4 original, WebM y Audio WAV', JSON.stringify(optionTitles) === JSON.stringify(['MP4 original', 'WebM', 'Audio WAV']), optionTitles.join(' | '));
    const shownDuration = await page.evaluate(() => {
      const row = [...document.querySelectorAll('.info-row')].find((r) => r.querySelector('dt')?.textContent === 'Duración');
      const parts = (row?.querySelector('dd')?.textContent ?? '0:00').split(':').map(Number).reverse();
      return (parts[0] || 0) + (parts[1] || 0) * 60 + (parts[2] || 0) * 3600;
    });

    // 2. Descargar el original (MP4 H.264/AAC grabado con WebCodecs)
    let [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.getByRole('button', { name: /^Descargar MP4$/ }).click()]);
    check('La descarga del original no se queda colgada', (await download.failure()) === null);
    const origName = download.suggestedFilename();
    const origPath = await download.path();
    const origBuf = fs.readFileSync(origPath);
    check('Nombre de archivo válido en todos los sistemas', /\.mp4$/.test(origName) && !/[\\/:*?"<>|]/.test(origName), origName);
    check('El MP4 grabado es H.264 + AAC', origBuf.includes(Buffer.from('avc1', 'latin1')) && origBuf.includes(Buffer.from('mp4a', 'latin1')) && origBuf.indexOf('moov') < origBuf.indexOf('mdat'), `${origBuf.length} bytes`);
    const origInfo = await inspectMediaInPage(page, origBuf, 'video/mp4');
    check(
      'El MP4 grabado se reproduce con imagen y sonido',
      origInfo.width > 0 && origInfo.height > 0 && origInfo.frameStd > 2 && origInfo.audio?.rms > 0.001 && origInfo.audio?.error === undefined,
      JSON.stringify(origInfo),
    );
    check('La duración del MP4 es finita y coincide con lo grabado', typeof origInfo.duration === 'number' && Math.abs(origInfo.duration - shownDuration) <= 1, `${origInfo.duration} s vs ficha ${shownDuration} s`);
    const origProbe = probeVideoWithFfmpeg(origBuf, 'mp4');
    if (origProbe) {
      const frameDur = 1 / origProbe.avgFps;
      check(
        'El video grabado es H.264 de tasa fija (sin saltos de tiempo)',
        origProbe.codec === 'h264' && origProbe.frames > 30 && origProbe.maxDelta <= frameDur * 1.5,
        JSON.stringify(origProbe),
      );
    } else {
      console.log('AVISO  ffprobe no está instalado; se omite la comprobación de tasa fija');
    }
    const baseName = origName.replace(/\.mp4$/, '');

    // 3. Cancelar una conversión a mitad
    let downloadCount = 0;
    page.on('download', () => downloadCount++);
    await page.getByRole('button', { name: /^Convertir a WebM$/ }).click();
    await page.locator('.export-progress').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(250);
    await page.getByRole('button', { name: 'Cancelar conversión' }).click();
    await page.locator('.export-progress').waitFor({ state: 'hidden', timeout: 10000 });
    await page.waitForTimeout(900);
    const cancelToast = await page.locator('.toast, [role="status"]').allTextContents();
    check('Cancelar la conversión no descarga nada y reactiva los botones', !cancelToast.some((t) => /Descarga iniciada/.test(t)) && (await page.getByRole('button', { name: /^Convertir a WebM$/ }).isEnabled()));
    const beforeWebmDownloads = downloadCount;

    // 4. Convertir a WebM: descarga automática, resultado reutilizable
    [download] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.getByRole('button', { name: /^Convertir a WebM$/ }).click()]);
    check('La conversión a WebM descarga el archivo automáticamente', (await download.failure()) === null && downloadCount === beforeWebmDownloads + 1);
    const webmName = download.suggestedFilename();
    const webmPath = await download.path();
    const webmBuf = fs.readFileSync(webmPath);
    check('El WebM conserva el nombre base saneado', webmName === `${baseName}.webm`, webmName);
    assertMediaFile(webmBuf, 'webm');
    const webmInfo = await inspectMediaInPage(page, webmBuf, 'video/webm');
    check('El WebM convertido se reproduce con imagen y sonido', webmInfo.width > 0 && webmInfo.height > 0 && webmInfo.frameStd > 2 && webmInfo.audio?.rms > 0.001 && webmInfo.audio?.error === undefined, JSON.stringify(webmInfo));
    await page.locator('.export-result').waitFor({ state: 'visible', timeout: 10000 });
    const resultText = (await page.locator('.export-result').textContent()) ?? '';
    check('La ficha muestra el WebM listo para volver a descargar', resultText.includes(`${baseName}.webm`) && /Descargar de nuevo/.test(resultText), resultText.replace(/\s+/g, ' ').trim());
    await page.screenshot({ path: path.join(shotDir, 'detalle-webm.png'), fullPage: true });

    // 5. Descargar de nuevo el WebM desde el resultado
    [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.getByRole('button', { name: /Descargar de nuevo/ }).click()]);
    check('Volver a descargar el WebM funciona y conserva el tamaño', (await download.failure()) === null && download.suggestedFilename() === webmName && fs.statSync(await download.path()).size === webmBuf.length);

    // 6. Extraer audio WAV
    [download] = await Promise.all([page.waitForEvent('download', { timeout: 25000 }), page.getByRole('button', { name: /Extraer audio WAV/ }).click()]);
    check('La extracción de audio WAV descarga automáticamente', (await download.failure()) === null);
    const wavName = download.suggestedFilename();
    const wavBuf = fs.readFileSync(await download.path());
    check('El WAV conserva el nombre base saneado', wavName === `${baseName}.wav`, wavName);
    assertMediaFile(wavBuf, 'wav');
    const wavSeconds = wavBuf.readUInt32LE(40) / (wavBuf.readUInt32LE(24) * wavBuf.readUInt16LE(22) * 2);
    check('El WAV dura lo mismo que la grabación mostrada en la ficha', Math.abs(wavSeconds - shownDuration) <= 1.5, `WAV ${wavSeconds.toFixed(2)} s vs ficha ${shownDuration} s`);
    const wavInfo = await inspectMediaInPage(page, wavBuf, 'audio/wav');
    check('El WAV descargado contiene la voz (audio no silencioso)', wavInfo.audio?.rms > 0.001 && wavInfo.audio?.error === undefined, JSON.stringify(wavInfo.audio));
    await page.screenshot({ path: path.join(shotDir, 'detalle-wav.png'), fullPage: true });

    // 7. Descargar desde la lista de grabaciones
    await page.getByRole('link', { name: /Mis grabaciones/ }).click();
    await page.waitForURL(/#\/grabaciones$/);
    const item = page.locator('.rec-item').first();
    await item.waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(300);
    [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), item.getByRole('button', { name: /Descargar/ }).click()]);
    const listName = download.suggestedFilename();
    const listBuf = fs.readFileSync(await download.path());
    check('Descargar desde la lista funciona a la primera sin colgarse', (await download.failure()) === null && listName === origName && listBuf.length === origBuf.length, `${listName} · ${listBuf.length} bytes`);

    // 8. Recargar la ficha (lee el video de IndexedDB) y descargar el original de nuevo
    await item.getByRole('link', { name: 'Ver' }).click();
    await page.waitForURL(/#\/grabaciones\/rec_/);
    await page.getByRole('button', { name: /^Descargar MP4$/ }).waitFor({ state: 'visible', timeout: 15000 });
    await page.reload();
    await page.getByRole('button', { name: /^Descargar MP4$/ }).waitFor({ state: 'visible', timeout: 15000 });
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('.export-option button')].find((x) => /Descargar MP4/.test(x.textContent || ''));
      return !!b && !b.disabled;
    }, null, { timeout: 15000 });
    [download] = await Promise.all([page.waitForEvent('download', { timeout: 15000 }), page.getByRole('button', { name: /^Descargar MP4$/ }).click()]);
    const reloadBuf = fs.readFileSync(await download.path());
    check('Tras recargar la ficha, la descarga del original sigue funcionando', (await download.failure()) === null && reloadBuf.length === origBuf.length && download.suggestedFilename() === origName);

    // 9. Comprobar el diseño en móvil (vertical)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(shotDir, 'detalle-movil.png'), fullPage: true });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    check('La ficha no desborda horizontalmente en móvil (390 px)', !overflow);

    // 10. Grabar en WebM (respaldo con MediaRecorder) y convertir a MP4 (dirección inversa)
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.evaluate(() => {
      const key = 'heco-teleprompter:settings';
      const cur = JSON.parse(localStorage.getItem(key) || '{}');
      cur.studio = { ...(cur.studio || {}), format: 'webm', countdown: false };
      localStorage.setItem(key, JSON.stringify(cur));
    });
    await page.goto(`${base}#/estudio`);
    await page.reload();
    await page.locator('button.btn-record').waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(() => {
      const b = document.querySelector('button.btn-record');
      return !!b && !b.disabled;
    }, null, { timeout: 20000 });
    await page.waitForTimeout(1800);
    await page.locator('button.btn-record').click();
    await page.locator('.rec-badge').waitFor({ state: 'visible', timeout: 10000 });
    await page.waitForTimeout(3000);
    await page.getByRole('button', { name: 'Finalizar grabación' }).click();
    await page.waitForURL(/#\/grabaciones\/rec_/, { timeout: 20000 });
    await page.waitForFunction(() => {
      const b = [...document.querySelectorAll('.export-option button')].find((x) => /Convertir a MP4/.test(x.textContent || ''));
      return !!b && !b.disabled;
    }, null, { timeout: 15000 });
    const webmTitles = await page.locator('.export-option-head strong').allTextContents();
    check('Al grabar en WebM se ofrecen WEBM original, MP4 y Audio WAV', JSON.stringify(webmTitles) === JSON.stringify(['WEBM original', 'MP4', 'Audio WAV']), webmTitles.join(' | '));
    [download] = await Promise.all([page.waitForEvent('download', { timeout: 40000 }), page.getByRole('button', { name: /^Convertir a MP4$/ }).click()]);
    check('La conversión WebM → MP4 descarga automáticamente', (await download.failure()) === null);
    const mp4ConvName = download.suggestedFilename();
    const mp4ConvBuf = fs.readFileSync(await download.path());
    check('El MP4 convertido lleva extensión .mp4', /\.mp4$/.test(mp4ConvName) && !/[\\/:*?"<>|]/.test(mp4ConvName), mp4ConvName);
    assertMediaFile(mp4ConvBuf, 'mp4');
    const mp4ConvInfo = await inspectMediaInPage(page, mp4ConvBuf, 'video/mp4');
    check('El MP4 convertido se reproduce con imagen y audio', mp4ConvInfo.width > 0 && mp4ConvInfo.height > 0 && mp4ConvInfo.frameStd > 2 && mp4ConvInfo.audio?.rms > 0.001 && mp4ConvInfo.audio?.error === undefined, JSON.stringify(mp4ConvInfo));
    const convProbe = probeVideoWithFfmpeg(mp4ConvBuf, 'mp4');
    if (convProbe) {
      check(
        'El MP4 convertido es H.264 de tasa fija (sin saltos de tiempo)',
        convProbe.codec === 'h264' && convProbe.frames > 30 && convProbe.maxDelta <= (1 / convProbe.avgFps) * 1.5,
        JSON.stringify(convProbe),
      );
    }

    check('Sin errores de JavaScript en la consola', errors.length === 0, errors.slice(0, 5).join(' | '));
    console.log(`\nCapturas en: ${shotDir}`);
    console.log(`\n${checks.filter((c) => c.ok).length}/${checks.length} comprobaciones superadas.`);
  } finally {
    await browser.close();
    srv.close();
  }
}

main().catch((e) => {
  console.error('\nE2E FALLÓ:', e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
