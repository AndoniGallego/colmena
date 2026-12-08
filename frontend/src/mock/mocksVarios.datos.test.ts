// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { LibItem } from '../api/types'
import { reunionOf, resumenOf } from '../lib/biblioteca'
import { restosDeCastellano, restosDeIngles, textosDe } from './controlIdioma'
import { createMockApi } from './mockApi'
import { mockCambios, mockArchivo } from './mockCambios'
import { createMockMrs } from './mockMrs'
import { mockAuditoria, mockTerminalesCarpetas, mockTerminalesNuevaTarea, textoPantalla } from './mockTerminales'
import { mockClaudeUso } from './mockUsoClaude'

const PROHIBIDAS = /[Oo]rquestador|Proyectos|cc@|[Aa]cme|gastos-casa|displayHome|carrusel|innovacion|Keycloak|tablero-reservas|mock-w8|wA:|w8:|w9:/
const PERMITIDOS = [/^Darío Muestra$/, /^\/|^~\//, /^[\w.-]+\/[\w./-]+$/, /^(docker|git|npm|php|tail|psql) /]
const PERSONAS = ['Ana Ejemplo', 'Bruno Prueba', 'Carla Demo', 'Darío Muestra', 'Elena Ficticia']
const PROYECTOS = ['tienda-demo', 'api-pagos-demo', 'blog-estatico', 'app-recetas']

const decodificar = (t: string) => (t.startsWith('data:') ? decodeURIComponent(t.slice(t.indexOf(',') + 1)).replace(/this\.textContent/g, '') : t)
const limpios = (v: unknown) => textosDe(v).map(decodificar)
const idiomas = ['es', 'en'] as const

function revisar(idioma: 'es' | 'en', valor: unknown, etiqueta: string) {
  const textos = limpios(valor)
  const mezcla = idioma === 'es' ? restosDeIngles : restosDeCastellano
  expect(mezcla(textos, PERMITIDOS), `${etiqueta} ${idioma} mezcla`).toEqual([])
  expect(textos.filter((t) => PROHIBIDAS.test(t)), `${etiqueta} ${idioma} prohibidas`).toEqual([])
}

const porKind = (items: LibItem[], kind: string) => items.filter((i) => i.kind === kind)

async function biblioteca(idioma: 'es' | 'en') {
  i18n.global.locale.value = idioma
  const api = createMockApi(() => {})
  const lista = await api.getLibrary({ tipo: [], session: '', desde: '', hasta: '', q: '' }, null, 500)
  const items = await Promise.all(lista.items.map((i) => api.getLibraryItem(i.id)))
  return { api, items }
}

afterEach(() => {
  i18n.global.locale.value = 'es'
})

describe('terminales de la demo', () => {
  it('tienen prompt usuario@equipo, rutas de ejemplo y texto en el idioma activo', async () => {
    for (const idioma of idiomas) {
      i18n.global.locale.value = idioma
      const board = await createMockApi(() => {}).getBoard()
      const terminales = board.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.terminales ?? []))
      expect(terminales.length).toBeGreaterThan(8)
      const pantallas = terminales.map((t) => textoPantalla(t.pane_id)).filter((p): p is string => p !== null)
      expect(pantallas.some((p) => p.includes('usuario@equipo'))).toBe(true)
      expect(pantallas.join('').includes('@notebook')).toBe(false)
      revisar(idioma, [terminales, pantallas], 'terminales')
      expect(terminales.every((t) => t.cwd.startsWith('~/proyectos/'))).toBe(true)
      const tabs = new Set(board.workspaces.flatMap((w) => w.tabs.filter((t) => t.terminales?.length).map((t) => t.id)))
      expect([...tabs].every((id) => board.workspaces.some((w) => w.tabs.some((t) => t.id === id)))).toBe(true)
    }
  })

  it('la auditoría, las carpetas y la tarea nueva salen en el idioma activo', async () => {
    for (const idioma of idiomas) {
      i18n.global.locale.value = idioma
      createMockApi(() => {})
      const carpetas = await mockTerminalesCarpetas()
      const nueva = await mockTerminalesNuevaTarea({ id: 'x', repo: '~/proyectos/tienda-demo', tarea: 'Filtro' })
      revisar(idioma, [await mockAuditoria(), carpetas, nueva], 'auditoria')
      expect(carpetas.carpetas.map((c) => c.nombre)).toEqual(expect.arrayContaining(PROYECTOS.slice(0, 2)))
    }
  })
})

describe('Biblioteca de la demo', () => {
  it('trae reunión, resumen semanal, informe de pruebas, Mermaid y un adjunto Office', async () => {
    const { items } = await biblioteca('es')
    expect(porKind(items, 'reunion').length).toBeGreaterThanOrEqual(1)
    expect(porKind(items, 'resumen').length).toBeGreaterThanOrEqual(1)
    expect(porKind(items, 'pruebas').length).toBeGreaterThanOrEqual(1)
    expect(porKind(items, 'office').length).toBeGreaterThanOrEqual(1)
    expect(items.some((i) => i.kind === 'markdown' && /flowchart|sequenceDiagram/.test(decodificar(i.src)))).toBe(true)
    expect(reunionOf(porKind(items, 'reunion')[0])?.resumen.length).toBeGreaterThan(0)
    expect(resumenOf(porKind(items, 'resumen')[0])?.propuestas.nuevas.length).toBeGreaterThan(0)
  })

  it('los ids son únicos y las sesiones existen en el tablero', async () => {
    const { api, items } = await biblioteca('es')
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length)
    const sids = new Set((await api.getBoard()).workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents.map((a) => a.session_id))))
    expect(items.filter((i) => i.session_id && !sids.has(i.session_id)).map((i) => i.session_id)).toEqual([])
  })

  it('sale en el idioma activo, sin prohibidas, y cambia entre idiomas', async () => {
    const es = await biblioteca('es')
    const en = await biblioteca('en')
    for (const [idioma, b] of [['es', es], ['en', en]] as const) {
      revisar(idioma, [b.items, await b.api.getLibrarySessions(), await b.api.getLibraryText(porKind(b.items, 'text')[0].id)], 'biblioteca')
      const reunion = porKind(b.items, 'reunion')[0]
      revisar(idioma, await b.api.getLibraryCharla(reunion.id), 'charla')
    }
    expect(es.items.map((i) => i.title)).not.toEqual(en.items.map((i) => i.title))
  })

  it('la charla usa personas de la lista', async () => {
    const { api, items } = await biblioteca('es')
    const charla = await api.getLibraryCharla(porKind(items, 'reunion')[0].id)
    expect(charla).toMatch(/Ana|Bruno|Carla/)
    expect(charla).not.toMatch(/Luis/)
  })
})

