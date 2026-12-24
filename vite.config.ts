import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { DEV_CSP, PRODUCTION_CSP } from './src/shared/csp';

const CSP_META_REGEX =
  /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)("\s*\/?>)/i;

/**
 * SEC-02: The committed HTML carries the strict production CSP. The dev server swaps in a
 * relaxed policy (inline React Fast-Refresh preamble + HMR websocket on localhost:5173);
 * production builds are forced to the strict policy and fail if the CSP meta is missing.
 */
function contentSecurityPolicyPlugin(): Plugin {
  return {
    name: 'genie-content-security-policy',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        if (!CSP_META_REGEX.test(html)) {
          throw new Error(`[CSP] Missing Content-Security-Policy <meta> in ${ctx.filename}`);
        }
        const policy = ctx.server ? DEV_CSP : PRODUCTION_CSP;
        return html.replace(CSP_META_REGEX, `$1${policy}$3`);
      },
    },
  };
}

export default defineConfig({
  plugins: [contentSecurityPolicyPlugin(), react()],
  base: './',
  resolve: {
    alias: {
      '@shared': path.resolve(__dirname, 'src/shared'),
      '@renderer': path.resolve(__dirname, 'src/renderer'),
      '@main': path.resolve(__dirname, 'src/main'),
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    sourcemap: false,
    rollupOptions: {
      input: {
        mascot: path.resolve(__dirname, 'mascot.html'),
        dashboard: path.resolve(__dirname, 'dashboard.html'),
        bubble: path.resolve(__dirname, 'bubble.html'),
      },
      output: {
        // N-15 (PERF-03): heavy libraries get their own cacheable chunks so the mascot and
        // bubble windows never load recharts, and the dashboard's lazy tabs fetch charts only
        // when opened. Higher priority claims shared modules first (React before the chart
        // group can pull it in as a dependency).
        codeSplitting: {
          groups: [
            { name: 'vendor-react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/, priority: 30 },
            { name: 'vendor-motion', test: /[\\/]node_modules[\\/](framer-motion|motion-dom|motion-utils)[\\/]/, priority: 20 },
            {
              name: 'vendor-charts',
              test: /[\\/]node_modules[\\/](recharts|d3-[^\\/]+|victory-vendor|recharts-scale|lodash|react-smooth|eventemitter3|decimal\.js-light)[\\/]/,
              priority: 10,
            },
          ],
        },
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
