import { createSSRApp, defineComponent, h, provide, ssrContextKey, type SetupContext } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { PedidoPestana } from '../api/types'

vi.mock('../motion', () => ({ gsap: {}, isSoft: () => true, useGsap: () => ({ run: (fn: () => void) => fn() }) }))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))

const { default: PedidoPestanaCard } = await import('./PedidoPestanaCard.vue')

const base: PedidoPestana = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  carpeta: '/home/usuario/proyecto',
  mensaje: 'Arrancá con este contexto',
  origen: { pane_id: 'w1:p1', nombre: 'Tienda plugins', session_id: '' },
  ts: 1_800_000_000,
  vence: 1_800_000_900,
}

type Card = typeof PedidoPestanaCard & {
  setup: NonNullable<(typeof PedidoPestanaCard)['setup']>
  ssrRender: (...args: unknown[]) => void
  __scopeId?: string
  props: Record<string, unknown>
}

const PC = PedidoPestanaCard as Card

function host(pedido: PedidoPestana, emit: SetupContext['emit'], prep?: (b: Record<string, unknown>) => void) {
  return defineComponent({
    props: PC.props,
    emits: ['abrir', 'rechazar'],
    __scopeId: PC.__scopeId,
    setup(props: { pedido: PedidoPestana; busy?: boolean }) {
      provide(ssrContextKey, { modules: new Set<string>() })
      const bindings = PC.setup(props as Parameters<Card['setup']>[0], {
        emit,
        attrs: {},
        slots: {},
        expose: () => {},
      }) as Record<string, unknown>
      prep?.(bindings)
      return bindings
    },
    ssrRender: PC.ssrRender,
  } as Parameters<typeof defineComponent>[0])
}

async function renderCard(pedido: PedidoPestana, emit: SetupContext['emit'] = () => {}) {
  const Host = host(pedido, emit)
  return renderToString(createSSRApp({ render: () => h(Host, { pedido }) }))
}

async function renderCardProps(
  pedido: PedidoPestana,
  extra: { compact?: boolean; notch?: boolean } = {},
) {
  const Host = defineComponent({
    props: { ...(PC.props as object), compact: { type: Boolean }, notch: { type: Boolean } },
    emits: ['abrir', 'rechazar'],
    __scopeId: PC.__scopeId,
    setup(props: { pedido: PedidoPestana; compact?: boolean; notch?: boolean }) {
      provide(ssrContextKey, { modules: new Set<string>() })
      return PC.setup(props as Parameters<Card['setup']>[0], {
        emit: () => {},
        attrs: {},
        slots: {},
        expose: () => {},
      }) as Record<string, unknown>
    },
    ssrRender: PC.ssrRender,
  } as Parameters<typeof defineComponent>[0])
  return renderToString(createSSRApp({ render: () => h(Host, { pedido, ...extra }) }))
}

describe('PedidoPestanaCard', () => {
  it('muestra sesión, carpeta, mensaje y botones', async () => {
    const html = await renderCard(base)
    expect(html).toContain('Tienda plugins')
    expect(html).toContain('/home/usuario/proyecto')
    expect(html).toContain('Arrancá con este contexto')
    expect(html).toContain('Abrir')
    expect(html).toContain('No')
  })

  it('modo notch: el nombre va entero y lo que se recorta es el verbo', async () => {
    const html = await renderCardProps({ ...base, pestanas: [{ nombre: 'A', tipo: 'terminal', carpeta: '/x' }] }, { notch: true, compact: true })
    expect(html).toMatch(/class="verbo"[^>]*>(?:<!--\[-->)?\s*pide 1 pestaña\s*(?:<!--\]-->)?<\/span>/)
    const { default: src } = await import('./PedidoPestanaCard.vue?raw')
    expect(src).toMatch(/\.ppc\.notch \.sesion b \{[^}]*flex: none;[^}]*max-width: 65%/)
    expect(src).toMatch(/\.ppc\.notch \.verbo \{[^}]*text-overflow: ellipsis/)
  })

  it('modo notch: sin título propio de pedido y clase notch', async () => {
    const html = await renderCardProps(base, { notch: true, compact: true })
    expect(html).toMatch(/\bnotch\b/)
    expect(html).not.toMatch(/Pedido de pestaña/i)
    expect(html).toContain('Tienda plugins')
    expect(html).toContain('Abrir')
    expect(html).toContain('No')
  })

  it('modo campana: conserva el encabezado de pedido', async () => {
    const html = await renderCard(base)
    expect(html).toContain('Pedido de pestaña')
  })

  it('lista pestañas y nombre de tarjeta', async () => {
    const pedido = {
      ...base,
      mensaje: '',
      tarjeta: 'Workspace',
      pestanas: [
        { nombre: 'API', tipo: 'claude' as const, carpeta: '/home/usuario/proyecto', mensaje: 'Hola' },
        { nombre: 'Logs', tipo: 'terminal' as const, carpeta: '/var/log', comando: 'tail -f x' },
      ],
    }
    const html = await renderCard(pedido)
    expect(html).toContain('Workspace')
    expect(html).toContain('API')
    expect(html).toContain('Logs')
    expect(html).toContain('tail -f x')
    expect(html).toContain('2 pestañas')
  })
})

