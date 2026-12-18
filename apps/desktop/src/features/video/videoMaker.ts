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
  const w = Math.round(num(spec.w, 720, 160, 1920)), h = Math.round(num(spec.h, 1280, 160, 1920)), fps = Math.round(num(spec.fps, 30, 5, 60));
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
  const draw = (t: number) => {
    const slot = timeline.find(item => t < item.end) ?? timeline.at(-1)!;
    ctx.fillStyle = color(slot.scene.bg, baseBg); ctx.fillRect(0, 0, w, h);
    const local = t - slot.start;
    for (const item of ((Array.isArray(slot.scene.texts) ? slot.scene.texts : []).slice(0, 50) as Spec[])) {
      const anim = str(item.anim, 'fade'); const p = anim === 'none' ? 1 : Math.min(1, local / 0.6);
      const e = 1 - Math.pow(1 - p, 3);
      const size = num(item.size, 56, 8, 400); const align = (['left', 'center', 'right'].includes(str(item.align)) ? str(item.align) : 'center') as CanvasTextAlign;
      drawText(str(item.t), num(item.x, 0.5, 0, 1) * w, num(item.y, 0.5, 0, 1) * h + (anim === 'slide' ? (1 - e) * size : 0), size, color(item.color, '#ffffff'), align, item.bold, num(item.w, 0.9, 0.1, 1) * w, undefined, anim === 'fade' || anim === 'slide' || anim === 'zoom' ? e : 1, anim === 'zoom' ? 0.7 + 0.3 * e : 1);
    }
    for (const sub of subs) {
      if (t >= num(sub.from, 0, 0, 1e4) && t < num(sub.to, 0, 0, 1e4)) drawText(str(sub.t), w / 2, h * num(spec.subY, 0.85, 0.05, 0.98), num(spec.subSize, Math.round(w / 20), 8, 200), color(spec.subColor, '#ffffff'), 'center', true, w * 0.88, color(spec.subBg, 'rgba(0,0,0,0.6)'));
    }
  };
  const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4'].find(type => MediaRecorder.isTypeSupported(type));
  if (!mime) throw new Error('Video recording is not supported on this device');
  draw(0);
  const recorder = new MediaRecorder(canvas.captureStream(fps), { mimeType: mime, videoBitsPerSecond: 4_000_000 });
  const chunks: Blob[] = [];
  recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
  const stopped = new Promise<void>(resolve => { recorder.onstop = () => resolve(); });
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
  } finally { if (recorder.state !== 'inactive') recorder.stop(); }
  await stopped;
  const extension = mime.startsWith('video/mp4') ? 'mp4' : 'webm';
  const base = name.replace(/\.[^.]+$/, '') || 'video';
  const id = crypto.randomUUID();
  videos.set(id, { url: URL.createObjectURL(new Blob(chunks, { type: mime.split(';')[0] })), name: `${base}.${extension}` });
  return { id, seconds: total };
}
