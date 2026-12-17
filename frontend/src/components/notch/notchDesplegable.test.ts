// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const m = vi.hoisted(() => {
  const estado = { soft: false }
  window.matchMedia = ((q: string) => ({
    matches: false,
    media: q,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  })) as unknown as typeof window.matchMedia
  return estado
})

vi.mock('../../motion', async (orig) => ({
  ...(await orig<typeof import('../../motion')>()),
  isSoft: () => m.soft,
}))

import { gsap } from '../../motion'
import { salirTarjeta } from '../../lib/notchMovimientoPanel'
import { bloquesHermanos } from './NotchTarjeta.vue'
import { entrarJuntas, usarFilasAnimadas } from './notchDesplegable'

const getClientRectsOriginal = Element.prototype.getClientRects

/** Lleva todo lo que GSAP tiene en curso a su final, sin esperar. */
function terminarTodo() {
  gsap.exportRoot().progress(1)
}

function lista(n: number) {
  const cuerpo = document.createElement('div')
  cuerpo.className = 'cuerpo'
  const filas = Array.from({ length: n }, (_, i) => {
    const f = document.createElement('div')
    f.setAttribute('data-bloque', '')
    f.dataset.sid = `f${i}`
    cuerpo.append(f)
    return f
  })
  document.body.append(cuerpo)
  return filas
}

beforeEach(() => {
  // jsdom no hace layout: todo se ve, como con el panel abierto.
  Element.prototype.getClientRects = () => [{}] as unknown as DOMRectList
})

afterEach(() => {
  Element.prototype.getClientRects = getClientRectsOriginal
  gsap.globalTimeline.clear()
  document.body.innerHTML = ''
})

describe.each([false, true])('lote que entra junto (isSoft = %s)', (soft) => {
  beforeEach(() => {
    m.soft = soft
  })

  it('una fila que sale a mitad del lote no deja a las que entran semitransparentes', async () => {
    const [a, b, c] = lista(3)
    const { entrar, salir } = usarFilasAnimadas(() => [a, b, c])
    entrar(b, () => {})
    entrar(c, () => {})
    await Promise.resolve()
    gsap.globalTimeline.time(gsap.globalTimeline.time() + 0.05)
    salir(a, () => {})
    terminarTodo()
    expect([b.style.opacity, c.style.opacity]).toEqual(['', ''])
  })

  it('una tarjeta que sale (hermanas de bloquesHermanos) a mitad del lote no lo corta', () => {
    const [a, b, c] = lista(3)
    entrarJuntas([b, c], soft)
    gsap.globalTimeline.time(gsap.globalTimeline.time() + 0.05)
    void salirTarjeta(a, bloquesHermanos(a), soft)
    terminarTodo()
    expect([b.style.opacity, c.style.opacity]).toEqual(['', ''])
  })
})