describe('PedidoPestanaCard: mensajes de cada pestaña (A1)', () => {
  const largo = 'Línea uno\nLínea dos\nLínea tres\nLínea cuatro\nLínea cinco que no se ve recortada'
  const multi: PedidoPestana = {
    ...base,
    mensaje: '',
    tarjeta: 'Workspace',
    pestanas: [
      { nombre: 'API', tipo: 'claude', carpeta: '/home/usuario/proyecto', mensaje: 'Revisá el endpoint de pagos' },
      { nombre: 'Front', tipo: 'claude', carpeta: '/home/usuario/proyecto', mensaje: largo },
      { nombre: 'Logs', tipo: 'terminal', carpeta: '/var/log', comando: 'tail -f x' },
    ],
  }

  it('muestra el mensaje de cada pestaña claude con la etiqueta de origen', async () => {
    const html = await renderCard(multi)
    expect(html).toContain('Revisá el endpoint de pagos')
    expect(html).toContain('Línea uno')
    expect(html.split('Mensaje para Claude (lo escribió otra sesión)').length - 1).toBe(2)
  })

  it('"Ver todo" por pestaña solo en mensajes largos y expande', async () => {
    const cerrado = await renderCard(multi)
    expect(cerrado.split('Ver todo').length - 1).toBe(1)
    expect(cerrado).toContain('recortado tab-msg')
    const Host = host(multi, () => {}, (b) => {
      ;(b.abiertos as { value: number[] }).value = [1]
    })
    const abierto = await renderToString(createSSRApp({ render: () => h(Host, { pedido: multi }) }))
    expect(abierto).toContain('Ver menos')
    expect(abierto).not.toContain('recortado tab-msg')
  })

  it('no promete el modo manual: las sesiones pedidas arrancan en el modo global', async () => {
    expect(await renderCard(multi)).not.toContain('preguntando antes de cada herramienta')
    expect(await renderCard(base)).not.toContain('preguntando antes de cada herramienta')
  })
})

describe('PedidoPestanaCard: pedido para cerrar una terminal', () => {
  const cerrar: PedidoPestana = {
    ...base,
    carpeta: '',
    mensaje: '',
    accion: 'cerrar',
    terminal: { pane_id: 'w2:p1', titulo: 'npm run dev', cwd: '~/Proyectos/front', proceso: 'node', estado: 'corriendo', donde: 'Front / Dev' },
  }

  it('dice qué terminal se cierra, dónde y qué corre, con botones Cerrar y No', async () => {
    const html = await renderCard(cerrar)
    expect(html).toContain('Cerrar terminal')
    expect(html).toContain('npm run dev')
    expect(html).toContain('~/Proyectos/front')
    expect(html).toContain('node')
    expect(html).toContain('pide cerrar una terminal')
    expect(html).toContain('aria-label="Cerrar la terminal"')
    expect(html).toContain('aria-label="No cerrar"')
    expect(html).not.toContain('Pedido de pestaña')
    expect(html).not.toContain('>Abrir<')
  })
})

