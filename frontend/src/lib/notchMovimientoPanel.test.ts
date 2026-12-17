// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

type Vars = Record<string, unknown>
type Llamada = { metodo: 'to' | 'fromTo' | 'set'; targets: unknown; desde?: Vars; vars: Vars }

const m = vi.hoisted(() => {
  const llamadas: Llamada[] = []
  const orden: string[] = []
  const kills: unknown[] = []
  const grabar = (metodo: Llamada['metodo'], targets: unknown, a: Vars, b?: Vars) => {
    const l: Llamada = b ? { metodo, targets, desde: a, vars: b } : { metodo, targets, vars: a }
    llamadas.push(l)
    orden.push(metodo)
  }
  const timeline = () => {
    const tl = {
      to: (t: unknown, v: Vars) => (grabar('to', t, v), tl),
      fromTo: (t: unknown, d: Vars, v: Vars) => (grabar('fromTo', t, d, v), tl),
      set: (t: unknown, v: Vars) => (grabar('set', t, v), tl),
    }
    return tl
  }
  const gsap = {
    to: (t: unknown, v: Vars) => (grabar('to', t, v), {}),
    fromTo: (t: unknown, d: Vars, v: Vars) => (grabar('fromTo', t, d, v), {}),
    set: (t: unknown, v: Vars) => (grabar('set', t, v), {}),
    killTweensOf: (t: unknown) => {
      kills.push(t)
      orden.push('kill')
    },
    timeline,
    getProperty: (t: unknown) => (t as { _y?: number })._y ?? 0,
  }
  return { llamadas, orden, kills, gsap }
})

vi.mock('../motion', () => ({ gsap: m.gsap }))

import {
  animarFlip,
  desplazamientosFlip,
  dibujarTilde,
  DUR,
  duracionEnCurso,
  entrarTarjeta,
  fundirTexto,
  irATarjeta,
  medirTops,
  PAUSA_ENVIADO_MS,
  PAUSA_YA_CONTESTADA_MS,
  plegar,
  pulsoTarjeta,
  rodarNumero,
  salirTarjeta,
  TOAST_MS,
} from './notchMovimientoPanel'

const tweens = () => m.llamadas.filter((l) => l.metodo !== 'set')
const completar = () => {
  for (const l of [...m.llamadas]) (l.vars.onComplete as (() => void) | undefined)?.()
}

/** Tres renglones de 40 px apilados; el que tiene `position: absolute` deja de ocupar lugar. */
function renglones(n = 3, alto = 40): HTMLElement[] {
  const padre = document.createElement('div')
  const els = Array.from({ length: n }, () => document.createElement('div'))
  for (const el of els) {
    padre.appendChild(el)
    el.getBoundingClientRect = () => {
      let top = 0
      for (const otro of els) {
        if (otro === el) break
        if (otro.style.position !== 'absolute' && otro.isConnected) top += alto
      }
      return { top, bottom: top + alto, height: alto, left: 0, right: 100, width: 100, x: 0, y: top } as DOMRect
    }
  }
  document.body.appendChild(padre)
  return els
}

function todas(soft: boolean) {
  const [a, b, c] = renglones()
  const span = document.createElement('span')
  a.appendChild(span)
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path') as unknown as SVGPathElement
  animarFlip([{ el: c, dy: 40 }], soft)
  entrarTarjeta(b, [a, b, c], soft)
  void salirTarjeta(b, [a, b, c], soft)
  fundirTexto(span, () => {}, soft)
  rodarNumero(span, soft)
  plegar(a, true, soft, span)
  plegar(a, false, soft, span)
  pulsoTarjeta(a, soft)
  dibujarTilde(path, soft)
}

beforeEach(() => {
  m.llamadas.length = 0
  m.orden.length = 0
  m.kills.length = 0
  document.body.innerHTML = ''
})

describe('constantes', () => {
  it('duraciones y pausas del spec', () => {
    expect(DUR).toEqual({ entra: 0.32, sale: 0.32, texto: [0.15, 0.25], plegar: 0.24, desplegar: 0.32, menu: 0.16, toast: 0.2, tilde: 0.25, pulso: 0.6, suave: 0.15 })
    expect([PAUSA_ENVIADO_MS, PAUSA_YA_CONTESTADA_MS, TOAST_MS]).toEqual([900, 400, 2200])
  })
})

