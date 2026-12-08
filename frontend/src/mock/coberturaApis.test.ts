import { describe, expect, it } from 'vitest'
import { rutasDemo } from './rutasDemo'

const fuentes = import.meta.glob('../api/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** Los mocks en memoria de main.ts (createMockApi, createMockMrs, mockCambiosApi, setPendientesApi) reemplazan estos módulos enteros. */
const CUBIERTOS_POR_MOCK_EN_MEMORIA = ['http.ts', 'mrsApi.ts', 'cambiosApi.ts']

/** Fuera de la demo, con motivo: nunca deben llegar a una ruta de la demo. */
const FUERA_DE_LA_DEMO: Record<string, string> = {
  'navegadorApi.ts': 'navegador de la PC: solo Windows/Tauri',
  'atajosPcApi.ts': 'atajos globales de la PC: solo Windows/Tauri',
  'pushApi.ts': 'notificaciones push: la demo no registra service worker',
}

const normalizar = (s: string) => s.replace(/\\/g, '')

function literalesDeRuta(codigo: string): string[] {
  const hallados = [...codigo.matchAll(/['"`](\/api\/[^'"`$?]*)/g)].map((m) => m[1].replace(/\/+$/, ''))
  return [...new Set(hallados.filter(Boolean))]
}

function sinCubrir(archivos: Record<string, string>, fuentesRutas: string[]): string[] {
  const huecos: string[] = []
  for (const [ruta, codigo] of Object.entries(archivos)) {
    const nombre = ruta.split('/').pop()!
    if (nombre.endsWith('.test.ts') || CUBIERTOS_POR_MOCK_EN_MEMORIA.includes(nombre) || nombre in FUERA_DE_LA_DEMO) continue
    for (const lit of literalesDeRuta(codigo)) {
      if (!fuentesRutas.some((f) => f.includes(normalizar(lit)))) huecos.push(`${nombre}: ${lit}`)
    }
  }
  return huecos
}

describe('cobertura de rutas de la demo', () => {
  const patrones = () => rutasDemo().map((r) => normalizar(r.patron.source))

  it('cada ruta /api/ de src/api tiene mock en la demo o está justificada', () => {
    expect(Object.keys(fuentes).length).toBeGreaterThan(10)
    expect(sinCubrir(fuentes, patrones())).toEqual([])
  })

  it('falla si se agrega una ruta nueva sin mock', () => {
    const conRutaNueva = { ...fuentes, '../api/nuevaApi.ts': "export const x = () => pedir('/api/ruta-sin-mock')" }
    expect(sinCubrir(conRutaNueva, patrones())).toContain('nuevaApi.ts: /api/ruta-sin-mock')
  })

  it('las exclusiones apuntan a archivos que existen', () => {
    const nombres = Object.keys(fuentes).map((r) => r.split('/').pop()!)
    for (const n of [...CUBIERTOS_POR_MOCK_EN_MEMORIA, ...Object.keys(FUERA_DE_LA_DEMO)]) expect(nombres).toContain(n)
  })
})
