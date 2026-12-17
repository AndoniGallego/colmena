// @vitest-environment jsdom
import { flushPromises, mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'

vi.mock('../motion', () => ({
  gsap: { fromTo: vi.fn(), to: vi.fn(), set: vi.fn(), killTweensOf: vi.fn(), quickSetter: () => vi.fn(), getProperty: () => 0, isTweening: () => false, timeline: vi.fn() },
  isSoft: () => true,
  useGsap: () => ({ run: (fn: () => void) => fn() }),
}))
vi.mock('./Icon.vue', () => ({ default: { name: 'Icon', render: () => null } }))

window.matchMedia = ((q: string) => ({ matches: false, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })) as unknown as typeof window.matchMedia

const { lm, copias } = await import('../state/limpieza')
const { default: LimpiezaSheet } = await import('./LimpiezaSheet.vue')

function ptr(type: string, target: Element, y: number, t: number) {
  const e = new Event(type, { bubbles: true }) as Event & Record<string, unknown>
  Object.assign(e, { pointerId: 1, clientY: y, clientX: 0, pointerType: 'touch' })
  Object.defineProperty(e, 'timeStamp', { value: t })
  target.dispatchEvent(e)
}

describe('LimpiezaSheet arrastrar para cerrar', () => {
  it('arrastrar la barrita hacia abajo cierra la hoja', async () => {
    lm.open = true
    const w = mount(LimpiezaSheet, { attachTo: document.body })
    await flushPromises()
    const panel = document.body.querySelector('.sheet-panel') as HTMLElement
    Object.defineProperty(panel, 'offsetHeight', { value: 400 })
    const grip = panel.querySelector('.sheet-grip') as Element
    expect(grip).toBeTruthy()
    ptr('pointerdown', grip, 0, 0)
    ptr('pointermove', grip, 220, 300)
    ptr('pointerup', grip, 220, 600)
    expect(lm.open).toBe(false)
    w.unmount()
  })
})

describe('LimpiezaSheet copias aparte', () => {
  it('muestra Borrar solo en las borrables y el motivo en las otras', async () => {
    lm.open = true
    lm.paso = 'elegir'
    lm.loaded = true
    lm.items = []
    copias.lista = [
      { ruta: '/r-a', rama: 'copia/a-1abc', repo: '/r', origen_rama: 'feature/o', origen_nombre: 'Uno', borrable: true, motivo: '' },
      { ruta: '/r-b', rama: 'copia/b-2def', repo: '/r', origen_rama: '', origen_nombre: '', borrable: false, motivo: 'Tiene cambios sin guardar' },
    ]
    const w = mount(LimpiezaSheet, { attachTo: document.body })
    await flushPromises()
    const filas = [...document.body.querySelectorAll('.copia-fila')]
    expect(filas).toHaveLength(2)
    expect(filas[0].textContent).toContain('Nació de feature/o (Uno)')
    expect(filas[0].querySelector('button')?.textContent?.trim()).toBe('Borrar')
    expect(filas[1].querySelector('button')).toBeNull()
    expect(filas[1].textContent).toContain('Tiene cambios sin guardar')
    w.unmount()
    copias.lista = []
    lm.open = false
  })

  it('una copia que ya no está ofrece Olvidar en vez de Borrar', async () => {
    lm.open = true
    lm.paso = 'elegir'
    lm.loaded = true
    lm.items = []
    copias.lista = [
      { ruta: '/r-c', rama: 'copia/c-3aaa', repo: '/r', origen_rama: '', origen_nombre: '', borrable: false, olvidable: true, motivo: 'La copia ya no está' },
    ]
    const w = mount(LimpiezaSheet, { attachTo: document.body })
    await flushPromises()
    const b = document.body.querySelector('.copia-fila button')
    expect(b?.textContent?.trim()).toBe('Olvidar')
    expect(b?.getAttribute('aria-label')).toContain('Olvidar')
    w.unmount()
    copias.lista = []
    lm.open = false
  })

  it('si Olvidar falla, el error se ve', async () => {
    lm.open = true
    lm.paso = 'elegir'
    lm.loaded = true
    lm.items = []
    copias.lista = [
      { ruta: '/r-c', rama: 'copia/c-3aaa', repo: '/r', origen_rama: '', origen_nombre: '', borrable: false, olvidable: true, motivo: 'La copia ya no está', estado: 'error', error: 'Se cortó la conexión con el servidor' },
    ]
    const w = mount(LimpiezaSheet, { attachTo: document.body })
    await flushPromises()
    const alerta = document.body.querySelector('.copia-fila [role="alert"]')
    expect(alerta?.textContent).toContain('Se cortó la conexión con el servidor')
    w.unmount()
    copias.lista = []
    lm.open = false
  })
})