describe('desplazamientosFlip', () => {
  it('sale el segundo: el tercero sube el alto del segundo y el primero no aparece', () => {
    const [a, b, c] = renglones()
    const antes = medirTops([a, b, c])
    b.remove()
    const despues = medirTops([a, c])
    expect(desplazamientosFlip(antes, despues)).toEqual([{ el: c, dy: 40 }])
  })
  it('ignora lo que se movió medio píxel o menos', () => {
    const [a] = renglones(1)
    expect(desplazamientosFlip(new Map([[a, 10]]), new Map([[a, 10.4]]))).toEqual([])
  })
})

describe('sin salto', () => {
  it('salirTarjeta arranca lo de abajo desde donde estaba (y = dy, no 0)', () => {
    const [a, b, c] = renglones()
    void salirTarjeta(b, [a, b, c], false)
    const flip = m.llamadas.find((l) => l.metodo === 'fromTo' && l.targets === c)!
    expect(flip.desde).toEqual({ y: 40 })
    expect(flip.vars).toMatchObject({ y: 0, duration: DUR.sale, ease: 'power3.out' })
    expect(m.llamadas.some((l) => l.targets === a && l.metodo !== 'set')).toBe(false)
    const sale = m.llamadas.find((l) => l.targets === b && l.metodo === 'to')!
    expect(sale.vars).toMatchObject({ opacity: 0, scale: 0.97, duration: DUR.sale, ease: 'power2.in' })
  })
  it('entrarTarjeta: lo de abajo arranca en su lugar viejo (sube el alto de la nueva)', () => {
    const [a, b, c] = renglones()
    entrarTarjeta(b, [a, b, c], false)
    const flip = m.llamadas.find((l) => l.metodo === 'fromTo' && l.targets === c)!
    expect(flip.desde).toEqual({ y: -40 })
    expect(flip.vars).toMatchObject({ y: 0 })
    const entra = m.llamadas.find((l) => l.metodo === 'fromTo' && l.targets === b)!
    expect(entra.desde).toMatchObject({ opacity: 0, y: -8, scale: 0.98 })
    expect(entra.vars).toMatchObject({ opacity: 1, y: 0, scale: 1, ease: 'power3.out' })
  })
  it('la salida resuelve al terminar el tween de salida', async () => {
    const [a, b, c] = renglones()
    let listo = false
    const p = salirTarjeta(b, [a, b, c], false).then(() => (listo = true))
    await Promise.resolve()
    expect(listo).toBe(false)
    completar()
    await p
    expect(listo).toBe(true)
  })
  it('mientras dura, la pastilla sabe la duración y curva en curso', () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(Date.now() + 60_000)
      const [a, b, c] = renglones()
      expect(duracionEnCurso()).toBeNull()
      void salirTarjeta(b, [a, b, c], false)
      expect(duracionEnCurso()).toEqual({ duration: DUR.sale, ease: 'power3.out' })
      vi.advanceTimersByTime(400)
      expect(duracionEnCurso()).toBeNull()
    } finally {
      vi.useRealTimers()
    }
  })
})

const PERMITIDAS = new Set(['x', 'y', 'scale', 'scaleY', 'rotation', 'opacity', 'autoAlpha', 'strokeDashoffset', 'duration', 'ease', 'delay', 'overwrite', 'stagger', 'onComplete', 'onInterrupt', 'immediateRender'])

describe('solo transform y opacity', () => {
  it.each([false, true])('soft=%s: toda prop animada está en la lista blanca', (soft) => {
    todas(soft)
    expect(tweens().length).toBeGreaterThan(0)
    for (const l of tweens()) {
      for (const k of [...Object.keys(l.vars), ...Object.keys(l.desde ?? {})]) expect(PERMITIDAS, k).toContain(k)
    }
  })
  it('todo tween con overwrite auto', () => {
    todas(false)
    for (const l of tweens()) expect(l.vars.overwrite).toBe('auto')
  })
})

describe('duraciones en rango', () => {
  it('sin soft: entre 0,15 y 0,45; el pulso son dos vueltas de 0,3', () => {
    todas(false)
    for (const l of tweens()) {
      const d = l.vars.duration as number
      expect(d).toBeGreaterThanOrEqual(0.15)
      expect(d).toBeLessThanOrEqual(0.45)
    }
  })
  it('el pulso dura 0,6 en total', () => {
    const [a] = renglones(1)
    pulsoTarjeta(a, false)
    const ds = tweens().map((l) => l.vars.duration as number)
    expect(ds).toEqual([0.3, 0.3])
  })
})

