import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const base = process.env.VITE_BASE_PATH || '/';

export default defineConfig({
  base,
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': { target: 'http://127.0.0.1:10002', changeOrigin: true, rewrite: (path) => path.replace(/^\/api/, '') },
      '/broker': { target: 'http://127.0.0.1:3001', changeOrigin: true, rewrite: (path) => path.replace(/^\/broker/, '') },
      '/gateway': { target: 'ws://127.0.0.1:10001', ws: true, changeOrigin: true, rewrite: (path) => path.replace(/^\/gateway/, '') },
    },
  },
});
