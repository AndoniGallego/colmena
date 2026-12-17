import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { crearFetchMock, rutasDemo } from './rutasDemo'

const fuentes = import.meta.glob('../api/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** Los mocks en memoria de main.ts (createMockApi, createMockMrs, mockCambiosApi, setPendientesApi) reemplazan estos módulos enteros. */
const CUBIERTOS_POR_MOCK_EN_MEMORIA = ['http.ts', 'mrsApi.ts', 'cambiosApi.ts']

/** Fuera de la demo, con motivo: nunca deben llegar a una ruta de la demo. */
const FUERA_DE_LA_DEMO: Record<string, string> = {
  'navegadorApi.ts': 'navegador de la PC: solo Windows/Tauri',
  'pushApi.ts': 'notificaciones push: la demo no registra service worker (el modo foco sí tiene mock en demoAjustes)',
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

  it('con ?mock toda ruta /api/ sale del mock y la no cubierta falla cerrada con error en consola', async () => {
    const real = vi.fn(async () => new Response('real'))
    const error = vi.fn()
    const f = crearFetchMock(real as unknown as typeof fetch, rutasDemo(), error)
    const rutas = [...new Set(Object.entries(fuentes).filter(([n]) => !n.endsWith('.test.ts')).flatMap(([, c]) => literalesDeRuta(c)))]
    for (const r of rutas) for (const m of ['GET', 'POST', 'PUT', 'DELETE']) await f(r, { method: m })
    expect(real).not.toHaveBeenCalled()
    const r = await f('/api/ruta-que-no-existe', { method: 'POST', body: '{}' })
    expect(r.status).toBe(404)
    expect(error).toHaveBeenCalledWith(expect.stringContaining('/api/ruta-que-no-existe'))
    expect(real).not.toHaveBeenCalled()
  })

  it('con ?mock lo que no es /api/ (estáticos del mismo origen) pasa al fetch real', async () => {
    const real = vi.fn(async () => new Response('estatico'))
    const f = crearFetchMock(real as unknown as typeof fetch, rutasDemo(), vi.fn())
    expect(await (await f('/assets/x.svg')).text()).toBe('estatico')
    expect(real).toHaveBeenCalledOnce()
  })

  it('main.ts instala el fetch del mock cuando usarMock es verdadero', () => {
    const src = readFileSync(new URL('../main.ts', import.meta.url).pathname, 'utf8')
    expect(src).toMatch(/crearFetchMock/)
  })
})
