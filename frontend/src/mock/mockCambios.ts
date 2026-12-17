import { tx } from './tx'
import { semilla } from './variarPorSesion'
import { normalizeCambios, type ArchivoDiff, type Cambios } from '../api/cambiosApi'

const DIFF_TS = `@@ -10,7 +10,9 @@ export function totalConCuotas(c: Carrito, cuotas: number) {
   const subtotal = c.items.reduce((a, i) => a + i.precio * i.cantidad, 0)
-  const interes = cuotas > 1 ? subtotal * 0.12 : 0
+  const interes = cuotas > 3 ? subtotal * 0.12 : 0
+  const porCuota = (subtotal + interes) / cuotas
   return { subtotal, interes }
 }
`
const DIFF_PY = `@@ -1,3 +1,5 @@
+from __future__ import annotations
+
 import json
 import re
`

const SESION_PRINCIPAL = 'mock-w1-p1'

const DIFFS: Record<string, string> = { 'frontend/src/lib/carrito.ts': DIFF_TS, 'backend/tienda/pedidos.py': DIFF_PY }

export async function mockCambios(sid?: string): Promise<Cambios> {
  const [recientes, anteriores] = [tx('feat: cuotas sin interés hasta 3 pagos', 'feat: interest-free installments up to 3 payments'), tx('fix: redondeo del total', 'fix: total rounding')]
  const todos = [
    { path: 'frontend/src/lib/carrito.ts', estado: 'M', adds: 2, dels: 1 },
    { path: 'backend/tienda/pedidos.py', estado: 'M', adds: 2, dels: 0 },
    { path: 'docs/captura.png', estado: 'A', binario: true },
    { path: 'frontend/package-lock.json', estado: 'M', adds: 40, dels: 12, generado: true },
  ]
  // La sesión principal (y sin id) muestra los cuatro; las demás, entre 1 y 3.
  const archivos = !sid || sid === SESION_PRINCIPAL ? todos : todos.slice(0, 1 + (semilla(sid) % 3))
  return normalizeCambios({
    repo: true,
    rama: 'feature/DEMO-90',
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
      { sha: 'a1b2c3d', titulo: recientes },
      { sha: 'e4f5a6b', titulo: anteriores },
    ],
    commits_total: 2,
    sin_guardar: 1,
    archivos,
    archivos_total: archivos.length,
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
