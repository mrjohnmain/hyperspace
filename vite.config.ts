import { defineConfig, type Plugin } from 'vitest/config';
import basicSsl from '@vitejs/plugin-basic-ssl';
import { createProxyMiddleware } from './server/proxy.ts';

/** Mounts the site proxy on both the dev and preview servers. */
function siteProxy(): Plugin {
  const middleware = createProxyMiddleware({
    allowPrivate: process.env.VRB_ALLOW_PRIVATE === '1',
  });
  return {
    name: 'vrb-site-proxy',
    configureServer: (server) => void server.middlewares.use('/api/fetch', middleware),
    configurePreviewServer: (server) => void server.middlewares.use('/api/fetch', middleware),
    // Defence in depth for built pages. Dev is skipped because Vite's HMR needs inline scripts.
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (ctx.server) return html;
        const csp =
          "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; " +
          "font-src 'self' data:; script-src 'self'; connect-src 'self'; frame-src 'self' about:; object-src 'none'";
        return html.replace('<head>', `<head>\n    <meta http-equiv="Content-Security-Policy" content="${csp}" />`);
      },
    },
  };
}

export default defineConfig(({ mode, isSsrBuild }) => ({
  plugins: [siteProxy(), ...(mode === 'https' ? [basicSsl()] : [])],
  // The site goes in dist/public, beside the server that serves it, so the server's own code isn't served.
  build: isSsrBuild
    ? { outDir: 'dist', emptyOutDir: false, rollupOptions: { output: { entryFileNames: 'server.js', banner: '#!/usr/bin/env node' } } }
    : { outDir: 'dist/public', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
  test: {
    include: ['tests/unit/**/*.test.ts'],
    environment: 'node',
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts', 'server/**/*.ts'],
      exclude: ['src/main.ts'],
      reporter: ['text-summary', 'text'],
    },
  },
}));
