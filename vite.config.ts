import react from '@vitejs/plugin-react';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type ProxyOptions } from 'vite';

const base = process.env.VITE_BASE_PATH || '/chat/';
// public/sdk/aim-sdk.js 没有构建哈希，用内容摘要作为查询串版本号，SDK 门面更新后自动破缓存。
const sdkFacadeVersion = createHash('sha256')
  .update(readFileSync(fileURLToPath(new URL('./public/sdk/aim-sdk.js', import.meta.url))))
  .digest('hex')
  .slice(0, 10);

// 门面文件通常一次发布不变，但 aim.wasm 每次 SDK 升级都会变；用 build-info.json 里的版本号
// 做二进制查询串，保证升级后浏览器不会继续用旧的 wasm（旧二进制没有新方法，会报 unknown method）。
const sdkBuildVersion = (() => {
  try {
    const info = JSON.parse(
      readFileSync(fileURLToPath(new URL('./public/sdk/build-info.json', import.meta.url)), 'utf8'),
    ) as { version?: string };
    return typeof info.version === 'string' && info.version ? info.version : sdkFacadeVersion;
  } catch {
    return sdkFacadeVersion;
  }
})();

// 对象下载 302 会跳转到对象存储直链；开发/预览代理把它改写成同源 /rustfs，避免前端 fetch 跟随重定向时被 CORS 拦截。
// 统一用 localhost 指向本机服务：Docker Desktop/WSL 的端口可能只监听 IPv6（::1），写死 127.0.0.1 会 ECONNREFUSED 导致 502。
const proxy: Record<string, ProxyOptions> = {
  '/api': {
    target: 'http://localhost:10002',
    changeOrigin: true,
    rewrite: (path: string) => path.replace(/^\/api/, ''),
    configure: (proxyServer) => {
      proxyServer.on('proxyRes', (proxyRes) => {
        const location = proxyRes.headers.location;
        if (typeof location === 'string' && /^http:\/\/(127\.0\.0\.1|localhost):10005\//.test(location)) {
          proxyRes.headers.location = location.replace(/^http:\/\/(127\.0\.0\.1|localhost):10005/, '/rustfs');
        }
      });
    },
  },
  '/broker': { target: 'http://localhost:3001', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/broker/, '') },
  '/gateway': { target: 'ws://localhost:10001', ws: true, changeOrigin: true, rewrite: (path: string) => path.replace(/^\/gateway/, '') },
  // 对象存储（RustFS S3 端口 10005）：浏览器直传跨源会被 CORS 拦截，统一走同源代理
  '/rustfs': { target: 'http://localhost:10005', changeOrigin: true, rewrite: (path: string) => path.replace(/^\/rustfs/, '') },
};

export default defineConfig({
  base,
  define: {
    __AIM_SDK_VERSION__: JSON.stringify(sdkFacadeVersion),
    __AIM_SDK_BUILD__: JSON.stringify(sdkBuildVersion),
  },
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