describe('PedidoPestanaCard: pedido de trabajador Cursor', () => {
  const cursor: PedidoPestana = {
    ...base,
    carpeta: '/home/usuario/repo',
    nombre: 'Renombrar helpers',
    mensaje: 'Renombrá foo a bar en a.py y b.py; no toques tests',
    accion: 'cursor',
    cursor: { modelo: 'composer-2.5-fast' },
  }

  it('dice que pide una Abeja Cursor, con carpeta, pedido, aviso y botones Lanzar y No', async () => {
    const html = await renderCard(cursor)
    expect(html).toContain('Abeja Cursor')
    expect(html).toContain('pide una Abeja Cursor')
    expect(html).toContain('/home/usuario/repo')
    expect(html).toContain('Renombrá foo a bar en a.py y b.py; no toques tests')
    expect(html).toContain('composer-2.5-fast')
    expect(html).toContain('Cursor trabaja en una copia aparte y solo dentro del aislamiento de Cursor.')
    expect(html).not.toContain('sin poder correr comandos')
    expect(html).toContain('aria-label="Lanzar la Abeja Cursor"')
    expect(html).toContain('aria-label="No lanzar"')
    expect(html).toContain('>Lanzar<')
    expect(html).not.toContain('Pedido de pestaña')
    expect(html).not.toContain('preguntando antes de cada herramienta')
  })

  it('con ia codex dice abeja Codex en título, frase, aviso y botón; sin ia sigue siendo Cursor', async () => {
    const html = await renderCard({ ...cursor, cursor: { ia: 'codex' } })
    expect(html).toContain('pide una Abeja Codex')
    expect(html).toContain('Codex trabaja en una copia aparte')
    expect(html).toContain('aria-label="Lanzar la Abeja Codex"')
    expect(html).not.toContain('Abeja Cursor')
    expect(await renderCard({ ...cursor, cursor: {} })).toContain('pide una Abeja Cursor')
  })

  it('una IA desconocida se muestra como tal y no ofrece Lanzar', async () => {
    const html = await renderCard({ ...cursor, cursor: { iaDesconocida: 'zzz' } })
    expect(html).toContain('Abeja zzz (desconocida)')
    expect(html).not.toContain('>Lanzar<')
    expect(html).toContain('>No<')
    expect(html).not.toContain('Abeja Cursor')
  })

  it('el aviso de aislamiento vale para cualquier IA', async () => {
    expect(await renderCard(cursor)).toContain('Cursor trabaja en una copia aparte y solo dentro del aislamiento de Cursor.')
  })

  it('el pedido largo se recorta a 6 líneas con Ver todo', async () => {
    const largo = { ...cursor, mensaje: 'x'.repeat(500) }
    const html = await renderCard(largo)
    expect(html).toContain('recortado cursor-msg')
    expect(html).toContain('Ver todo')
    const corto = await renderCard(cursor)
    expect(corto).not.toContain('Ver todo')
    const Host = host(largo, () => {}, (b) => {
      ;(b.cursorAbierto as { value: boolean }).value = true
    })
    const abierto = await renderToString(createSSRApp({ render: () => h(Host, { pedido: largo }) }))
    expect(abierto).toContain('Ver menos')
    expect(abierto).not.toContain('recortado cursor-msg')
  })

  it('sin modelo no muestra la línea del modelo', async () => {
    const html = await renderCard({ ...cursor, cursor: {} })
    expect(html).not.toContain('Modelo')
  })
})

