// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

type Vars = Record<string, unknown>

const m = vi.hoisted(() => {
  const log: string[] = []
  const tos: { target: unknown; vars: Vars }[] = []
  const fromTos: { target: unknown; vars: Vars }[] = []
  const kills: unknown[] = []
  let ro: (() => void) | null = null
  const enCurso: { valor: { duration: number; ease: string } | null } = { valor: null }
  return { log, tos, fromTos, kills, enCurso, setRo: (f: () => void) => (ro = f), ro: () => ro?.() }
})

vi.mock('../../motion', () => ({
  gsap: {
    set() {},
    killTweensOf(t: unknown) {
      m.kills.push(t)
    },
    to(target: unknown, vars: Vars) {
      m.tos.push({ target, vars })
      if ((target as HTMLElement)?.classList?.contains('pill')) m.log.push('morph')
      return {}
    },
    fromTo(target: unknown, _d: Vars, vars: Vars) {
      m.fromTos.push({ target, vars })
      return {}
    },
  },
  isSoft: () => false,
}))

vi.mock('../../state/notch', () => ({
  puente: () => ({
    enPrograma: false,
    tamano: () => m.log.push('tamano'),
    forma: () => m.log.push('forma'),
    arrastrar() {},
  }),
}))

vi.mock('../../lib/notchMovimientoPanel', () => ({ duracionEnCurso: () => m.enCurso.valor, ATRIBUTO_SALIENDO: 'data-saliendo' }))

import NotchPill from './NotchPill.vue'
import { TOPE_CASCADA_S } from '../../lib/notchMovimiento'

let altoCuerpo = 100

beforeEach(() => {
  m.log.length = 0
  m.tos.length = 0
  m.fromTos.length = 0
  m.kills.length = 0
  m.enCurso.valor = null
  altoCuerpo = 100
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(cb: () => void) {
        m.setRo(cb)
      }
      observe() {}
      disconnect() {}
    },
  )
  Object.defineProperty(window, 'screen', { configurable: true, value: { availWidth: 1920, availHeight: 1080 } })
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList.contains('cuerpo') ? altoCuerpo : 0
    },
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const bloques = (n: number) => Array.from({ length: n }, (_, i) => `<div data-bloque="b${i}">x</div>`).join('')

async function montar(n = 3) {
  const w = mount(NotchPill, {
    props: { modo: 'cerrado', foco: false },
    slots: { cara: '<span>c</span>', cuerpo: `<p class="suelto">s</p>${bloques(n)}`, pie: '<div data-bloque="barra">barra</div>' },
    attachTo: document.body,
  })
  await nextTick()
  await nextTick()
  return w
}

async function completarMorphs() {
  for (const t of [...m.tos]) (t.vars.onComplete as (() => void) | undefined)?.()
  await nextTick()
  await nextTick()
}

describe('cascada por bloque', () => {
  it('usa [data-bloque] (barra incluida) y termina de arrancar antes del tope', async () => {
    const w = await montar(12)
    await w.setProps({ modo: 'panel' })
    await nextTick()
    const cascada = m.fromTos.find((f) => Array.isArray(f.target))!
    const targets = cascada.target as HTMLElement[]
    expect(targets.length).toBe(13)
    expect(targets.every((t) => t.hasAttribute('data-bloque'))).toBe(true)
    const stagger = cascada.vars.stagger as number
    const delay = cascada.vars.delay as number
    expect(delay + stagger * (targets.length - 1)).toBeLessThanOrEqual(TOPE_CASCADA_S + 1e-9)
    expect(cascada.vars.ease).toBe('power3.out')
    w.unmount()
  })
})

describe('tarjetas con salida en curso', () => {
  it('la cascada, el cierre y el fundido no tocan una tarjeta [data-saliendo]', async () => {
    const w = mount(NotchPill, {
      props: { modo: 'cerrado', foco: false },
      slots: { cara: '<span>c</span>', cuerpo: '<div data-bloque="a">a</div><div data-bloque="b" data-saliendo="">b</div>' },
      attachTo: document.body,
    })
    await nextTick()
    await w.setProps({ modo: 'panel' })
    await nextTick()
    await w.setProps({ modo: 'cerrado' })
    await nextTick()
    await w.setProps({ modo: 'panel' })
    await nextTick()
    const saliendo = document.querySelector('[data-saliendo]')!
    const toca = (t: unknown) => t === saliendo || (Array.isArray(t) && t.includes(saliendo))
    expect(m.kills.length).toBeGreaterThan(0)
    expect(m.kills.some(toca)).toBe(false)
    expect(m.fromTos.some((f) => toca(f.target))).toBe(false)
    expect(m.tos.some((f) => toca(f.target))).toBe(false)
    w.unmount()
  })
})

describe('alto del cuerpo y ventana', () => {
  it('agranda la ventana antes del morph y la achica después', async () => {
    const w = await montar()
    await w.setProps({ modo: 'panel' })
    await nextTick()
    await completarMorphs()

    m.log.length = 0
    m.tos.length = 0
    altoCuerpo = 400
    m.ro()
    await nextTick()
    await nextTick()
    expect(m.log.indexOf('tamano')).toBeGreaterThanOrEqual(0)
    expect(m.log.indexOf('tamano')).toBeLessThan(m.log.indexOf('morph'))
    await completarMorphs()

    m.log.length = 0
    m.tos.length = 0
    altoCuerpo = 100
    m.ro()
    await nextTick()
    await nextTick()
    expect(m.log).not.toContain('tamano')
    expect(m.log).toContain('morph')
    await completarMorphs()
    expect(m.log.at(-1)).toBe('tamano')
    expect(m.log.lastIndexOf('forma')).toBeLessThan(m.log.lastIndexOf('tamano'))
    w.unmount()
  })

  it('con una animación del panel en curso, la pastilla acompaña con su duración y curva', async () => {
    const w = await montar()
    await w.setProps({ modo: 'panel' })
    await nextTick()
    await completarMorphs()
    m.tos.length = 0
    m.enCurso.valor = { duration: 0.32, ease: 'power3.out' }
    altoCuerpo = 300
    m.ro()
    await nextTick()
    await nextTick()
    const morph = m.tos.find((t) => (t.target as HTMLElement).classList.contains('pill'))!
    expect(morph.vars).toMatchObject({ duration: 0.32, ease: 'power3.out' })
    w.unmount()
  })

  it('sin animación en curso conserva el morph de siempre', async () => {
    const w = await montar()
    await w.setProps({ modo: 'panel' })
    await nextTick()
    await completarMorphs()
    m.tos.length = 0
    altoCuerpo = 300
    m.ro()
    await nextTick()
    await nextTick()
    const morph = m.tos.find((t) => (t.target as HTMLElement).classList.contains('pill'))!
    expect(morph.vars).toMatchObject({ duration: 0.6, ease: 'expo.out' })
    w.unmount()
  })
})
