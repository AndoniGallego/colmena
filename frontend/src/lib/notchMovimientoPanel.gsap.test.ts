// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../motion', async () => ({ gsap: (await import('gsap')).gsap }))

import { gsap } from 'gsap'
import { entrarTarjeta, fundirTexto, plegar, rodarNumero, salirTarjeta } from './notchMovimientoPanel'

function renglones(n = 3): HTMLElement[] {
  const padre = document.createElement('div')
  const els = Array.from({ length: n }, () => document.createElement('div'))
  els.forEach((el, i) => {
    padre.appendChild(el)
    el.getBoundingClientRect = () => ({ top: i * 40, bottom: i * 40 + 40, height: 40, left: 0, right: 100, width: 100, x: 0, y: i * 40 }) as DOMRect
  })
  document.body.appendChild(padre)
  return els
}

const pendiente = async (p: Promise<void>) => {
  let listo = false
  void p.then(() => (listo = true))
  await new Promise((r) => setTimeout(r, 0))
  return !listo
}

beforeEach(() => {
  gsap.globalTimeline.clear()
  document.body.innerHTML = ''
})

describe('con GSAP real', () => {
  it('matar la salida a mitad resuelve la promesa y la siguiente no es la colgada', async () => {
    const [a, b, c] = renglones()
    const p1 = salirTarjeta(b, [a, b, c], false)
    expect(await pendiente(p1)).toBe(true)
    gsap.killTweensOf(b)
    expect(await pendiente(p1)).toBe(false)
    expect(b.dataset.saliendo).toBeUndefined()
    expect(b.style.position).toBe('')
    const p2 = salirTarjeta(b, [a, b, c], false)
    expect(p2).not.toBe(p1)
    gsap.killTweensOf(b)
    expect(await pendiente(p2)).toBe(false)
  })

  it('con soft también resuelve si la matan', async () => {
    const [a, b, c] = renglones()
    const p = salirTarjeta(b, [a, b, c], true)
    gsap.killTweensOf(b)
    expect(await pendiente(p)).toBe(false)
  })

  it('fundirTexto: a mitad de la salida la opacidad es intermedia', () => {
    const [el] = renglones(1)
    const cambiar = vi.fn()
    const tl = fundirTexto(el, cambiar, false)
    tl.pause()
    tl.seek(0.075)
    const op = parseFloat(el.style.opacity)
    expect(op).toBeGreaterThan(0.05)
    expect(op).toBeLessThan(0.95)
    expect(cambiar).not.toHaveBeenCalled()
  })

  it.each([false, true])('fundirTexto interrumpido (soft=%s) igual cambia el texto, una sola vez, y no queda invisible', (soft) => {
    const [el] = renglones(1)
    const cambiar = vi.fn()
    const tl = fundirTexto(el, cambiar, soft)
    tl.pause()
    tl.seek(0.05)
    gsap.killTweensOf(el)
    expect(cambiar).toHaveBeenCalledOnce()
    expect(el.style.opacity).toBe('')
    tl.progress(1)
    expect(cambiar).toHaveBeenCalledOnce()
  })

  it('rodarNumero con cambiar también se anima a la salida', () => {
    const [el] = renglones(1)
    const tl = rodarNumero(el, false, () => {})
    tl.pause()
    tl.seek(0.075)
    expect(parseFloat(el.style.opacity)).toBeGreaterThan(0.05)
  })

  it('entrarTarjeta y plegar limpian los estilos inline al terminar', () => {
    const [a, b, c] = renglones()
    const tl = entrarTarjeta(b, [a, b, c], false)!
    tl.progress(1)
    expect(b.style.transform).toBe('')
    expect(b.style.opacity).toBe('')
    expect(b.style.transformOrigin).toBe('')
    expect(c.style.transform).toBe('')
    b.append(document.createElement('p'))
    const tp = plegar(b, true, false)
    tp.progress(1)
    expect(b.style.transform).toBe('')
    expect(b.style.transformOrigin).toBe('')
    expect((b.firstElementChild as HTMLElement).style.transform).toBe('')
  })
})

/** Renglones de 40 px apilados; el que está fuera del flujo (absoluto) deja de ocupar lugar. */
function apilados(n: number): HTMLElement[] {
  const padre = document.createElement('div')
  const els = Array.from({ length: n }, () => document.createElement('div'))
  for (const el of els) {
    padre.appendChild(el)
    el.getBoundingClientRect = () => {
      let top = 0
      for (const otro of els) {
        if (otro === el) break
        if (otro.style.position !== 'absolute' && otro.isConnected) top += 40
      }
      return { top, bottom: top + 40, height: 40, left: 0, right: 100, width: 100, x: 0, y: top } as DOMRect
    }
  }
  document.body.appendChild(padre)
  return els
}

const vivo = (el: Element) => gsap.getTweensOf(el).some((t) => t.isActive() || t.progress() < 1)

// Capturas de T13: con el panel abierto, una sesión de Trabajando pasó a Te toca (sale una fila) y entró otra en el
// mismo tick; las filas de arriba de la que entra quedaban corridas 33 px para siempre, encimadas con las de abajo.
describe('salidas y entradas en el mismo momento', () => {
  it('una fila que entra no corta la salida de otra ni frena el FLIP de las de arriba', async () => {
    const [a, b, c, d, e] = apilados(5)
    const sale = salirTarjeta(a, [a, b, c, d, e], false)
    expect(Number(gsap.getProperty(b, 'y'))).toBe(40)
    entrarTarjeta(d, [a, b, c, d, e], false)
    expect(await pendiente(sale)).toBe(true)
    expect(a.dataset.saliendo).toBe('')
    expect(vivo(b)).toBe(true)
    expect(vivo(c)).toBe(true)
    expect(vivo(e)).toBe(true)
  })

  it('dos salidas seguidas: la segunda no corta la primera ni frena el FLIP de la que queda en el medio', async () => {
    const [a, b, c, d] = apilados(4)
    const primera = salirTarjeta(a, [a, b, c, d], false)
    void salirTarjeta(c, [a, b, c, d], false)
    expect(await pendiente(primera)).toBe(true)
    expect(a.dataset.saliendo).toBe('')
    expect(vivo(b)).toBe(true)
    expect(vivo(d)).toBe(true)
  })
})
