/**
 * Comprueba el respaldo para iPhone/iPad/Safari (sin WebCodecs): grabación MP4 con
 * MediaRecorder + lienzo a ritmo regular, pausa/reanudación, reproducción y descarga.
 * Uso: node e2e/ios-fallback.e2e.mjs
 */
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const outDir = path.join(os.tmpdir(), 'heco-ios-fallback');
fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p));
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const srv = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel === '/') rel = '/index.html';
  const file = path.join(dist, rel);
  if (!file.startsWith(dist) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return res.writeHead(404).end('nf');
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;

function ffprobe(args) {
  try {
    return execFileSync('ffprobe', ['-v', 'error', ...args], { encoding: 'utf8' });
  } catch {
    return null;
  }
}

function analyzeFrameTimes(file) {
  const csv = ffprobe(['-select_streams', 'v:0', '-show_entries', 'frame=pts_time', '-of', 'csv=p=0', file]);
  if (!csv) return null;
  const times = csv.split(/\r?\n/).map((s) => Number(s.trim())).filter((n) => Number.isFinite(n));
  const deltas = [];
  for (let i = 1; i < times.length; i++) deltas.push((times[i] - times[i - 1]) * 1000);
  const sorted = [...deltas].sort((a, b) => a - b);
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
  const regular = deltas.length ? deltas.filter((d) => d >= 28 && d <= 38).length / deltas.length : 0;
  return { frames: times.length, duration: deltas.reduce((a, b) => a + b, 0) / 1000, median, max: sorted[sorted.length - 1] ?? 0, regular };
}

let pass = 0;
let fail = 0;
function check(name, ok, detail = '') {
  if (ok) pass++;
  else fail++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
}

const browser = await chromium.launch({ executablePath: chrome, headless: true, args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--mute-audio'] });
const ctx = await browser.newContext({
  acceptDownloads: true,
  serviceWorkers: 'block',
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Mobile/15E148 Safari/604.1',
});
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
await page.addInitScript(() => {
  const key = 'heco-teleprompter:settings';
  const cur = JSON.parse(localStorage.getItem(key) || '{}');
  cur.studio = { ...(cur.studio || {}), format: 'auto', countdown: false, autoScroll: false };
  localStorage.setItem(key, JSON.stringify(cur));
  // Marca si se llegara a construir un VideoEncoder (WebCodecs): en iPhone no debe pasar.
  const VE = window.VideoEncoder;
  if (VE) {
    window.VideoEncoder = new Proxy(VE, {
      construct(t, a) {
        window.__wcUsed = true;
        return new t(...a);
      },
    });
  }
});

try {
  await page.goto(`${base}#/estudio`);
  await page.locator('button.btn-record').waitFor({ state: 'visible', timeout: 20000 });
  await page.waitForFunction(() => {
    const b = document.querySelector('button.btn-record');
    return !!b && !b.disabled;
  }, null, { timeout: 20000 });
  await page.waitForTimeout(1500);
  await page.locator('button.btn-record').click();
  await page.locator('.rec-badge').waitFor({ state: 'visible', timeout: 10000 });
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: 'Pausar grabación' }).click();
  await page.waitForTimeout(1000);
  const pausedBadge = (await page.locator('.rec-badge').textContent()) ?? '';
  check('En iPhone (UA) la pausa se muestra en el indicador', /PAUSA/.test(pausedBadge), pausedBadge.trim());
  await page.getByRole('button', { name: 'Reanudar grabación' }).click();
  await page.waitForTimeout(1600);
  await page.getByRole('button', { name: 'Finalizar grabación' }).click();
  await page.waitForURL(/#\/grabaciones\/rec_/, { timeout: 20000 });
  await page.locator('video.player').waitFor({ state: 'visible', timeout: 15000 });
  await page.waitForFunction(() => {
    const b = [...document.querySelectorAll('.export-option button')].find((x) => /Descargar MP4/.test(x.textContent || ''));
    return !!b && !b.disabled;
  }, null, { timeout: 15000 });

  const titles = await page.locator('.export-option-head strong').allTextContents();
  check('Se ofrece el MP4 original', titles[0] === 'MP4 original', titles.join(' | '));
  const rows = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('.info-row')].map((r) => [r.querySelector('dt')?.textContent, r.querySelector('dd')?.textContent])));
  check('El formato original es MP4', /MP4/.test(rows['Formato original'] || ''), rows['Formato original'] || '');

  const recId = page.url().split('/').pop();
  // En iPhone la descarga usa la hoja de Compartir; aquí se lee el blob de IndexedDB.
  const stored = await page.evaluate(async (id) => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('heco-teleprompter');
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const read = (store, key) => new Promise((resolve, reject) => {
      const tx = db.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result ?? null);
      req.onerror = () => reject(req.error);
    });
    const meta = await read('recordings', id);
    const row = await read('blobs', id);
    const blob = row?.blob ?? null;
    if (!blob) return null;
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { ext: meta?.extension ?? 'mp4', durationMs: meta?.durationMs ?? 0, b64: btoa(bin) };
  }, recId);
  check('La grabación se guarda como MP4', !!stored && stored.ext === 'mp4', stored ? `${stored.b64.length} b64` : 'sin blob');
  if (!stored) throw new Error('No se encontró el blob de la grabación.');
  const buf = Buffer.from(stored.b64, 'base64');
  const file = path.join(outDir, 'ios-fallback.mp4');
  fs.writeFileSync(file, buf);

  const usedWebCodecs = await page.evaluate(() => !!window.__wcUsed);
  check('No se usa WebCodecs en iPhone (solo MediaRecorder + lienzo)', usedWebCodecs === false);

  const streams = ffprobe(['-show_entries', 'stream=codec_name,codec_type', '-of', 'csv=p=0', file]);
  const codecs = (streams || '').split(/\r?\n/).filter(Boolean);
  const hasH264 = codecs.includes('h264,video');
  const hasAac = codecs.includes('aac,audio');
  const hasMoovFirst = buf.indexOf('moov') >= 0 && buf.indexOf('mdat') >= 0 && buf.indexOf('moov') < buf.indexOf('mdat');
  check('El MP4 es H.264 + AAC con índice al principio', hasH264 && hasAac && hasMoovFirst, codecs.join(' | '));

  const audioDur = ffprobe(['-select_streams', 'a:0', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', file]);
  const dur = audioDur ? Number(audioDur.trim()) : 0;
  const activeSeconds = stored.durationMs / 1000;
  check('La pausa no alarga el archivo (duración ≈ tiempo activo)', dur >= 2 && Math.abs(dur - activeSeconds) <= 0.5, `${dur.toFixed(2)} s de archivo vs ${activeSeconds.toFixed(2)} s activos`);

  const playable = await page.evaluate(async () => {
    const v = document.querySelector('video.player');
    if (!v) return null;
    try {
      await v.play();
    } catch {
      /* autoplay puede requerir gesto */
    }
    await new Promise((r) => setTimeout(r, 500));
    return { readyState: v.readyState, duration: v.duration, width: v.videoWidth, height: v.videoHeight };
  });
  check('El MP4 se reproduce en la ficha', !!playable && playable.readyState >= 2 && playable.width === 1920 && playable.height === 1080 && playable.duration > 2, JSON.stringify(playable));

  const cadence = analyzeFrameTimes(file);
  if (cadence) {
    check(
      'El video tiene cadencia regular (~33,3 ms por cuadro)',
      cadence.frames > 50 && cadence.median >= 30 && cadence.median <= 37 && cadence.regular >= 0.8,
      JSON.stringify(cadence),
    );
  } else {
    console.log('AVISO  ffprobe no está instalado; se omite la comprobación de cadencia');
  }

  check('Sin errores de página en toda la grabación', errors.length === 0, errors.slice(0, 3).join(' | '));
} catch (e) {
  fail++;
  console.log(`FAIL  Excepción: ${e instanceof Error ? e.message : String(e)}`);
  console.log(JSON.stringify({ url: page.url(), errors, body: (await page.locator('body').innerText().catch(() => '')).slice(0, 1200) }, null, 2));
}

await browser.close();
srv.close();
console.log(`${pass}/${pass + fail} comprobaciones superadas.`);
if (fail > 0) process.exit(1);
