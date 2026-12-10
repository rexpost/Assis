import { createServer } from 'node:http';
import { readFile, readdir, stat, writeFile, mkdir } from 'node:fs/promises';
import { resolve, relative, sep, extname, dirname } from 'node:path';
import { gzipSync } from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { pathToFileURL } from 'node:url';

// Only synthetic data. No production provider, credentials or user chats.
const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const i = args.indexOf(name);
  return i < 0 ? fallback : args[i + 1];
};
const root = resolve(flag('--dist', 'apps/desktop/dist'));
const output = resolve(flag('--out', 'perf-results/baseline.json'));
const runs = Number(flag('--runs', '5'));
const cpuRate = Number(flag('--cpu', '4'));
const baselinePath = flag('--compare', '');
if (!Number.isInteger(runs) || runs < 1 || runs > 20 || !Number.isFinite(cpuRate) || cpuRate < 1 || cpuRate > 20) throw new Error('Invalid run count or CPU throttle');
const fixtureId = 'forge-perf-v3';
const expectedChunks = 160;
const interval = 20;
const budgets = { firstContentfulPaintMs: 1500, inputToNextPaintP95Ms: 50, targetFps: 60 };
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png' };
const sha = (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim(); } catch { return 'unknown'; } })();
const percentile = (values, p) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)];
};
const round = value => value == null ? null : Math.round(value * 100) / 100;
async function allFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  const paths = await Promise.all(entries.map(e => e.isDirectory() ? allFiles(resolve(dir, e.name)) : [resolve(dir, e.name)]));
  return paths.flat();
}
const assets = [];
for (const file of await allFiles(root)) {
  if (!/\.(js|css)$/.test(file)) continue;
  const bytes = await readFile(file);
  assets.push({ path: relative(root, file).split(sep).join('/'), bytes: bytes.length, gzipBytes: gzipSync(bytes).length });
}
const jsBytes = assets.filter(a => a.path.endsWith('.js')).reduce((n, a) => n + a.bytes, 0);
const jsGzipBytes = assets.filter(a => a.path.endsWith('.js')).reduce((n, a) => n + a.gzipBytes, 0);
await stat(resolve(root, 'index.html'));
let requests = 0;
const server = createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/v1/chat/completions' && req.method === 'POST') {
      let body = '';
      for await (const chunk of req) {
        body += chunk.toString();
        if (body.length > 4_000_000) { res.writeHead(413).end(); return; }
      }
      const payload = JSON.parse(body);
      if (payload.model !== 'perf-model' || payload.stream !== true) { res.writeHead(400).end(); return; }
      requests++;
      console.log('MOCK accepted POST #' + requests);
      res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', 'x-accel-buffering': 'no' });
      res.flushHeaders();
      let n = 0;
      const timer = setInterval(() => {
        if (res.destroyed) { clearInterval(timer); return; }
        if (n === expectedChunks) { clearInterval(timer); res.end('data: [DONE]\n\n'); return; }
        n++;
        const content = n === expectedChunks ? '\nPERF_STREAM_COMPLETE' : n % 8 === 0 ? '\n\n- synthetic item\n' : ' synthetic token';
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`);
      }, interval);
      res.on('close', () => {
        clearInterval(timer);
        console.log('MOCK closed: chunks=' + n + ', ended=' + res.writableEnded);
      });
      return;
    }
    if (pathname === '/v1/models') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'perf-model' }] })); return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    const file = resolve(root, '.' + decodeURIComponent(pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + sep)) { res.writeHead(403).end(); return; }
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch { if (!res.headersSent) res.writeHead(404); res.end(); }
});
await new Promise((ok, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', ok); });
const origin = `http://127.0.0.1:${server.address().port}`;
let browser;
const rows = [];
try {
  const moduleName = process.env.FORGE_PERF_PLAYWRIGHT;
  const { chromium } = await import(moduleName ? pathToFileURL(resolve(moduleName)).href : '@playwright/test');
  browser = await chromium.launch({ headless: true, ...(process.env.FORGE_PERF_CHROMIUM ? { executablePath: process.env.FORGE_PERF_CHROMIUM } : {}) });
  for (const language of ['en', 'fa']) {
    for (let run = 1; run <= runs; run++) {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, locale: language === 'fa' ? 'fa-IR' : 'en-US', serviceWorkers: 'block' });
      try {
        // Never allow accidental calls to a real provider or third-party host.
        await context.route('**/*', route => route.request().url().startsWith(origin + '/') ? route.continue() : route.abort());
        const page = await context.newPage();
        page.on('pageerror', e => console.error('PAGE ERROR:', e.message));
        page.on('requestfailed', r => console.error('REQUEST FAILED:', new URL(r.url()).pathname, r.failure()?.errorText));
        page.on('response', r => {
          if (new URL(r.url()).pathname === '/v1/chat/completions')
            console.log('CHAT HTTP:', r.status());
        });
        const cdp = await context.newCDPSession(page);
        await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate });
        await cdp.send('Network.enable');
        await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });
        await page.addInitScript(({ origin, language }) => {
          const profile = { id: 'perf-profile', name: 'Synthetic benchmark', kind: 'openai-compatible', baseUrl: origin + '/v1', model: 'perf-model', customHeaders: {}, temperature: 0, maxTokens: 4096, timeoutMs: 120000 };
          const now = 1700000000000;
          const content = 'Synthetic markdown **bold** and `inline` code.\n\n- Item one\n- Item two\n\n```js\nconst value = 42;\n```';
          const messages = Array.from({ length: 200 }, (_, i) => ({ id: 'm-' + i, role: i % 2 ? 'assistant' : 'user', content: i % 2 ? content : 'Synthetic question ' + i, createdAt: now + i, status: 'complete' }));
          localStorage.setItem('forge-ai.onboarding-complete', '1');
          localStorage.setItem('forge-ai.settings.v1', JSON.stringify({ profiles: [profile], activeProfileId: profile.id, language, theme: 'dark', usePersianDigits: false, replyInUiLanguage: true }));
          localStorage.setItem('forge-ai.sessions.v1', JSON.stringify([{ id: 'perf-session', title: 'Synthetic benchmark', createdAt: now, updatedAt: now, pinned: false, mode: 'chat-only', permissionMode: 'ask', profileId: profile.id, messages }]));
          window.__forgePerf = { input: [], frames: [], frameId: 0 };
          window.addEventListener('keydown', e => {
            if (!(e.target instanceof HTMLTextAreaElement) || !e.target.closest('.composer-box') || e.key.length !== 1) return;
            const start = performance.now();
            // Approximation of input handling through the next paint opportunity.
            requestAnimationFrame(() => requestAnimationFrame(() => window.__forgePerf.input.push(performance.now() - start)));
          }, true);
        }, { origin, language });
        await page.goto(origin, { waitUntil: 'load' });
        const composer = page.locator('.composer-box textarea');
        await composer.waitFor({ state: 'visible', timeout: 60000 });
        await page.waitForFunction(dir => document.documentElement.dir === dir, language === 'fa' ? 'rtl' : 'ltr', { timeout: 15000 });
        await page.waitForFunction(() => performance.getEntriesByName('first-contentful-paint').length > 0);
        const startup = await page.evaluate(() => ({ fcp: performance.getEntriesByName('first-contentful-paint')[0].startTime, ready: performance.now(), initialJsTransferBytes: performance.getEntriesByType('resource').filter(e => new URL(e.name).pathname.endsWith('.js')).reduce((n,e) => n+e.transferSize,0) }));
        const sample = 'benchmark synthetic input';
        console.log('Typing benchmark: ' + language + ' / ' + run);
        await composer.focus({ timeout: 60000 });
        await page.waitForFunction(() => document.activeElement === document.querySelector('.composer-box textarea'), undefined, { timeout: 15000 });
        for (const [index, char] of [...sample].entries()) {
          try {
            await page.keyboard.press(char === ' ' ? 'Space' : char);
            await page.waitForTimeout(25);
          } catch (error) {
            throw new Error('Keyboard dispatch failed at character ' + (index + 1), { cause: error });
          }
        }
        await page.waitForFunction(n => window.__forgePerf.input.length >= n, sample.length, { timeout: 60000 });
        if (await composer.inputValue() !== sample) throw new Error('Typing benchmark input mismatch');
        const input = await page.evaluate(() => window.__forgePerf.input);
        await composer.fill('Return a synthetic benchmark response.');
        const before = requests;
        await page.evaluate(() => {
          const state = window.__forgePerf;
          let last = performance.now();
          const tick = now => { state.frames.push(now - last); last = now; state.frameId = requestAnimationFrame(tick); };
          state.frameId = requestAnimationFrame(tick);
        });
        const start = performance.now();
        try {
          await composer.focus();
          await page.keyboard.press('Enter');
          const result = await page.waitForFunction(() => {
            const last = [...document.querySelectorAll('.message-assistant')].at(-1);
            if (!last) return false;
            const error = last.querySelector('.message-error');
            if (error) return { error: error.innerText };
            return last.innerText.includes('PERF_STREAM_COMPLETE') ? { complete: true } : false;
          }, undefined, { timeout: 120000, polling: 250 });

          const outcome = await result.jsonValue();
          if (outcome.error)
            throw Error('CHAT UI ERROR: ' + outcome.error);
        } catch (error) {
          console.error('STREAM FAILURE: mock POSTs=' + (requests - before));
          throw error;
        }
        // Ensure completion is visible in the UI, not just emitted by the fake endpoint.
        await page.locator('.composer-box .send-button:not(.stop-button)').waitFor({ state: 'visible', timeout: 15000 });
        const duration = performance.now() - start;
        const frames = await page.evaluate(() => { cancelAnimationFrame(window.__forgePerf.frameId); return window.__forgePerf.frames; });
        if (requests !== before + 1) throw new Error(`Expected exactly one mock POST, saw ${requests - before}`);
        if (!frames.length) throw new Error('No animation frame samples');
        const heap = await cdp.send('Runtime.getHeapUsage');
        const geometry = await composer.evaluate(el => { const r = el.getBoundingClientRect(); return { composerBottom: r.bottom, viewportHeight: window.innerHeight, horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth }; });
        const row = { language, run, firstContentfulPaintMs: round(startup.fcp), composerReadyMs: round(startup.ready), inputToNextPaintP95Ms: round(percentile(input,.95)), inputSamples: input.length, streamDurationMs: round(duration), streamFrames: frames.length, streamFps: round(1000 * frames.length / frames.reduce((a,b) => a+b,0)), streamFrameGapP95Ms: round(percentile(frames,.95)), streamFramesOver33ms: frames.filter(n => n > 33.33).length, jsHeapUsedBytes: heap.usedSize, initialJsTransferBytes: startup.initialJsTransferBytes, ...geometry };
        rows.push(row);
        console.log(JSON.stringify(row));
      } finally { await context.close(); }
    }
  }
  const metrics = ['firstContentfulPaintMs','composerReadyMs','inputToNextPaintP95Ms','streamFps','streamFrameGapP95Ms','jsHeapUsedBytes','initialJsTransferBytes'];
  const summary = Object.fromEntries(['en','fa'].map(lang => [lang, Object.fromEntries(metrics.map(key => [key, round(percentile(rows.filter(r=>r.language===lang).map(r=>r[key]),.5))]))]));
  const report = { schema: 1, fixtureId, sha, generatedAt: new Date().toISOString(), browser: browser.version(), platform: process.platform, architecture: process.arch, node: process.version, cpuRate, runsPerLanguage: runs, viewport: '390x844', network: 'localhost synthetic SSE; no external API', fixture: { historyMessages: 200, expectedChunks, intervalMs: interval }, budgets, bundle: { jsBytes, jsGzipBytes, assets }, summary, rows, unverified: ['Physical Android WebView performance and keyboard', 'Real provider/TLS/proxy connectivity', 'Native startup and total process memory', 'Production input-to-photon latency; double-rAF is a proxy'] };
  const markdown = ['# ForgeAI A1 performance audit', '', `Commit: ${sha}`, `Fixture: ${fixtureId}; ${runs} fresh contexts per language; CPU throttle ${cpuRate}x; Chromium ${report.browser}; ${report.platform}/${report.architecture}.`, '', '| Metric (median across runs) | English | Persian | Target |', '|---|---:|---:|---|', ...metrics.map(k => `| ${k} | ${summary.en[k]} | ${summary.fa[k]} | ${k==='firstContentfulPaintMs'?'< 1500 ms':k==='inputToNextPaintP95Ms'?'< 50 ms':k==='streamFps'?'60 fps target':'record'} |`), '', `All built JS: ${jsBytes} bytes raw; ${jsGzipBytes} bytes gzip.`, '', 'Synthetic local response only. FPS is rAF cadence, not proof of compositor FPS. JS heap is not total process RSS. Physical Android metrics remain unverified.', ''].join('\n');
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, JSON.stringify(report,null,2)+'\n');
  await writeFile(output.replace(/\.json$/, '')+'.md', markdown);
  console.log(`Report: ${output}`);
  if (baselinePath) {
    const baseline = JSON.parse(await readFile(baselinePath,'utf8'));
    for (const key of ['fixtureId','browser','platform','architecture','cpuRate','runsPerLanguage','viewport']) if (baseline[key] !== report[key]) throw new Error(`Incomparable baseline: ${key}`);
    const failures = [];
    for (const lang of ['en','fa']) {
      const prev = baseline.summary[lang], next = summary[lang];
      for (const key of ['firstContentfulPaintMs','inputToNextPaintP95Ms','streamFrameGapP95Ms','jsHeapUsedBytes']) {
        if (next[key] > prev[key]*1.15 && next[key]-prev[key] > (key==='jsHeapUsedBytes'?1_000_000:3)) failures.push(`${lang}: ${key} regressed >15%`);
      }
      if (next.streamFps < prev.streamFps*0.85) failures.push(`${lang}: stream FPS regressed >15%`);
      if (next.firstContentfulPaintMs >= budgets.firstContentfulPaintMs) failures.push(`${lang}: FCP budget missed`);
      if (next.inputToNextPaintP95Ms >= budgets.inputToNextPaintP95Ms) failures.push(`${lang}: input budget missed`);
      // Allow 5% measurement tolerance around the 60 FPS target.
      if (next.streamFps < budgets.targetFps*0.95) failures.push(`${lang}: FPS target missed`);
    }
    if (jsGzipBytes > baseline.bundle.jsGzipBytes*1.10) failures.push('Gzipped JS bundle grew >10%');
    if (rows.some(r => r.horizontalOverflow || r.composerBottom > r.viewportHeight+2)) failures.push('Mobile composer overflow');
    if (failures.length) { console.error(failures.join('\n')); process.exitCode = 1; }
  }
} finally { await browser?.close(); await new Promise(ok => server.close(ok)); }
