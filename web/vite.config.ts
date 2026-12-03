import { defineConfig } from 'vite';
// Relative base: works under the GitHub Pages project subpath (/MIM-DT/) and from any local static server.
export default defineConfig({
  base: './',
  build: { target: 'es2020', chunkSizeWarningLimit: 900, assetsInlineLimit: 0 },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);
