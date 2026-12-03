import { defineConfig } from 'vite';
import { resolve } from 'node:path';
declare const process: { env: Record<string, string | undefined> };
declare const __dirname: string;
// Relative base: works under the GitHub Pages project subpath (/MIM-DT/) and from any local static server.
// MIMDT_DIST: optional output dir (on Helma the build must write to node-local disk; NFS writes hang).
export default defineConfig({
  base: './',
  build: {
    target: 'es2020', chunkSizeWarningLimit: 900, assetsInlineLimit: 0, outDir: process.env.MIMDT_DIST || 'dist', emptyOutDir: true,
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), proposal: resolve(__dirname, 'proposal/index.html'),
      logs: resolve(__dirname, 'logs/index.html'), demo: resolve(__dirname, 'demo/index.html'),
      docs: resolve(__dirname, 'docs/index.html'), report: resolve(__dirname, 'report.html') } },
  },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);
