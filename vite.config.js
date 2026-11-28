import { defineConfig } from 'vite';

// BASE_PATH permite publicar en una subruta (por ejemplo GitHub Pages: /radar-secop/).
export default defineConfig({
  base: process.env.BASE_PATH || '/',
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1500 },
  server: { port: 5173 },
});
