import { defineConfig } from 'vite';
import { resolve } from 'node:path';
import { readFileSync } from 'node:fs';
import { compactMethodHTML, methodData } from './src/method_fig';
import { figure1HTML, figure2HTML } from './src/figures';
declare const process: { env: Record<string, string | undefined> };
declare const __dirname: string;
// Relative base: works under the GitHub Pages project subpath (/MIM-DT/) and from any local static server.
// MIMDT_DIST: optional output dir (on Helma the build must write to node-local disk; NFS writes hang).
/** Final homepage: Figures 1–3 are real markup in the initial HTML (EN, the default language: posters, intrinsic sizes, labels), generated
 *  by the same functions and manifests as at runtime; the page script hydrates them (and re-renders the text for 中文). */
function staticMethodFigure() {
  const j = (p: string) => { try { return JSON.parse(readFileSync(resolve(__dirname, 'public/demo-data', p), 'utf8')); } catch { return null; } };
  return { name: 'mimdt-static-method-figure', transformIndexHtml(html: string) {
    if (!html.includes('<!--MFIG:start-->')) return html;
    const m = (p: string) => { try { return JSON.parse(readFileSync(resolve(__dirname, 'public/media', p), 'utf8')); } catch { return null; } };
    const fig = compactMethodHTML('en', methodData(j('figure1/figure1.json'), j('facts.json') ?? {}, j('evidence.json')), './');
    return html.replace(/<!--MFIG:start-->[\s\S]*?<!--MFIG:end-->/, fig)
      .replace(/<!--F1:start-->[\s\S]*?<!--F1:end-->/, figure1HTML('en', m('figure1/figure1_media.json'), './'))
      .replace(/<!--F2:start-->[\s\S]*?<!--F2:end-->/, m('figure2/figure2.json') ? figure2HTML('en', m('figure2/figure2.json'), './') : '');
  } };
}
export default defineConfig({
  base: './',
  plugins: [staticMethodFigure()],
  build: {
    target: 'es2020', chunkSizeWarningLimit: 900, assetsInlineLimit: 0, outDir: process.env.MIMDT_DIST || 'dist', emptyOutDir: true,
    rollupOptions: { input: { main: resolve(__dirname, 'index.html'), proposal: resolve(__dirname, 'proposal/index.html'),
      logs: resolve(__dirname, 'logs/index.html'), demo: resolve(__dirname, 'demo/index.html'),
      docs: resolve(__dirname, 'docs/index.html'), report: resolve(__dirname, 'report.html') } },
  },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts'] },
} as any);