describe('Cambios de la demo', () => {
  it('salen en el idioma activo y con rutas de ejemplo', async () => {
    for (const idioma of idiomas) {
      i18n.global.locale.value = idioma
      const c = await mockCambios()
      const diffs = await Promise.all(c.archivos.map((a) => mockArchivo('s', a.path)))
      revisar(idioma, [c, diffs], 'cambios')
      expect(diffs.some((d) => d.diff.length > 0)).toBe(true)
    }
  })
})

describe('MRs de la demo', () => {
  it('usan las personas de ejemplo, el grupo ejemplo/tienda-demo y el idioma activo', async () => {
    for (const idioma of idiomas) {
      i18n.global.locale.value = idioma
      const api = createMockMrs()
      const lista = await api.listar()
      const opciones = await api.opciones('mock-w1-p1')
      const rama = await api.rama('/home/usuario/proyectos/tienda-demo', 'feature/DEMO-90')
      const redactado = await api.redactar('/home/usuario/proyectos/tienda-demo', 'feature/DEMO-90', 'develop')
      revisar(idioma, [lista, opciones, rama, redactado], 'mrs')
      const nombres = textosDe([lista.items.map((m) => [m.autor, m.reviewers, m.aprobaciones.por]), opciones.equipo]).filter((t) => t.includes(' '))
      expect(nombres.length).toBeGreaterThan(0)
      expect(nombres.filter((n) => !PERSONAS.includes(n))).toEqual([])
      expect(lista.items.every((m) => m.repo.startsWith('ejemplo/tienda-demo/'))).toBe(true)
      expect(lista.items.every((m) => PROYECTOS.includes(m.repo_corto))).toBe(true)
    }
  }, 15_000)
})

describe('uso, memoria, notas y limpieza de la demo', () => {
  it('el uso de Claude lista los proyectos de ejemplo en el idioma activo', () => {
    for (const idioma of idiomas) {
      i18n.global.locale.value = idioma
      const dia = { fecha: '2026-12-08', input: 1, cache_write: 1, cache_read: 1, output: 1, mensajes: 1, total: 400_000 }
      const uso = mockClaudeUso([dia], dia)
      revisar(idioma, uso.desglose, 'uso')
      const proyectos = uso.desglose['7d'].proyectos.filter((f) => f.tipo === '').map((f) => f.nombre)
      expect(proyectos.every((p) => PROYECTOS.includes(p))).toBe(true)
      expect(proyectos.length).toBeGreaterThanOrEqual(4)
    }
  })

  it('memoria, notas y limpieza salen en el idioma activo', async () => {
    for (const idioma of idiomas) {
      i18n.global.locale.value = idioma
      const api = createMockApi(() => {})
      const citas = await Promise.all([
        api.getMemoriaCita({ tipo: 'sesion', session_id: '5f0c2a71-8e4b-4d0a-9a51-2c7e3b9d1f64', turno: 128 }),
        api.getMemoriaCita({ tipo: 'sesion', session_id: 'b81e44d2-37a9-4c1f-8e0d-6a2f9c04e713', turno: 42 }),
        api.getMemoriaCita({ tipo: 'engram', id: 412 } as never),
      ])
      const limpieza = await api.getLimpieza(7)
      const preview = await api.previewLimpieza(limpieza.items.map((i) => ({ tipo: i.tipo, target_id: i.target_id })) as never)
      const errores: unknown[] = []
      await api.ejecutarLimpieza({ items: [{ tipo: 'tab', target_id: 'm2:t1' }] } as never, { onItem: (x: unknown) => errores.push(x), onFin: () => {} } as never, new AbortController().signal)
      revisar(idioma, [await api.getMemoriaEstado(), citas, await api.listarNotas(), limpieza, preview, errores], 'varios')
      expect(limpieza.items.length).toBeGreaterThan(3)
    }
  }, 15_000)
})

const fuentes = import.meta.glob('./*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const DOMINIO = /stock|reserva|prestashop|stockreservation|return_to|sso\b|sobreventa|módulo de (reservas|stock)/i

describe('datos que delatan trabajo real', () => {
  it('ningún .ts del mock menciona stock, reservas, PrestaShop, SSO ni módulos reales', () => {
    const archivos = Object.entries(fuentes).filter(([ruta]) => !ruta.endsWith('.test.ts'))
    expect(archivos.map(([ruta]) => ruta)).toContain('./mockPeor.ts')
    const hallazgos = archivos.flatMap(([ruta, src]) => src.split('\n').flatMap((l, i) => (DOMINIO.test(l) ? [`${ruta}:${i + 1}`] : [])))
    expect(hallazgos).toEqual([])
  })
})