describe('soft', () => {
  it('sin x, y ni scale y duraciones de 0,15 o menos', () => {
    todas(true)
    for (const l of tweens()) {
      for (const v of [l.vars, l.desde ?? {}]) {
        expect(v).not.toHaveProperty('x')
        expect(v).not.toHaveProperty('y')
        expect(v).not.toHaveProperty('scale')
        expect(v).not.toHaveProperty('scaleY')
        expect(v).not.toHaveProperty('rotation')
      }
      expect(l.vars.duration as number).toBeLessThanOrEqual(0.15)
    }
  })
  it('animarFlip no anima', () => {
    const [, , c] = renglones()
    expect(animarFlip([{ el: c, dy: 40 }], true)).toBeNull()
    expect(tweens()).toEqual([])
  })
  it('irATarjeta: scroll suave o instantáneo', () => {
    const [cuerpo, el] = renglones(2)
    const scrollTo = vi.fn()
    cuerpo.scrollTo = scrollTo as unknown as HTMLElement['scrollTo']
    irATarjeta(cuerpo, el, false)
    irATarjeta(cuerpo, el, true)
    expect(scrollTo.mock.calls.map((c) => (c[0] as ScrollToOptions).behavior)).toEqual(['smooth', 'auto'])
    expect(tweens()).toEqual([])
  })
})

describe('clics rápidos', () => {
  it('un FLIP que interrumpe otro arranca desde donde se ve', () => {
    const [, , c] = renglones()
    ;(c as unknown as { _y: number })._y = 15
    animarFlip([{ el: c, dy: 40 }], false)
    expect(tweens()[0].desde).toEqual({ y: 55 })
  })
  it('dos plegar seguidos matan lo anterior antes de crear el segundo', () => {
    const [a] = renglones(1)
    plegar(a, true, false)
    const n = m.orden.length
    plegar(a, false, false)
    const kill = m.orden.indexOf('kill', n)
    const tween = m.orden.findIndex((o, i) => i >= n && (o === 'to' || o === 'fromTo'))
    expect(kill).toBeGreaterThanOrEqual(0)
    expect(kill).toBeLessThan(tween)
    expect(m.kills.slice(-3).some((k) => k === a || (Array.isArray(k) && k.includes(a)))).toBe(true)
  })
  it('dos salirTarjeta: una sola promesa y una sola salida', () => {
    const [a, b, c] = renglones()
    const p1 = salirTarjeta(b, [a, b, c], false)
    const p2 = salirTarjeta(b, [a, b, c], false)
    expect(p2).toBe(p1)
    expect(m.llamadas.filter((l) => l.targets === b && l.metodo === 'to')).toHaveLength(1)
  })
})

describe('plegar', () => {
  it('abre desde opacidad 0 y scaleY ~.96 con origen arriba, gira la flecha 90 y cascadea los renglones', () => {
    const [a] = renglones(1)
    a.append(document.createElement('p'), document.createElement('p'))
    const flecha = document.createElement('span')
    plegar(a, true, false, flecha)
    const bloque = m.llamadas.find((l) => l.targets === a && l.metodo === 'fromTo')!
    expect(bloque.desde).toMatchObject({ opacity: 0, scaleY: 0.96 })
    expect(bloque.vars).toMatchObject({ opacity: 1, scaleY: 1, duration: DUR.desplegar, ease: 'power3.out' })
    expect(a.style.transformOrigin).toMatch(/top|0px|0%/)
    expect(m.llamadas.find((l) => l.targets === flecha && l.metodo === 'to')!.vars).toMatchObject({ rotation: 90 })
    const filas = m.llamadas.find((l) => Array.isArray(l.targets) && l.metodo === 'fromTo')!
    expect((filas.targets as HTMLElement[]).length).toBe(2)
    expect(filas.vars.stagger).toBeGreaterThan(0)
  })
  it('cierra más rápido, con power2.in, y la flecha vuelve a 0', () => {
    const [a] = renglones(1)
    const flecha = document.createElement('span')
    plegar(a, false, false, flecha)
    const bloque = m.llamadas.find((l) => l.targets === a && l.metodo === 'to')!
    expect(bloque.vars).toMatchObject({ opacity: 0, scaleY: 0.96, duration: DUR.plegar, ease: 'power2.in' })
    expect(m.llamadas.find((l) => l.targets === flecha)!.vars).toMatchObject({ rotation: 0 })
  })
})

