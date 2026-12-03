import { defineConfig } from 'vite';
declare const process: { env: Record<string, string | undefined> };
// Relative base: works under the GitHub Pages project subpath (/MIM-DT/) and from any local static server.
export default defineConfig({
  base: './',
  // MIMDT_DIST: optional output dir (on Helma the build must write to node-local disk; NFS writes hang)
  build: { target: 'es2020', chunkSizeWarningLimit: 900, assetsInlineLimit: 0, outDir: process.env.MIMDT_DIST || 'dist', emptyOutDir: true },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);
