import { defineConfig, type PluginOption } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Keep the React plugin runtime unchanged while normalizing its type across workspace Vite declarations.
  plugins: [react() as unknown as PluginOption],
  worker: { format: 'es' },
  clearScreen: false,
  server: { strictPort: true, port: 1420 },
  build: { outDir: 'dist', emptyOutDir: true },
});