describe('PedidoPestanaCard: cierre de sesión, pestaña o tarjeta', () => {
  const cierre = (objetivo: 'sesion' | 'pestana' | 'tarjeta'): PedidoPestana => ({
    ...base,
    accion: 'cerrar',
    cierre: {
      objetivo,
      tipo: objetivo === 'tarjeta' ? 'workspace' : 'tab',
      target_id: 'w1:t1',
      label: 'Pestaña API',
      workspace_label: 'Tienda demo',
      carpeta: '/home/usuario/proyecto',
      sesiones: 1,
      terminales: 2,
    },
  })
  const trab = { trabajando: true, estados: ['working'], huella: 'h' }

  async function conVista(pedido: PedidoPestana, vista?: typeof trab, emit: (...a: unknown[]) => void = () => {}) {
    const Host = defineComponent({
      props: { ...(PC.props as object), vista: { type: Object } },
      emits: ['abrir', 'rechazar'],
      __scopeId: PC.__scopeId,
      setup(props: { pedido: PedidoPestana }) {
        provide(ssrContextKey, { modules: new Set<string>() })
        return PC.setup(props as Parameters<Card['setup']>[0], {
          emit,
          attrs: {},
          slots: {},
          expose: () => {},
        } as unknown as SetupContext) as Record<string, unknown>
      },
      ssrRender: PC.ssrRender,
    } as Parameters<typeof defineComponent>[0])
    return { html: await renderToString(createSSRApp({ render: () => h(Host, { pedido, vista }) })), Host }
  }

  it('muestra qué se cierra y Cerrar', async () => {
    const { html } = await conVista(cierre('pestana'))
    expect(html).toContain('Cerrar pestaña')
    expect(html).toContain('pide cerrar una pestaña')
    expect(html).toContain('Pestaña API')
    expect(html).toContain('Tienda demo')
    expect(html).toContain('/home/usuario/proyecto')
    expect(html).toContain('1 sesión de Claude · 2 terminales')
    expect(html).toContain('Antes de cerrar, se le pide a cada sesión de Claude que guarde lo que tenía.')
    expect(html).toMatch(/>\s*Cerrar\s*</)
    expect(html).not.toContain('Cerrar igual')
    expect(html).toContain('aria-label="Cerrar la pestaña"')
    // La región viva queda montada (vacía) para que el aviso de "trabajando" se anuncie al aparecer.
    expect(html).toMatch(/role="status"[^>]*>\s*(<!--[^>]*-->\s*)*<\/div>/)
  })

  it('muestra el espacio y el nombre del objetivo; el id interno queda solo en el title', async () => {
    const { html } = await conVista(cierre('pestana'))
    expect(html).toMatch(/class="term-donde[^"]*"[^>]*>Tienda demo<\/p>/)
    expect(html).not.toMatch(/>[^<]*w1:t1[^<]*</)
    expect(html).toContain('title="w1:t1"')
    const sinEspacio: PedidoPestana = { ...cierre('sesion'), cierre: { ...cierre('sesion').cierre!, workspace_label: '' } }
    const h2 = (await conVista(sinEspacio)).html
    expect(h2).not.toContain('class="term-donde')
    expect(h2).not.toMatch(/>[^<]*w1:t1[^<]*</)
  })

  it('con la vista trabajando muestra el aviso y Cerrar igual', async () => {
    const { html } = await conVista(cierre('pestana'), trab)
    expect(html).toContain('role="status"')
    expect(html).toContain('Está trabajando')
    expect(html).toContain('Si cerrás igual, no se le pide que guarde.')
    expect(html).toMatch(/>\s*Cerrar igual\s*</)
    expect(html).toContain('aria-label="Cerrar la pestaña igual"')
    expect(html).not.toContain('Antes de cerrar, se le pide')
  })

  it('el botón principal emite abrir con el id', async () => {
    const emit = vi.fn()
    const pedido = cierre('sesion')
    const Host = host(pedido, emit as unknown as SetupContext['emit'], (b) => (b.onAbrir as () => void)())
    await renderToString(createSSRApp({ render: () => h(Host, { pedido }) }))
    expect(emit).toHaveBeenCalledWith('abrir', base.id)
  })

  it('una sesión no muestra conteo ni lo dice de la tarjeta', async () => {
    const { html } = await conVista(cierre('sesion'))
    expect(html).toContain('pide cerrar una sesión')
    expect(html).not.toContain('sesión de Claude ·')
    const t = (await conVista(cierre('tarjeta'))).html
    expect(t).toContain('pide cerrar una tarjeta')
    expect(t).toContain('1 sesión de Claude · 2 terminales')
  })
})

describe('PedidoPestanaCard: relación hermana', () => {
  it('muestra la etiqueta solo si es hermana', async () => {
    const con = await renderCardProps({ ...base, relacion: 'hermana' }, {})
    expect(con).toContain('Como hermana: cuelga de la madre de quien pide')
    expect(await renderCardProps(base, {})).not.toContain('Como hermana')
  })
})

