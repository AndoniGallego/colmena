import { computed, createSSRApp, h, ref } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { describe, expect, it, vi } from 'vitest'
import type { AvisoNotch } from '../../lib/notchAvisos'
import { BRILLO_AVISO_KIND } from '../../lib/notchAvisos'

vi.hoisted(() => {
  vi.stubGlobal('window', {
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    addEventListener() {},
    removeEventListener() {},
    screen: { availWidth: 800, availHeight: 600 },
  })
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    disconnect() {}
  })
})

const modo = ref<'cerrado' | 'panel' | 'aviso' | 'reunion'>('aviso')
const avisoActual = ref<AvisoNotch | null>({
  id: 1,
  kind: 'done',
  titulo: 'Colmena terminó',
  cuerpo: 'Listo',
  session_id: 's1',
})
const auth = ref<'checking' | 'login' | 'ready' | 'forbidden' | 'offline'>('ready')

vi.mock('../../motion', async () => {
  const { ref: r } = await import('vue')
  return {
    gsap: {
      set() {},
      to() {},
      fromTo() {},
      from() {},
      killTweensOf() {},
      timeline: () => ({ to() { return this }, fromTo() { return this }, kill() {} }),
      delayedCall() {},
      utils: { random: () => 1 },
    },
    isSoft: () => true,
    soft: r(true),
    brandHop: r(0),
    useGsap: () => ({ run: (fn: () => void) => fn() }),
  }
})

vi.mock('../BrandMark.vue', () => ({
  default: { name: 'BrandMark', props: ['size', 'live', 'loader', 'intro'], template: '<span class="brand-mark-stub" />' },
}))

vi.mock('./NotchAviso.vue', () => ({
  default: { name: 'NotchAviso', props: ['aviso', 'sesion', 'now'], template: '<div class="aviso-stub" />' },
}))

vi.mock('./NotchBarra.vue', () => ({ default: { name: 'NotchBarra', template: '<div />' } }))
vi.mock('../../state/notchBarra', async () => {
  const { ref: r } = await import('vue')
  return { textoBarra: r(''), enfocarBarra: r(0) }
})
vi.mock('./NotchPanel.vue', () => ({
  default: { name: 'NotchPanel', props: ['sesiones', 'now'], template: '<div class="panel-stub" />' },
}))

vi.mock('./NotchReunion.vue', () => ({
  default: { name: 'NotchReunion', template: '<div class="reunion-stub" />' },
}))

vi.mock('./NotchLogin.vue', () => ({
  default: { name: 'NotchLogin', template: '<div class="login-stub" />' },
}))

vi.mock('../../state/app', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../state/app')>()
  return { ...actual, auth }
})

vi.mock('../../state/notch', () => ({
  iniciarContadorBandeja: () => () => {},
  modo,
  enVivo: ref(false),
  sesiones: computed(() => []),
  alternarPanel: vi.fn(),
  cerrarPanel: vi.fn(),
  abrirSesion: vi.fn(),
  abrirColmena: vi.fn(),
  abrirReunion: vi.fn(),
  cerrarReunion: vi.fn(),
  setPuente: vi.fn(),
}))

vi.mock('../../state/notchAvisos', () => ({
  avisoActual,
  cerrarAviso: vi.fn(),
  iniciarAvisosNotch: vi.fn(),
}))
vi.mock('../../state/toastAvisos', () => ({ iniciarToastAvisos: vi.fn() }))

vi.mock('../../state/notchResumen', () => ({
  resumenVisible: ref({ teToca: 0, trabajando: 0, termino: 0 }),
  iniciarResumenVisible: vi.fn(),
}))

vi.mock('../../lib/notchPuente', () => ({
  avisarIdioma: () => {},
  crearPuente: () => ({
    enPrograma: false,
    tamano() {},
    forma() {},
    arrastrar() {},
    abrirColmena() {},
    aviso() {},
  }),
}))

const detenerRegistro = vi.fn()
const iniciarRegistroNotch = vi.fn(() => detenerRegistro)
vi.mock('../../lib/registroPuente', () => ({ iniciarRegistroNotch, crearReporteConexion: () => () => undefined }))

const hooks = vi.hoisted(() => ({ montados: [] as Array<() => void>, desmontados: [] as Array<() => void> }))
vi.mock('vue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue')>()
  return {
    ...actual,
    onMounted: (fn: () => void) => { hooks.montados.push(fn); return actual.onMounted(fn) },
    onBeforeUnmount: (fn: () => void) => { hooks.desmontados.push(fn); return actual.onBeforeUnmount(fn) },
  }
})

