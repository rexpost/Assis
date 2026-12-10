import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Keep the React plugin runtime unchanged while normalizing its type across workspace Vite declarations.
  plugins: [react() as unknown as PluginOption],
  worker: { format: 'es' },
  optimizeDeps: { include: [
    '@forge-ai/config', '@forge-ai/core', '@forge-ai/i18n', '@forge-ai/providers', '@forge-ai/storage',
    '@tauri-apps/api', '@tauri-apps/api/core', '@tauri-apps/plugin-http', '@fontsource-variable/vazirmatn', 'i18next', 'lucide-react',
    'react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react-i18next', 'react-markdown',
    'rehype-highlight', 'remark-gfm', 'zustand', 'zustand/react/shallow', 'zod', 'highlight.js',
    'highlight.js/lib/core', 'highlight.js/lib/languages/bash', 'highlight.js/lib/languages/css',
    'highlight.js/lib/languages/javascript', 'highlight.js/lib/languages/json', 'highlight.js/lib/languages/python',
    'highlight.js/lib/languages/rust', 'highlight.js/lib/languages/sql', 'highlight.js/lib/languages/typescript',
    'highlight.js/lib/languages/xml', 'react-virtuoso', 'unified', 'remark-parse', 'remark-rehype',
    'rehype-sanitize', 'hast-util-to-jsx-runtime', 'pdfjs-dist', 'pdfjs-dist/legacy/build/pdf.mjs', 'pdfjs-dist/legacy/build/pdf.worker.min.mjs', 'fflate', 'saxes',
  ] },
  clearScreen: false,
  server: { strictPort: true, port: 1420 },
  build: { outDir: 'dist', emptyOutDir: true },
});
