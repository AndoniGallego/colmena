// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import type { Agent } from '../api/types'
import { restosDeCastellano, restosDeIngles, textosDe } from './controlIdioma'
import { createMockApi } from './mockApi'
import { parseSegments } from '../lib/segments'
import type { AvisoKindBase } from '../api/types'
import fuente from './mockApi.ts?raw'

const PROHIBIDAS = /[Oo]rquestador|Proyectos|cc@|[Aa]cme|gastos-casa|displayHome|carrusel|innovacion|Keycloak/
const PERMITIDOS = [/^\/|^~\//, /^[\w.-]+\/[\w./-]+$/, /^(docker|git|npm|php) /]
const agentes = (b: { workspaces: { tabs: { agents: Agent[] }[] }[] }) => b.workspaces.flatMap((w) => w.tabs.flatMap((t) => t.agents))
const sembrar = async (idioma: 'es' | 'en') => {
  i18n.global.locale.value = idioma
  const api = createMockApi(() => {})
  const board = await api.getBoard()
  return { api, board, copias: await api.getLimpiezaCopias() }
}

afterEach(() => {
  i18n.global.locale.value = 'es'
  window.history.replaceState({}, '', '/')
})

describe('datos del tablero de la demo', () => {
  it('en inglés no quedan restos de castellano', async () => {
    const { board, copias } = await sembrar('en')
    expect(restosDeCastellano(textosDe([board, copias]), PERMITIDOS)).toEqual([])
  })

  it('en castellano no quedan restos de inglés', async () => {
    const { board, copias } = await sembrar('es')
    expect(restosDeIngles(textosDe([board, copias]), PERMITIDOS)).toEqual([])
  })

  it('cambia de idioma el mismo tablero', async () => {
    const es = await sembrar('es')
    const en = await sembrar('en')
    expect(agentes(es.board).map((x) => x.title)).not.toEqual(agentes(en.board).map((x) => x.title))
  })

  it('tiene entre 5 y 6 workspaces con IAs distintas, una trabada y costo en las activas', async () => {
    const { board } = await sembrar('es')
    const ags = agentes(board)
    expect(board.workspaces.length).toBeGreaterThanOrEqual(5)
    expect(board.workspaces.length).toBeLessThanOrEqual(6)
    expect(new Set(ags.map((x) => x.kind))).toEqual(new Set(['claude', 'cursor', 'codex', 'gemini']))
    expect(ags.some((x) => x.traba?.tipo === 'repetida' && x.traba.detalle && x.traba.desde > 0)).toBe(true)
    expect(ags.filter((x) => x.status !== 'idle' && x.status !== 'done').every((x) => !!x.uso && x.uso.total > 0)).toBe(true)
    expect(ags.every((x) => !!x.uso)).toBe(true)
    expect(new Set(ags.map((x) => x.modo).filter(Boolean))).toEqual(new Set(['default', 'plan', 'acceptEdits']))
  })

  it('hay una Obrera Claude y una Obrera Cursor en copia aparte, con tildes en los títulos', async () => {
    const { board } = await sembrar('es')
    const tabs = board.workspaces.flatMap((w) => w.tabs)
    const claude = tabs.find((t) => t.label.startsWith('Obrera Claude'))
    const cursor = tabs.find((t) => t.label.startsWith('Obrera Cursor'))
    expect(claude?.agents[0].kind).toBe('claude')
    expect(cursor?.agents[0].kind).toBe('cursor')
    expect(claude?.agents[0].cwd).toMatch(/^\/home\/usuario\/proyectos\/tienda-demo-/)
    expect(agentes(board).some((x) => /[áéíóú]/.test(x.title))).toBe(true)
  })

  it('mantiene el pane wP:p1 y su título para el despertador de la demo', async () => {
    const { board } = await sembrar('es')
    expect(agentes(board).find((x) => x.pane_id === 'wP:p1')?.title).toBe('Reintentos del cliente de pasarela')
  })

  it('devuelve tres copias huérfanas: borrable, con cambios sin commitear y olvidable', async () => {
    const { copias } = await sembrar('es')
    expect(copias).toHaveLength(3)
    expect(copias.some((c) => c.borrable && !c.olvidable)).toBe(true)
    expect(copias.some((c) => !c.borrable && !c.olvidable)).toBe(true)
    expect(copias.some((c) => c.olvidable)).toBe(true)
  })

  it('ningún texto usa palabras prohibidas ni datos reales', async () => {
    for (const idioma of ['es', 'en'] as const) {
      const { board, copias } = await sembrar(idioma)
      expect(textosDe([board, copias]).filter((t) => PROHIBIDAS.test(t))).toEqual([])
    }
  })

  it('los diálogos de permiso salen en el idioma activo', async () => {
    for (const idioma of ['es', 'en'] as const) {
      i18n.global.locale.value = idioma
      const api = createMockApi(() => {})
      const bloqueada = agentes(await api.getBoard()).find((x) => x.status === 'blocked')!
      const d = await api.getDialog(bloqueada.session_id!)
      const malos = (idioma === 'es' ? restosDeIngles : restosDeCastellano)(textosDe(d), PERMITIDOS)
      expect(malos).toEqual([])
      expect(textosDe(d).filter((t) => PROHIBIDAS.test(t))).toEqual([])
    }
  })

  it('los diálogos salen en el idioma activo para cada variante de ?dialog=', async () => {
    for (const idioma of ['es', 'en'] as const) {
      for (const variante of ['bash', 'edit', 'question', 'multi', 'several', 'unknown', 'pedido']) {
        window.history.replaceState({}, '', `/?dialog=${variante}`)
        i18n.global.locale.value = idioma
        const api = createMockApi(() => {})
        const bloqueada = agentes(await api.getBoard()).find((x) => x.status === 'blocked')!
        const d = await api.getDialog(bloqueada.session_id!)
        const malos = (idioma === 'es' ? restosDeIngles : restosDeCastellano)(textosDe(d), PERMITIDOS)
        expect(malos, `${idioma} ${variante}`).toEqual([])
        expect(textosDe(d).filter((t) => PROHIBIDAS.test(t)), `${idioma} ${variante}`).toEqual([])
      }
    }
  }, 30_000)
})

const TIPOS_DE_BLOQUE = ['plan', 'estado', 'pruebas', 'opciones', 'kanban', 'timeline', 'grafico', 'diagrama']
const KINDS: AvisoKindBase[] = ['asks', 'blocked', 'done', 'terminal', 'cierre', 'encadenar', 'vigia', 'mr', 'entorno', 'test', 'progreso', 'pestana', 'trabada']
const transcriptDe = async (api: ReturnType<typeof createMockApi>, sid = 'mock-w1-p1') => (await api.getTranscript(sid, undefined, 1000)).items
const textosDeChat = (items: { text: string; summary: string }[]) => items.flatMap((i) => [parseSegments(i.text), i.summary])

describe('chat de ejemplo y avisos de la demo', () => {
  it('la sesión principal trae un bloque de cada tipo y los parsers los aceptan', async () => {
    const { api } = await sembrar('es')
    const segmentos = (await transcriptDe(api)).filter((i) => i.kind === 'claude').flatMap((i) => parseSegments(i.text))
    const tipos = new Set(segmentos.map((s) => s.type))
    for (const t of TIPOS_DE_BLOQUE) expect(tipos.has(t as never), t).toBe(true)
    expect(tipos.has('pending' as never)).toBe(false)
    const graficos = segmentos.filter((s) => s.type === 'grafico')
    expect(graficos.some((g) => (g as unknown as { data: { tipo: string } }).data.tipo === 'barras')).toBe(true)
    const diagramas = segmentos.filter((s) => s.type === 'diagrama').map((s) => (s as unknown as { data: { tipo?: string } }).data.tipo)
    expect(new Set(diagramas).size).toBeGreaterThanOrEqual(3)
  })

  it('cada bloque de la conversación se arma en el idioma activo', async () => {
    const es = parseSegments((await transcriptDe((await sembrar('es')).api)).map((i) => i.text).join('\n\n'))
    const en = parseSegments((await transcriptDe((await sembrar('en')).api)).map((i) => i.text).join('\n\n'))
    expect(es.length).toBe(en.length)
    expect(textosDe(es)).not.toEqual(textosDe(en))
  })

  it('los avisos cubren todos los tipos, con nombres de la colmena y sin Orquestador', async () => {
    const { api } = await sembrar('es')
    const { items } = await api.getAvisos(1000, 0, true)
    expect(new Set(items.map((a) => a.kind))).toEqual(new Set(KINDS))
    expect(items.some((a) => /Obrera (Claude|Cursor)/.test(a.titulo))).toBe(true)
    expect(items.filter((a) => /terminó/.test(a.titulo) && /Orquestador/.test(a.titulo))).toEqual([])
    const vigia = items.find((a) => a.kind === 'vigia')!
    expect(`${vigia.titulo} ${vigia.cuerpo}`).not.toMatch(/centinela|\bdios\b|planes|cadenas/i)
    expect(new Set(items.map((a) => a.id)).size).toBe(items.length)
  })

  it('los avisos y la conversación no mezclan idiomas ni traen datos reales', async () => {
    for (const idioma of ['es', 'en'] as const) {
      const { api } = await sembrar(idioma)
      const textos = textosDe([textosDeChat(await transcriptDe(api)), (await api.getAvisos(1000, 0, true)).items, await api.getPedidosPestana()])
      const mezcla = idioma === 'es' ? restosDeIngles : restosDeCastellano
      expect(mezcla(textos, PERMITIDOS), idioma).toEqual([])
      expect(textos.filter((t) => PROHIBIDAS.test(t)), idioma).toEqual([])
    }
  })

  it('la propuesta de traspaso apunta a paneles que existen', async () => {
    const { api, board } = await sembrar('es')
    const panes = new Set(agentes(board).map((x) => x.pane_id))
    for (const tipo of ['workspace_nuevo', 'existente', 'tab_nuevo']) {
      const msg = await api.proponerVariante({ destino_tipo: tipo })
      const json = /```traspaso\n([\s\S]*?)\n```/.exec(msg.text)![1]
      const t = JSON.parse(json) as { pane_id: string; origen: string; destino: string }
      expect(panes.has(t.pane_id), tipo).toBe(true)
      expect(`${t.origen} ${t.destino}`).not.toMatch(/w8|wF/)
    }
  })

  it('los pedidos de pestaña usan datos neutros', async () => {
    const { api } = await sembrar('es')
    const pedidos = await api.getPedidosPestana()
    expect(textosDe(pedidos).filter((t) => /Mock|\/mock\//.test(t))).toEqual([])
  })

  it('el error de sesión inexistente sale en el idioma activo', async () => {
    i18n.global.locale.value = 'en'
    const api = createMockApi(() => {})
    await expect(api.getDialog('mock-no-existe')).rejects.toMatchObject({ message: expect.not.stringMatching(/sesión/) })
    i18n.global.locale.value = 'es'
    const apiEs = createMockApi(() => {})
    await expect(apiEs.getDialog('mock-no-existe')).rejects.toMatchObject({ message: expect.stringMatching(/sesión/) })
  })

  it('ningún error ni texto visible del mock sale fijo en castellano', () => {
    const sinTx = [...fuente.matchAll(/new ApiError\(\s*\d+,\s*(['"`])/g)].map((m) => fuente.slice(m.index!, m.index! + 90)).filter((t) => !t.includes('SIN_PREGUNTA'))
    expect(sinTx).toEqual([])
    expect(fuente).not.toMatch(/error: '/)
  })

  it('subagentes, resumen y ticket de cada sesión salen en el idioma activo y cuentan la misma historia', async () => {
    for (const idioma of ['es', 'en'] as const) {
      const { api, board } = await sembrar(idioma)
      const mezcla = idioma === 'es' ? restosDeIngles : restosDeCastellano
      const subs = await api.getSubagentes('mock-w1-p1')
      expect(mezcla(textosDe(subs), PERMITIDOS), idioma).toEqual([])
      const principal = agentes(board).find((x) => x.pane_id === 'w1:p1')!
      const dig = await api.getDigest(principal.session_id!)
      expect(mezcla(textosDe(dig), PERMITIDOS), idioma).toEqual([])
      const page = await api.getTranscript(principal.session_id!, undefined, 1000)
      expect(page.status_line.ticket).toMatch(/DEMO-40/)
      const rec = /receta|recipe/i
      expect(rec.test(principal.title)).toBe(true)
      expect(rec.test(JSON.stringify(page.items.map((i) => i.text)))).toBe(true)
      expect(rec.test(textosDe(dig).join(' '))).toBe(true)
    }
  })

  it('el aviso de cierre apunta a una pestaña que ya no está en el tablero', async () => {
    const { api, board } = await sembrar('es')
    const cierre = (await api.getAvisos(1000, 0, true)).items.find((a) => a.kind === 'cierre')!
    expect(board.workspaces.flatMap((w) => w.tabs).some((t) => t.id === cierre.pane_id)).toBe(false)
  })

  it('en inglés no aparece «Obrera» en el tablero, los avisos ni los pedidos', async () => {
    const { api, board } = await sembrar('en')
    const textos = textosDe([board, (await api.getAvisos(1000, 0, true)).items, await api.getPedidosPestana()])
    expect(textos.filter((t) => /Obrera/.test(t))).toEqual([])
  })

  it('ningún título de sesión ni pestaña es solo el nombre de una IA o «tests»', async () => {
    for (const idioma of ['es', 'en'] as const) {
      const { board } = await sembrar(idioma)
      const sueltos = /^(claude|codex|gemini|cursor|tests?)$/i
      const nombres = [...agentes(board).map((a) => a.title ?? ''), ...board.workspaces.flatMap((w) => w.tabs.map((t) => t.label))]
      expect(nombres.filter((n) => sueltos.test(n.trim())), idioma).toEqual([])
    }
  })

  it('el workspace de recetas del panel no se llama «ejemplo»', async () => {
    for (const idioma of ['es', 'en'] as const) {
      const { board } = await sembrar(idioma)
      expect(board.workspaces.filter((w) => /ejemplo|sample/i.test(w.label ?? '')), idioma).toEqual([])
    }
  })
})
