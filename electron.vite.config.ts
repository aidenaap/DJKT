import { resolve } from 'node:path';
import { defineConfig } from 'electron-vite';
import type { Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';

const PROD_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; media-src blob:; connect-src 'self'; base-uri 'none'; form-action 'none'";
// Vite dev injects styles via JS and uses a websocket for HMR.
const DEV_CSP =
  "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; media-src blob:; connect-src 'self' ws:; base-uri 'none'; form-action 'none'";

function contentSecurityPolicy(): Plugin {
  let csp = PROD_CSP;
  return {
    name: 'content-security-policy',
    configResolved(config) {
      csp = config.command === 'serve' ? DEV_CSP : PROD_CSP;
    },
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig({
  main: {
    build: { rollupOptions: { input: { app: resolve(__dirname, 'src/main/app.ts') } } },
  },
  preload: {
    build: { rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } } },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: { rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') } },
    plugins: [tailwindcss(), contentSecurityPolicy()],
  },
});
