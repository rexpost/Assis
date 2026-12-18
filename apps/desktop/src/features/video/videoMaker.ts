// Video tool: renders a JSON spec (scenes, texts, subtitles) on a canvas and records it, using an optional user-supplied font.
const FONT_KEY = 'forge.video-fonts';
const RTL = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
const num = (value: unknown, fallback: number, min: number, max: number) => typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
const str = (value: unknown, fallback = '') => typeof value === 'string' ? value : fallback;
const color = (value: unknown, fallback: string) => typeof value === 'string' && /^(#[0-9a-f]{3,8}|[a-z]+|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%]+\))$/i.test(value.trim()) ? value.trim() : fallback;

const readFonts = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(FONT_KEY) ?? '{}') as Record<string, string>; } catch { return {}; } };
export const videoFonts = {
  list: () => Object.keys(readFonts()),
  async add(file: File) {
    if (file.size > 4 * 1024 * 1024) throw new Error('fontTooLarge');
    const bytes = new Uint8Array(await file.arrayBuffer());
    let binary = ''; for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    const name = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'font';
    const fonts = readFonts(); fonts[name] = btoa(binary);
    localStorage.setItem(FONT_KEY, JSON.stringify(fonts));
    return name;
  },
  remove(name: string) { const fonts = readFonts(); delete fonts[name]; localStorage.setItem(FONT_KEY, JSON.stringify(fonts)); },
};
const loaded = new Map<string, string>();
async function useFont(requested: string): Promise<string> {
  const fonts = readFonts(); const names = Object.keys(fonts);
  const name = requested ? names.find(item => item.toLowerCase() === requested.toLowerCase()) : names[0];
  if (!name) { if (requested) throw new Error('Unknown font "' + requested + '". Available: ' + (names.join(', ') || 'none (omit "font")')); return 'sans-serif'; }
  const family = 'vf-' + name;
  if (!loaded.has(family + fonts[name]!.length)) {
    const face = new FontFace(family, Uint8Array.from(atob(fonts[name]!), ch => ch.charCodeAt(0)).buffer);
    document.fonts.add(await face.load()); loaded.set(family + fonts[name]!.length, family);
  }
  return family;
}

const videos = new Map<string, { url: string; name: string }>();
export const getVideo = (id: string) => videos.get(id);

type Spec = Record<string, unknown>;
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number) {
  const lines: string[] = [];
  for (const paragraph of text.split('\n')) {
    let line = '';
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const next = line ? line + ' ' + word : word;
      if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
    }
    lines.push(line);
  }
  return lines;
}

