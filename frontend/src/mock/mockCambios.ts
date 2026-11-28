import { normalizeCambios, type ArchivoDiff, type Cambios } from '../api/cambiosApi'

const DIFF_TS = `@@ -10,7 +10,9 @@ export function conteo(p: Pruebas) {
   const ok = p.casos.filter((c) => c.resultado === 'ok').length
-  const falla = p.casos.filter((c) => c.resultado === 'fallo').length
+  const falla = p.casos.filter((c) => c.resultado === 'falla').length
+  const omitida = p.casos.filter((c) => c.resultado === 'omitida').length
   return { ok, falla }
 }
`
const DIFF_PY = `@@ -1,3 +1,5 @@
+from __future__ import annotations
+
 import json
 import re
`

const DIFFS: Record<string, string> = { 'frontend/src/lib/pruebas.ts': DIFF_TS, 'backend/orquestador/biblioteca.py': DIFF_PY }

export async function mockCambios(): Promise<Cambios> {
  return normalizeCambios({
    repo: true,
    rama: 'feature/kit-pruebas',
    head: 'a1b2c3d',
    base: 'main',
    base_auto: true,
    base_automatica: 'main',
    base_candidatas: [
      { nombre: 'main', ref: 'refs/heads/main', propios: 2 },
      { nombre: 'origin/main', ref: 'refs/remotes/origin/main', propios: 3 },
    ],
    alcance: 'todo',
    commits: [
      { sha: 'a1b2c3d', titulo: 'feat: contar las omitidas' },
      { sha: 'e4f5a6b', titulo: 'fix: resultado falla' },
    ],
    commits_total: 2,
    sin_guardar: 1,
    archivos: [
      { path: 'frontend/src/lib/pruebas.ts', estado: 'M', adds: 2, dels: 1 },
      { path: 'backend/orquestador/biblioteca.py', estado: 'M', adds: 2, dels: 0 },
      { path: 'docs/captura.png', estado: 'A', binario: true },
      { path: 'frontend/package-lock.json', estado: 'M', adds: 40, dels: 12, generado: true },
    ],
    archivos_total: 4,
    firma: 'mock',
  })
}

export async function mockArchivo(_sid: string, path: string): Promise<ArchivoDiff> {
  return { path, diff: DIFFS[path] ?? '', truncado: false, head: 'a1b2c3d' }
}

export const mockCambiosApi = {
  cambios: mockCambios,
  archivo: mockArchivo,
  firma: async () => 'mock',
  base: async () => {},
}
