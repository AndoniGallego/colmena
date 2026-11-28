import { defineConfig } from 'vite'
import { resolve } from 'node:path'

/**
 * Dos scripts clásicos (IIFE, sin chunks ni CDN) para el visor aislado de markdown:
 * `visor-md.js` (markdown-it + DOMPurify, liviano) y `visor-mermaid.js` (Mermaid, se pide solo si el .md lo usa).
 * Salen a backend/orquestador/estaticos/ (ignorado por git); `--outDir` los manda a otro lado para probar.
 * Los dos builds: `vite build -c vite.visor-md.config.ts` y `... --mode mermaid` (los encadena `npm run build:visor-md`).
 */
export default defineConfig(({ mode }) => ({
  publicDir: false,
  build: {
    outDir: resolve(import.meta.dirname, '../backend/orquestador/estaticos'),
    emptyOutDir: false,
    target: 'es2022',
    lib: {
      entry: resolve(import.meta.dirname, mode === 'mermaid' ? 'src/visor-md/mermaid-entry.ts' : 'src/visor-md/main.ts'),
      formats: ['iife'],
      name: mode === 'mermaid' ? 'VisorMermaid' : 'VisorMd',
      fileName: () => (mode === 'mermaid' ? 'visor-mermaid.js' : 'visor-md.js'),
    },
  },
}))