describe('PedidoPestanaCard: leyó otra sesión antes de pedir (CA20)', () => {
  const leido: PedidoPestana = { ...base, leyo_otra_sesion: { nombre: 'Pagos', ts: 1_800_000_000 } }
  const cursor: PedidoPestana = { ...leido, accion: 'cursor', nombre: 'N', cursor: {} }

  it('muestra la línea en modo normal, compacto y notch, en cualquier tipo de pedido', async () => {
    for (const p of [leido, cursor]) {
      for (const extra of [{}, { compact: true }, { notch: true, compact: true }]) {
        const html = await renderCardProps(p, extra)
        expect(html).toContain('Antes de pedir esto, leyó la sesión «Pagos»')
      }
    }
  })

  it('sin lectura no la muestra y el botón sigue habilitado', async () => {
    const html = await renderCard(base)
    expect(html).not.toContain('leyó la sesión')
    const conLectura = await renderCard(leido)
    expect(conLectura).not.toMatch(/<button[^>]*disabled[^>]*>\s*Abrir/)
  })
})

describe('PedidoPestanaCard: acciones nuevas del MCP', () => {
  it('mensaje: a qué sesión y qué texto, con Mandar y No', async () => {
    const html = await renderCard({
      ...base, carpeta: '', mensaje: 'revisá el MR', accion: 'mensaje',
      envio: { pane_id: 'w2:p1', nombre: 'Backend' },
    })
    expect(html).toContain('pide mandarle un mensaje a «Backend»')
    expect(html).toContain('revisá el MR')
    expect(html).toContain('>Mandar<')
    expect(html).not.toContain('pide abrir una pestaña')
    expect(html).not.toContain('preguntando antes de cada herramienta')
  })

  it('programada: hora y destino, con Programar', async () => {
    const html = await renderCard({
      ...base, carpeta: '', mensaje: 'acordate del deploy', accion: 'programada',
      programada: { cuando: '09:30', pane_id: 'w1:p1', nombre: 'Tienda plugins' },
    })
    expect(html).toContain('pide programar un mensaje para las 09:30 a «Tienda plugins»')
    expect(html).toContain('acordate del deploy')
    expect(html).toContain('>Programar<')
  })

  it('programada por evento: muestra el cuándo en palabras', async () => {
    const html = await renderCard({
      ...base, carpeta: '', mensaje: 'mirá el pipeline', accion: 'programada',
      programada: { cuando: '', cuando_texto: 'en 30 min', pane_id: 'w1:p1', nombre: 'Tienda plugins' },
    })
    expect(html).toContain('pide programar un mensaje en 30 min a «Tienda plugins»')
  })

  it('tarea: ticket y carpeta, con Crear', async () => {
    const html = await renderCard({
      ...base, carpeta: '/home/usuario/repo', mensaje: 'mirá el CA2', nombre: 'SITE-12', accion: 'tarea',
      tarea: { ticket: 'SITE-12' },
    })
    expect(html).toContain('pide una abeja Claude para SITE-12')
    expect(html).toContain('/home/usuario/repo')
    expect(html).toContain('mirá el CA2')
    expect(html).toContain('>Crear<')
  })

  it('mr_sesion: muestra rama y repo y emite abrir', async () => {
    const pedido: PedidoPestana = {
      ...base, carpeta: '/home/usuario/clon', mensaje: 'Colmena: el MR !12 tiene conflictos', accion: 'mr_sesion',
      origen: { pane_id: '', nombre: 'Colmena', session_id: '' },
      mr_sesion: { ref: '7:12', repo: '/home/usuario/clon', rama: 'feature/x', repo_corto: 'repo7' },
    }
    const emit = vi.fn()
    const html = await renderCard(pedido, emit as unknown as SetupContext['emit'])
    expect(html).toContain('Abrir sesión en')
    expect(html).toContain('feature/x')
    expect(html).toContain('repo7')
    expect(html).toContain('/home/usuario/clon')
    expect(html).toContain('el MR !12 tiene conflictos')
    expect(html).toContain('lo escribió Colmena')
    expect(html).toMatch(/>\s*Abrir sesión\s*</)
    expect(html).toMatch(/>\s*No\s*</)
    const Host = host(pedido, emit as unknown as SetupContext['emit'], (b) => (b.onAbrir as () => void)())
    await renderToString(createSSRApp({ render: () => h(Host, { pedido }) }))
    expect(emit).toHaveBeenCalledWith('abrir', pedido.id)
  })
})

