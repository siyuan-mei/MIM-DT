import { defineConfig } from '@playwright/test';
// Serves the production build (dist/) and runs headless Chromium (SwiftShader software WebGL in CI/HPC).
export default defineConfig({
  testDir: 'tests/e2e', timeout: 120_000, retries: 0,
  use: { baseURL: process.env.BASE_URL ?? 'http://127.0.0.1:4173/', viewport: { width: 1400, height: 900 },
         proxy: process.env.PW_PROXY ? { server: process.env.PW_PROXY } : undefined,
         launchOptions: { args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] } },
  webServer: process.env.BASE_URL ? undefined : { command: 'npx vite preview --port 4173 --strictPort --host 127.0.0.1', port: 4173, reuseExistingServer: true },
  reporter: [['list']],
});