export async function makeVideo(name: string, spec: Spec, signal: AbortSignal) {
  const w = Math.round(num(spec.w, 1280, 160, 1920)), h = Math.round(num(spec.h, 720, 160, 1920)), fps = Math.round(num(spec.fps, 30, 5, 60));
  const scenes = (Array.isArray(spec.scenes) ? spec.scenes : []).slice(0, 100) as Spec[];
  if (!scenes.length) throw new Error('"scenes" is empty');
  const timeline: { start: number; end: number; scene: Spec }[] = []; let total = 0;
  for (const scene of scenes) { const dur = num(scene.dur, 3, 0.5, 120); timeline.push({ start: total, end: total + dur, scene }); total += dur; }
  if (total > 300) throw new Error('Video longer than 300 seconds');
  const family = await useFont(str(spec.font));
  const subs = (Array.isArray(spec.subs) ? spec.subs : []).slice(0, 2000) as Spec[];
  const canvas = document.createElement('canvas'); canvas.width = w; canvas.height = h;
  const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Canvas unavailable');
  const baseBg = color(spec.bg, '#000000');
  const face = (size: number, bold: unknown) => `${bold ? 'bold ' : ''}${size}px "${family}", sans-serif`;
  const drawText = (text: string, x: number, y: number, size: number, fill: string, align: CanvasTextAlign, bold: unknown, maxWidth: number, box?: string, alpha = 1, scale = 1) => {
    ctx.save(); ctx.globalAlpha = alpha; ctx.font = face(size, bold); ctx.direction = RTL.test(text) ? 'rtl' : 'ltr'; ctx.textAlign = align; ctx.textBaseline = 'middle';
    const lines = wrap(ctx, text, maxWidth); const lh = size * 1.4; const top = y - (lines.length * lh) / 2 + lh / 2;
    ctx.translate(x, y); ctx.scale(scale, scale); ctx.translate(-x, -y);
    lines.forEach((line, i) => {
      const ly = top + i * lh;
      if (box) { const tw = ctx.measureText(line).width; const bx = align === 'center' ? x - tw / 2 : align === 'right' ? x - tw : x; ctx.fillStyle = box; ctx.fillRect(bx - size * 0.3, ly - lh / 2, tw + size * 0.6, lh); }
      ctx.fillStyle = fill; ctx.fillText(line, x, ly);
    });
    ctx.restore();
  };
  const rand = (seed: number) => () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const unit = Math.min(w, h);
  const draw = (t: number) => {
    const slot = timeline.find(item => t < item.end) ?? timeline.at(-1)!;
    const local = t - slot.start; const sceneBg = color(slot.scene.bg, baseBg);
    ctx.fillStyle = sceneBg; ctx.fillRect(0, 0, w, h);
    // Per-element timing: "at" delays the start, "to" hides it (both in scene seconds).
    const timing = (item: Spec, dur = 0.6) => {
      const at = num(item.at, 0, 0, 1e4), to = item.to === undefined ? Infinity : num(item.to, Infinity, 0, 1e4);
      if (local < at || local >= to) return null;
      const p = str(item.anim, 'fade') === 'none' ? 1 : Math.min(1, (local - at) / dur);
      return { p, e: 1 - Math.pow(1 - p, 3), alpha: Math.min(1, (to - local) / 0.3), age: local - at };
    };
    for (const item of ((Array.isArray(slot.scene.shapes) ? slot.scene.shapes : []).slice(0, 300) as Spec[])) {
      const m = timing(item); if (!m) continue;
      const anim = str(item.anim, 'fade'); const fill = color(item.color, '#22d3ee');
      const x = num(item.x, 0.5, -1, 2) * w, y = num(item.y, 0.5, -1, 2) * h;
      ctx.save(); ctx.globalAlpha = (anim === 'none' ? 1 : anim === 'grow' || anim === 'growup' ? 1 : m.e) * m.alpha;
      ctx.fillStyle = fill; ctx.strokeStyle = fill; ctx.lineWidth = num(item.lw, 3, 0.5, 40);
      if (item.glow) { ctx.shadowColor = fill; ctx.shadowBlur = num(item.glow, 20, 0, 80); }
      const kind = str(item.k, 'rect');
      if (kind === 'rect') {
        const rw = num(item.w, 0.2, 0, 3) * w, rh = num(item.h, 0.1, 0, 3) * h;
        const dw = anim === 'grow' ? rw * m.e : rw, dh = anim === 'growup' ? rh * m.e : rh;
        const left = anim === 'grow' ? x - rw / 2 : x - rw / 2, top = anim === 'growup' ? y + rh / 2 - dh : y - rh / 2;
        const r = num(item.radius, 0, 0, 200);
        ctx.beginPath(); ctx.roundRect(left, top, dw, dh, r); if (item.fill === false) ctx.stroke(); else ctx.fill();
      } else if (kind === 'circle') {
        const r = num(item.r, 0.1, 0, 3) * unit * (anim === 'zoom' || anim === 'grow' ? m.e : 1);
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); if (item.fill === false) ctx.stroke(); else ctx.fill();
      } else if (kind === 'line') {
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (num(item.x2, 0.5, -1, 2) * w - x) * (anim === 'grow' ? m.e : 1), y + (num(item.y2, 0.5, -1, 2) * h - y) * (anim === 'grow' ? m.e : 1)); ctx.stroke();
      } else if (kind === 'nodes') {
        // Glowing network of dots inside a circle; deterministic so frames stay stable.
        const rnd = rand(num(item.seed, 7, 1, 1e6)); const radius = num(item.r, 0.3, 0.02, 3) * unit; const n = Math.round(num(item.n, 80, 2, 400));
        const pts = Array.from({ length: n }, () => { const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * radius; return [x + Math.cos(a) * d, y + Math.sin(a) * d, rnd() * 6.28] as const; });
        ctx.lineWidth = 1; ctx.globalAlpha *= 0.35;
        pts.forEach((pt, i) => { for (let j = i + 1; j < Math.min(n, i + 5); j++) { const q = pts[j]!; if (Math.hypot(pt[0] - q[0], pt[1] - q[1]) < radius * 0.35) { ctx.beginPath(); ctx.moveTo(pt[0], pt[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); } } });
        ctx.globalAlpha = (m.e) * m.alpha; ctx.shadowColor = fill; ctx.shadowBlur = 12;
        pts.forEach(pt => { ctx.globalAlpha = m.e * m.alpha * (0.55 + 0.45 * Math.sin(local * 3 + pt[2])); ctx.beginPath(); ctx.arc(pt[0], pt[1], Math.max(2, unit / 200), 0, Math.PI * 2); ctx.fill(); });
      }
      ctx.restore();
    }
    for (const item of ((Array.isArray(slot.scene.texts) ? slot.scene.texts : []).slice(0, 80) as Spec[])) {
      const m = timing(item); if (!m) continue;
      const anim = str(item.anim, 'fade'); const size = num(item.size, 56, 8, 400);
      const align = (['left', 'center', 'right'].includes(str(item.align)) ? str(item.align) : 'center') as CanvasTextAlign;
      let text = str(item.t);
      if (Array.isArray(item.count)) { // Climbing counter; "{n}" in the text marks where the number goes.
        const from = num(item.count[0], 0, -1e15, 1e15), to = num(item.count[1], 0, -1e15, 1e15);
        const q = Math.min(1, m.age / num(item.countDur, 3, 0.2, 120)); const value = Math.round(from + (to - from) * (1 - Math.pow(1 - q, 3)));
        text = text.includes('{n}') ? text.replace('{n}', value.toLocaleString('en-US')) : value.toLocaleString('en-US') + text;
      }
      drawText(text, num(item.x, 0.5, 0, 1) * w, num(item.y, 0.5, 0, 1) * h + (anim === 'slide' ? (1 - m.e) * size : 0), size, color(item.color, '#ffffff'), align, item.bold, num(item.w, 0.9, 0.1, 1) * w, undefined, (anim === 'fade' || anim === 'slide' || anim === 'zoom' ? m.e : 1) * m.alpha, anim === 'zoom' ? 0.7 + 0.3 * m.e : 1);
    }
    if (local < 0.4 && slot !== timeline[0]) { // Dip-to-color transition between scenes.
      ctx.save(); ctx.globalAlpha = 1 - local / 0.4; ctx.fillStyle = color(timeline[timeline.indexOf(slot) - 1]!.scene.bg, baseBg); ctx.fillRect(0, 0, w, h); ctx.restore();
    }
    for (const sub of subs) {
      if (t >= num(sub.from, 0, 0, 1e4) && t < num(sub.to, 0, 0, 1e4)) drawText(str(sub.t), w / 2, h * num(spec.subY, 0.88, 0.05, 0.98), num(spec.subSize, Math.round(w / 32), 8, 200), color(spec.subColor, '#ffffff'), 'center', true, w * 0.88, color(spec.subBg, 'rgba(0,0,0,0.6)'));
    }
  };
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mime) throw new Error('Video recording is not supported on this device');
  draw(0);
  const recorder = new MediaRecorder(canvas.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve(); });
  let wake: { release: () => Promise<void> } | null = null;
  try { wake = await (navigator as unknown as { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request('screen') ?? null; } catch { /* Optional. */ }
  recorder.start(500);
  const started = performance.now();
  try {
    await new Promise<void>((resolve, reject) => {
      const tick = () => {
        if (signal.aborted) return reject(signal.reason);
        const t = (performance.now() - started) / 1000;
        draw(Math.min(t, total - 0.001));
        if (t >= total) return resolve();
        requestAnimationFrame(tick);
      };
      tick();
    });
  } finally { if (recorder.state !== 'inactive') recorder.stop(); void wake?.release().catch(() => undefined); }
  await stopped;
  const extension = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  const base = name.replace(/\.[^.]+$/, '') || 'video';
  const id = crypto.randomUUID();
  videos.set(id, { url: URL.createObjectURL(new Blob(chunks, { type: mime.split(';')[0] })), name: `${base}.${extension}` });
  return { id, seconds: total };
}
