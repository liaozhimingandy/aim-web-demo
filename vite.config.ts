import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const base = process.env.VITE_BASE_PATH || '/';

const proxy = {
  '/api': { target: 'http://127.0.0.1:10002', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/api/, '') },
  '/broker': { target: 'http://127.0.0.1:3001', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/broker/, '') },
  '/gateway': { target: 'ws://127.0.0.1:10001', ws: true, changeOrigin: true, rewrite: (path: string) => path.replace(/^\/gateway/, '') },
  // 对象存储（RustFS S3 端口 10005）：浏览器直传跨源会被 CORS 拦截，统一走同源代理
  '/rustfs': { target: 'http://127.0.0.1:10005', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/rustfs/, '') },
};

export default defineConfig({
  base,
  plugins: [react()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    proxy,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    proxy,
  },
});