describe('NotchApp registro', () => {
  it('al montar arranca el registro y al desmontar lo detiene', async () => {
    auth.value = 'ready'
    avisoActual.value = null
    modo.value = 'cerrado'
    vi.stubGlobal('document', { documentElement: { classList: { add() {}, remove() {} } } })
    const { default: NotchApp } = await import('./NotchApp.vue')
    await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    for (const fn of hooks.montados) {
      try { fn() } catch { /* el resto del montaje necesita un DOM real; acá solo importa el registro */ }
    }
    expect(iniciarRegistroNotch).toHaveBeenCalled()
    for (const fn of hooks.desmontados) {
      try { fn() } catch { /* idem */ }
    }
    expect(detenerRegistro).toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})

describe('NotchApp brillo en pastilla', () => {
  it('con aviso done la pastilla tiene brillo; sin aviso no', async () => {
    modo.value = 'aviso'
    avisoActual.value = {
      id: 1,
      kind: 'done',
      titulo: 'Colmena terminó',
      cuerpo: 'Listo',
      session_id: 's1',
    }
    auth.value = 'ready'

    const { default: NotchApp } = await import('./NotchApp.vue')
    const htmlConAviso = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(htmlConAviso).toContain('pill-brillo')
    expect(htmlConAviso).toContain(BRILLO_AVISO_KIND.done)

    avisoActual.value = null
    modo.value = 'panel'
    const htmlSinAviso = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(htmlSinAviso).not.toContain('pill-brillo')
  })
})

describe('NotchApp cara', () => {
  it("con auth 'ready' la cara es el enjambre, no el panal ni la abeja vieja", async () => {
    auth.value = 'ready'
    avisoActual.value = null
    modo.value = 'cerrado'
    const { default: NotchApp } = await import('./NotchApp.vue')
    const html = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(html).toContain('class="notch-enjambre"')
    expect(html).not.toContain('notch-abeja')
  })

  // Mientras carga, la cara es el logo (el panal) en su versión cargador.
  it("con auth 'checking' la cara es el logo cargando", async () => {
    auth.value = 'checking'
    avisoActual.value = null
    modo.value = 'cerrado'
    const { default: NotchApp } = await import('./NotchApp.vue')
    const html = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(html).toContain('brand-mark-stub')
  })
})

describe('NotchApp reunión', () => {
  it("con modo = 'reunion' monta el panel de la reunión", async () => {
    auth.value = 'ready'
    avisoActual.value = null
    modo.value = 'reunion'
    const { default: NotchApp } = await import('./NotchApp.vue')
    const html = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(html).toContain('reunion-stub')
    expect(html).not.toContain('panel-stub')
  })

  it("con la reunión escuchando la cara muestra el punto aunque el notch esté cerrado", async () => {
    auth.value = 'ready'
    avisoActual.value = null
    modo.value = 'cerrado'
    const { reunion } = await import('../../state/reunion')
    const { default: NotchApp } = await import('./NotchApp.vue')
    const sin = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(sin).not.toContain('class="escucha loop"')
    reunion.value = { ...reunion.value, reunion: 'r1', estado: 'escuchando' }
    const con = await renderToString(createSSRApp({ render: () => h(NotchApp) }))
    expect(con).toContain('class="escucha loop"')
    expect(con).toContain('Escuchando una reunión')
  })
})

// Decisión de Ando (T13): una sola fila arriba. En modo panel, los íconos (Abrir Colmena) van en la fila de la cara
// de la pastilla y el "Buen día" reemplaza ahí al resumen; en los otros modos la fila no cambia.
describe('NotchApp una sola fila arriba', () => {
  const fila = (html: string) => html.slice(html.indexOf('class="cara"'), html.indexOf('class="cuerpo"'))

  it('en modo panel, Abrir Colmena está en la fila de la cara; cerrado o con aviso, no', async () => {
    auth.value = 'ready'
    avisoActual.value = null
    const { default: NotchApp } = await import('./NotchApp.vue')
    modo.value = 'panel'
    const enPanel = fila(await renderToString(createSSRApp({ render: () => h(NotchApp) })))
    expect(enPanel).toContain('data-abrir-colmena')
    expect(enPanel).toContain('aria-label=')
    modo.value = 'cerrado'
    expect(fila(await renderToString(createSSRApp({ render: () => h(NotchApp) })))).not.toContain('data-abrir-colmena')
  })

  it('con el Buen día y el panel abierto, la cara dice "Buen día"', async () => {
    auth.value = 'ready'
    avisoActual.value = null
    modo.value = 'panel'
    const { buenDia } = await import('../../state/notchEstado')
    buenDia.value = true
    try {
      const { default: NotchApp } = await import('./NotchApp.vue')
      expect(fila(await renderToString(createSSRApp({ render: () => h(NotchApp) })))).toMatch(/Buen día|Good morning/)
    } finally {
      buenDia.value = false
    }
  })
})