describe('PedidoPestanaCard: pedido en el repo de Colmena', () => {
  const FRANJA = 'Esto es el repo de Colmena: la sesión nueva va a poder cambiar Colmena.'
  const pestana: PedidoPestana = { ...base, carpeta: '/home/usuario/colmena', colmena: true }
  const copia: PedidoPestana = {
    ...base, carpeta: '/home/usuario/colmena', mensaje: 'hacé x', accion: 'tarea', colmena: true,
    tarea: { base: 'defecto', rama: 'tarea/x' },
  }

  it('pestaña: franja roja y botón Abrir igual', async () => {
    const html = await renderCard(pestana)
    expect(html).toContain(FRANJA)
    expect(html).toMatch(/class="[^"]*\bcolmena-aviso\b/)
    expect(html).toMatch(/>\s*Abrir igual\s*</)
    expect(html).toMatch(/class="(?=[^"]*\bprimary\b)(?=[^"]*\bpeligro\b)[^"]*"/)
  })

  it('tarjeta con pestañas: también Abrir igual', async () => {
    const html = await renderCard({
      ...pestana, tarjeta: 'T', pestanas: [{ nombre: 'A', tipo: 'terminal', carpeta: '/home/usuario/colmena' }],
    })
    expect(html).toContain(FRANJA)
    expect(html).toMatch(/>\s*Abrir igual\s*</)
  })

  it('con una sola pestaña habla en singular', async () => {
    const una = await renderCard({ ...pestana, pestanas: [{ nombre: 'A', tipo: 'terminal', carpeta: '/home/usuario/x' }] })
    expect(una).toContain('pide 1 pestaña<')
    expect(una).toContain('1 pestaña en la tarjeta de origen')
    expect(una).not.toContain('1 pestañas')
    const dos = await renderCard({ ...pestana, tarjeta: 'T', pestanas: [{ nombre: 'A', tipo: 'terminal', carpeta: '/x' }, { nombre: 'B', tipo: 'terminal', carpeta: '/x' }] })
    expect(dos).toContain('con 2 pestañas')
  })

  it('el nombre de la pestaña tiene prioridad sobre la carpeta, que se recorta', async () => {
    const { default: src } = await import('./PedidoPestanaCard.vue?raw')
    expect(src).toMatch(/\.tabs li \{[^}]*grid-template-columns: auto minmax\(0, max-content\) minmax\(0, 1fr\)/)
  })

  it('tarea sin ticket: botón Crear igual', async () => {
    const html = await renderCard(copia)
    expect(html).toContain(FRANJA)
    expect(html).toMatch(/>\s*Crear igual\s*</)
  })

  it('sin la marca no muestra la franja', async () => {
    const html = await renderCard(base)
    expect(html).not.toContain(FRANJA)
    expect(html).not.toContain('Abrir igual')
  })

  it('al aprobar manda confirmo_colmena', async () => {
    const emit = vi.fn()
    const Host = host(pestana, emit as unknown as SetupContext['emit'], (b) => (b.onAbrir as () => void)())
    await renderToString(createSSRApp({ render: () => h(Host, { pedido: pestana }) }))
    expect(emit).toHaveBeenCalledWith('abrir', pestana.id, { confirmo_colmena: true })
  })

  it('sin la marca, aprobar no manda la confirmación', async () => {
    const emit = vi.fn()
    const Host = host(base, emit as unknown as SetupContext['emit'], (b) => (b.onAbrir as () => void)())
    await renderToString(createSSRApp({ render: () => h(Host, { pedido: base }) }))
    expect(emit).toHaveBeenCalledWith('abrir', base.id)
  })
})
