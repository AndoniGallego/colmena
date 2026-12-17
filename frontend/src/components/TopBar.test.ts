import { createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'

vi.stubGlobal('window', {
  matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  innerWidth: 1200,
  addEventListener() {},
  removeEventListener() {},
})

vi.mock('../motion', () => ({
  gsap: {
    from() {},
    fromTo() {},
    utils: { selector: () => () => [] },
  },
  isSoft: () => true,
  ring: () => {},
  useGsap: () => ({ run: (fn: () => void) => fn() }),
}))

vi.mock('../lib/viewport', () => ({ desktop: ref(true) }))

vi.mock('../state/app', () => ({
  boardState: ref({
    connection: 'live',
    board: null,
  }),
  jumpTo: vi.fn(),
  revokeAllSessions: vi.fn(async () => true),
}))

vi.mock('../state/session', () => ({ openSessionChat: vi.fn() }))

vi.mock('../state/biblioteca', () => ({ lib: { newCount: 0 }, libVisible: ref(false) }))
const demoVisible = vi.hoisted(() => ({ v: null as null | { value: boolean } }))
vi.mock('../piezas', async () => {
  const { ref: r } = await import('vue')
  const visible = r(false)
  demoVisible.v = visible
  return { piezas: () => [{ id: 'demo', seccion: { titulo: 'Demo', icono: 'clock', vista: {}, visible } }] }
})
vi.mock('../state/mrs', () => ({ mrs: { habilitado: false }, mrsVisible: ref(false), pendientesMrs: ref(false) }))
vi.mock('../state/limpieza', () => ({ abrirLimpieza: vi.fn() }))
vi.mock('../lib/theme', () => ({ theme: ref('light'), setTheme: vi.fn() }))
vi.mock('../state/ajustes', () => ({ openAjustes: vi.fn() }))
vi.mock('../state/entornos', () => ({ openEntornos: vi.fn() }))
const navPc = vi.hoisted(() => ({ disponible: false, menuAbierto: false }))
vi.mock('./useTopBarMenu', async (original) => {
  const m = await original<typeof import('./useTopBarMenu')>()
  return {
    ...m,
    useTopBarMenu: (...a: Parameters<typeof m.useTopBarMenu>) => {
      const r = m.useTopBarMenu(...a)
      if (navPc.menuAbierto) r.menuOpen.value = true
      return r
    },
  }
})
vi.mock('../lib/navegadorPcPuente', () => ({
  navegadorPcDisponible: () => navPc.disponible,
  abrirNavegadorPc: vi.fn(),
}))
vi.mock('../state/buscador', () => ({ abrirPaleta: vi.fn(), ATAJO: '⌘K' }))
vi.mock('../lib/time', () => ({
  useNow: () => ref(Date.now()),
  clock: (t: number) => String(t),
}))

vi.mock('./BrandLockup.vue', () => ({ default: { template: '<div />' } }))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))
vi.mock('./NavMark.vue', () => ({ default: { template: '<span />' } }))
vi.mock('./AvisosBell.vue', () => ({ default: { template: '<div class="bell" />' } }))
vi.mock('./RollingNumber.vue', () => ({ default: { template: '<span>0</span>' } }))

const { default: TopBar } = await import('./TopBar.vue')
const { boardState } = await import('../state/app')

async function renderBar(props: { compact?: boolean }) {
  const ctx: { teleports?: Record<string, string> } = {}
  await renderToString(createSSRApp({ render: () => h(TopBar, props) }), ctx)
  const body = ctx.teleports?.body ?? ''
  const main = await renderToString(createSSRApp({ render: () => h(TopBar, props) }))
  return main + body
}

describe('TopBar', () => {
  it('en escritorio todo va al menú de puntos, también Ajustes y el tema', async () => {
    const html = await renderBar({ compact: false })
    expect(html).toContain('aria-label="Más opciones"')
    for (const n of ['Ajustes', 'Tema oscuro', 'Tema claro', 'Entornos', 'Kit', 'Obreras de fondo', 'Limpiar sesiones', 'Salir de Colmena']) {
      expect(html, n).not.toContain(`aria-label="${n}"`)
    }
    expect(html).toMatch(/class="conn"[^>]*aria-description="Conexión en vivo con la notebook"/)
  })

  it('en celu (compact) mantiene el menú de puntos', async () => {
    const html = await renderBar({ compact: true })
    expect(html).toContain('aria-label="Más opciones"')
    expect(html).not.toContain('aria-label="Limpiar sesiones"')
  })

  it('las secciones de piezas van entre MRs y Biblioteca, y apagan el Tablero', async () => {
    const html = await renderBar({ compact: false })
    const titulos = [...html.matchAll(/class="sec[^"]*"[^>]*title="([^"]+)"|title="([^"]+)"[^>]*class="sec/g)].map((m) => m[1] ?? m[2])
    expect(titulos.indexOf('Demo')).toBe(titulos.indexOf('Biblioteca') - 1)
    expect(html).toMatch(/title="Tablero"[^>]*aria-current="page"|aria-current="page"[^>]*title="Tablero"/)
    demoVisible.v!.value = true
    const conPieza = await renderBar({ compact: false })
    expect(conPieza).not.toMatch(/title="Tablero"[^>]*aria-current="page"/)
    expect(conPieza).toMatch(/title="Demo"[^>]*aria-current="page"/)
    demoVisible.v!.value = false
  })

  it('los chips de conteo pasan a 999+ desde 1000', async () => {
    const agentes = Array.from({ length: 1200 }, (_, i) => ({ pane_id: `p${i}`, kind: 'claude', status: 'idle', asks_user: true, unread: false }))
    boardState.value = { connection: 'live', board: { workspaces: [{ id: 'w', tabs: [{ id: 't', agents: agentes }] }] } } as never
    const html = await renderBar({ compact: false })
    boardState.value = { connection: 'live', board: null } as never
    expect(html).toContain('>999+<')
    expect(html).toContain('aria-label="1200 te preguntan: ir a la primera"')
    expect(html).toContain('title="1200 te preguntan: ir a la primera"')
  })
  it('el ítem Navegador solo aparece en la app de la PC', async () => {
    navPc.menuAbierto = true
    navPc.disponible = false
    expect(await renderBar({ compact: false })).not.toContain('El Navegador de Colmena en la PC')
    navPc.disponible = true
    expect(await renderBar({ compact: false })).toContain('El Navegador de Colmena en la PC')
    navPc.disponible = false
    navPc.menuAbierto = false
  })
})
