// @vitest-environment jsdom
import { createApp, h, nextTick, reactive, type App } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = await vi.hoisted(async () => {
  const { ref } = await import('vue')
  return {
    soft: ref(false),
    actualizar: vi.fn(),
    soltar: vi.fn(),
    registrar: vi.fn(),
    fijarQuieto: vi.fn(),
  }
})

vi.mock('../motion', () => ({ soft: m.soft, isSoft: () => m.soft.value }))
vi.mock('../lib/anillosBucle', () => ({
  registrarAnillo: (...a: unknown[]) => {
    m.registrar(...a)
    return { actualizar: m.actualizar, soltar: m.soltar }
  },
  fijarQuieto: m.fijarQuieto,
}))

let app: App | null = null

async function montar(props: Record<string, unknown>) {
  const { default: AvatarAnillo } = await import('./AvatarAnillo.vue')
  const p = reactive({ id: 'terminal_1', estado: 'nada', urgente: false, size: 16, ...props })
  const el = document.body.appendChild(document.createElement('div'))
  app = createApp({ render: () => h(AvatarAnillo, p as never) })
  app.mount(el)
  await nextTick()
  return { el, p, canvas: el.querySelector('canvas')! }
}

describe('AvatarAnillo', () => {
  beforeEach(() => {
    m.soft.value = false
    for (const f of [m.actualizar, m.soltar, m.registrar, m.fijarQuieto]) f.mockClear()
  })
  afterEach(() => {
    app?.unmount()
    app = null
    document.body.innerHTML = ''
  })

  it('registra su lienzo en el bucle compartido con su pane, estado y tamaño', async () => {
    const { canvas } = await montar({ id: 'terminal_7', estado: 'trabajando', size: 20 })
    const caja = canvas.parentElement!
    expect(caja.getAttribute('aria-hidden')).toBe('true')
    expect(caja.classList.contains('avatar-anillo')).toBe(true)
    expect(caja.style.width).toBe('20px')
    expect(m.registrar).toHaveBeenCalledWith(canvas, { id: 'terminal_7', estado: 'trabajando', urgente: false, px: 20 })
  })

  it('avisa los cambios de estado y urgencia', async () => {
    const { p } = await montar({})
    p.estado = 'tetoca'
    p.urgente = true
    await nextTick()
    expect(m.actualizar).toHaveBeenLastCalledWith('tetoca', true)
  })

  it('otro pane: se suelta y se registra de nuevo (otra firma)', async () => {
    const { p } = await montar({})
    p.id = 'terminal_9'
    await nextTick()
    expect(m.soltar).toHaveBeenCalledTimes(1)
    expect(m.registrar).toHaveBeenLastCalledWith(expect.any(HTMLCanvasElement), expect.objectContaining({ id: 'terminal_9' }))
  })

  it('soft lo deja quieto', async () => {
    await montar({})
    expect(m.fijarQuieto).toHaveBeenLastCalledWith(false)
    m.soft.value = true
    await nextTick()
    expect(m.fijarQuieto).toHaveBeenLastCalledWith(true)
  })

  it('al desmontar se suelta', async () => {
    await montar({})
    app!.unmount()
    app = null
    expect(m.soltar).toHaveBeenCalledTimes(1)
  })
})