describe('texto, número, tilde y pulso', () => {
  it('fundirTexto sale hacia arriba, cambia y entra desde abajo', () => {
    const [a] = renglones(1)
    const cambiar = vi.fn()
    fundirTexto(a, cambiar, false)
    const [sale, entra] = tweens()
    expect(sale.vars).toMatchObject({ y: -4, opacity: 0, duration: 0.15, ease: 'power2.in' })
    expect(entra.desde).toMatchObject({ y: 4, opacity: 0 })
    expect(entra.vars).toMatchObject({ y: 0, opacity: 1, duration: 0.25, ease: 'power3.out' })
    expect(cambiar).not.toHaveBeenCalled()
    ;(sale.vars.onComplete as () => void)()
    expect(cambiar).toHaveBeenCalledOnce()
  })
  it('fundirTexto con soft también cambia el texto', () => {
    const [a] = renglones(1)
    const cambiar = vi.fn()
    fundirTexto(a, cambiar, true)
    completar()
    expect(cambiar).toHaveBeenCalledOnce()
  })
  it('rodarNumero entra desde abajo', () => {
    const [a] = renglones(1)
    rodarNumero(a, false)
    const t = tweens().at(-1)!
    expect((t.desde!.y as number) > 0).toBe(true)
    expect(t.vars).toMatchObject({ y: 0, opacity: 1 })
  })
  it('dibujarTilde anima stroke-dashoffset hasta 0 en 250 ms', () => {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path') as unknown as SVGPathElement
    dibujarTilde(path, false)
    const t = tweens()[0]
    expect((t.desde!.strokeDashoffset as number) > 0).toBe(true)
    expect(t.vars).toMatchObject({ strokeDashoffset: 0, duration: DUR.tilde })
  })
  it('pulsoTarjeta anima un span.aro real, sin loop, y lo saca al terminar', () => {
    const [a] = renglones(1)
    pulsoTarjeta(a, false)
    const aro = a.querySelector('span.aro')
    expect(aro).not.toBeNull()
    expect(aro!.getAttribute('aria-hidden')).toBe('true')
    for (const l of tweens()) {
      expect(l.targets).toBe(aro)
      expect(l.vars.repeat).toBeUndefined()
    }
    completar()
    expect(a.querySelector('span.aro')).toBeNull()
  })
  it('ningún tween de ninguna función tiene repeat -1', () => {
    todas(false)
    todas(true)
    expect(m.llamadas.some((l) => l.vars.repeat === -1 || l.vars.yoyo)).toBe(false)
  })
})

describe('arreglos ronda 1 (con gsap falso)', () => {
  it('entrarTarjeta no suma dos veces el y en vuelo de lo de abajo', () => {
    const [a, b, c] = renglones()
    const rect = c.getBoundingClientRect.bind(c)
    c.getBoundingClientRect = () => ({ ...rect(), top: rect().top + 15 }) as DOMRect
    ;(c as unknown as { _y: number })._y = 15
    entrarTarjeta(b, [a, b, c], false)
    const flip = m.llamadas.find((l) => l.metodo === 'fromTo' && l.targets === c)!
    expect(flip.desde).toEqual({ y: -25 })
  })
  it('sacar del flujo respeta margin-top y queda border-box medido contra el contenedor', () => {
    const [a, b, c] = renglones()
    b.style.marginTop = '6px'
    void salirTarjeta(b, [a, b, c], false)
    expect(b.style.position).toBe('absolute')
    expect(b.style.top).toBe('34px')
    expect(b.style.boxSizing).toBe('border-box')
    expect(b.style.width).toBe('100px')
  })
  it('con el scroll al fondo, la salida de la última no salta: baja el scroll y la tarjeta queda en su lugar', () => {
    const [a, b, c] = renglones()
    const cont = c.parentElement!
    cont.style.overflowY = 'auto'
    let top = 40
    Object.defineProperty(cont, 'clientHeight', { configurable: true, get: () => 80 })
    Object.defineProperty(cont, 'scrollHeight', {
      configurable: true,
      get: () => [a, b, c].filter((e) => e.style.display !== 'none').length * 40,
    })
    Object.defineProperty(cont, 'scrollTop', { configurable: true, get: () => top, set: (v: number) => (top = v) })
    void salirTarjeta(c, [a, b, c], false)
    expect(top).toBe(0)
    expect(c.style.top).toBe('80px')
    expect(c.style.display).toBe('')
  })
  it('la tarjeta que sale queda marcada data-saliendo y se desmarca al terminar', async () => {
    const [a, b, c] = renglones()
    const p = salirTarjeta(b, [a, b, c], false)
    expect(b.dataset.saliendo).toBe('')
    completar()
    await p
    expect(b.dataset.saliendo).toBeUndefined()
    expect(salirTarjeta(b, [a, b, c], false)).not.toBe(p)
  })
})
