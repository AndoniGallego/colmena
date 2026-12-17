import { gsap } from '../motion'

/**
 * Movimiento del panel abierto del notch (spec 5.7). Solo transform y opacity: el único cambio de tamaño es la
 * pastilla, que acompaña leyendo `duracionEnCurso()`. Cada función mata los tweens previos de sus elementos antes
 * de crear los nuevos (clics rápidos) y, con `soft`, no desplaza ni escala: funde opacidad en ≤ 150 ms.
 * Llamarlas dentro de `useGsap().run` para que mueran con el componente.
 */

export const DUR = {
  entra: 0.32,
  sale: 0.32,
  texto: [0.15, 0.25] as [number, number],
  plegar: 0.24,
  desplegar: 0.32,
  menu: 0.16,
  toast: 0.2,
  tilde: 0.25,
  pulso: 0.6,
  suave: 0.15,
}
export const PAUSA_ENVIADO_MS = 900
export const PAUSA_YA_CONTESTADA_MS = 400
export const TOAST_MS = 2200

const ENTRA = 'power3.out'
const SALE = 'power2.in'
/** Desde dónde se despliega un bloque: no desde 0, para no aplastar el texto. */
const SCALE_Y_PLEGADO = 0.96
const CASCADA_RENGLONES_S = 0.03
const TOPE_CASCADA_RENGLONES_S = 0.15

type Tl = gsap.core.Timeline
export type Movido = { el: HTMLElement; dy: number }
export type MovimientoEnCurso = { duration: number; ease: string }

let enCurso: (MovimientoEnCurso & { hasta: number }) | null = null

function marcarEnCurso(duration: number, ease: string) {
  enCurso = { duration, ease, hasta: Date.now() + duration * 1000 }
}

/** Duración y curva de la animación del panel que está corriendo, para que la pastilla acompañe el alto. */
export function duracionEnCurso(): MovimientoEnCurso | null {
  if (!enCurso || Date.now() > enCurso.hasta) return null
  return { duration: enCurso.duration, ease: enCurso.ease }
}

export function medirTops(els: HTMLElement[]): Map<HTMLElement, number> {
  return new Map(els.map((el) => [el, el.getBoundingClientRect().top]))
}

export function desplazamientosFlip(antes: Map<HTMLElement, number>, despues: Map<HTMLElement, number>): Movido[] {
  const out: Movido[] = []
  for (const [el, top] of despues) {
    const previo = antes.get(el)
    if (previo === undefined) continue
    const dy = previo - top
    if (Math.abs(dy) > 0.5) out.push({ el, dy })
  }
  return out
}

const yActual = (el: Element) => Number(gsap.getProperty(el, 'y')) || 0

/**
 * Si un FLIP anterior quedó a mitad (clics rápidos), se arranca desde donde se ve, no desde su lugar de layout.
 * Al terminar se limpia el transform inline; si otro FLIP lo interrumpe, manda el nuevo.
 */
function flip(tl: Tl, movidos: Movido[], duration: number) {
  for (const { el, dy } of movidos) {
    tl.fromTo(
      el,
      { y: dy + yActual(el) },
      { y: 0, duration, ease: ENTRA, overwrite: 'auto', onComplete: () => void gsap.set(el, { clearProps: 'transform' }) },
      0,
    )
  }
}

export function animarFlip(movidos: Movido[], soft: boolean): Tl | null {
  if (soft || !movidos.length) return null
  gsap.killTweensOf(movidos.map((m) => m.el))
  const tl = gsap.timeline()
  flip(tl, movidos, DUR.sale)
  marcarEnCurso(DUR.sale, ENTRA)
  return tl
}

/** Los hermanos que siguen en el flujo: sin `el` ni las que ya están saliendo (absolutas, no se corren con el resto). */
function deAbajo(el: HTMLElement, hermanos: HTMLElement[]): HTMLElement[] {
  return hermanos.filter((h) => h !== el && h.isConnected && !h.hasAttribute(ATRIBUTO_SALIENDO))
}

/** Llama a `fn` una sola vez, termine el tween o lo interrumpan. */
function unaVez(fn: () => void): () => void {
  let hecho = false
  return () => {
    if (hecho) return
    hecho = true
    fn()
  }
}

/** 5.7.2: la tarjeta ya está en el DOM; lo de abajo arranca donde estaba (arriba, en su lugar) y baja. */
export function entrarTarjeta(el: HTMLElement, hermanos: HTMLElement[], soft: boolean): Tl | null {
  const otros = deAbajo(el, hermanos)
  const tl = gsap.timeline()
  if (soft) {
    gsap.killTweensOf(el)
    const limpiar = () => void gsap.set(el, { clearProps: 'opacity' })
    tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: DUR.suave, ease: 'none', overwrite: 'auto', onComplete: limpiar })
    return tl
  }
  // Tops de layout: sin el y que quedó en vuelo, que `flip` vuelve a sumar.
  const top = el.getBoundingClientRect().top - yActual(el)
  const debajo = otros
    .map((h) => ({ h, top: h.getBoundingClientRect().top - yActual(h) }))
    .filter((x) => x.top > top + 0.5)
  // Solo se mata lo que se vuelve a animar: el FLIP en vuelo de las de arriba (o la salida de otra) sigue hasta el final.
  gsap.killTweensOf([el, ...debajo.map((x) => x.h)])
  if (debajo.length) {
    const corrimiento = Math.min(...debajo.map((x) => x.top)) - top
    flip(
      tl,
      debajo.map((x) => ({ el: x.h, dy: -corrimiento })),
      DUR.entra,
    )
  }
  el.style.transformOrigin = '50% 0'
  const limpiar = () => void gsap.set(el, { clearProps: 'transform,opacity,transformOrigin' })
  tl.fromTo(
    el,
    { opacity: 0, y: -8, scale: 0.98 },
    { opacity: 1, y: 0, scale: 1, duration: DUR.entra, ease: ENTRA, overwrite: 'auto', onComplete: limpiar },
    0,
  )
  marcarEnCurso(DUR.entra, ENTRA)
  return tl
}

const salidas = new WeakMap<HTMLElement, Promise<void>>()

/** Las tarjetas con salida en curso: NotchPill no las toca en su cascada ni en su fundido. */
export const ATRIBUTO_SALIENDO = 'data-saliendo'

/**
 * 5.7.3: la tarjeta se funde y achica mientras lo de abajo sube con FLIP, sin un cuadro de salto: se la saca del
 * flujo (absoluta, en su lugar) y lo de abajo arranca compensado en el mismo cuadro. Resuelve al terminar o si la
 * interrumpen (en ese caso vuelve al flujo); quien llama la saca de la lista. Mientras dura, una segunda salida de
 * la misma tarjeta devuelve la misma promesa.
 */
export function salirTarjeta(el: HTMLElement, hermanos: HTMLElement[], soft: boolean): Promise<void> {
  const previa = salidas.get(el)
  if (previa) return previa
  const otros = deAbajo(el, hermanos)
  gsap.killTweensOf(el)
  let resolver!: () => void
  const promesa = new Promise<void>((r) => (resolver = r))
  salidas.set(el, promesa)
  el.setAttribute(ATRIBUTO_SALIENDO, '')
  let restaurar: (() => void) | null = null
  const terminar = (interrumpida: boolean) => {
    salidas.delete(el)
    el.removeAttribute(ATRIBUTO_SALIENDO)
    if (interrumpida) {
      restaurar?.()
      gsap.set(el, { clearProps: 'transform,opacity' })
    }
    resolver()
  }
  const fin = unaVez(() => terminar(false))
  const corte = unaVez(() => terminar(true))
  const cierre = { onComplete: () => fin(), onInterrupt: () => corte() }
  const tl = gsap.timeline()
  if (soft) {
    tl.to(el, { opacity: 0, duration: DUR.suave, ease: 'none', overwrite: 'auto', ...cierre })
    return promesa
  }
  const antes = medirTops(otros)
  restaurar = sacarDelFlujo(el)
  acomodarScroll(el)
  const movidos = desplazamientosFlip(antes, medirTops(otros))
  // Solo lo que se corre: matar el FLIP en vuelo de una fila que no se mueve la dejaría trabada a mitad de camino.
  gsap.killTweensOf(movidos.map((x) => x.el))
  tl.to(el, { opacity: 0, scale: 0.97, duration: DUR.sale, ease: SALE, overwrite: 'auto', ...cierre }, 0)
  flip(tl, movidos, DUR.sale)
  marcarEnCurso(DUR.sale, ENTRA)
  return promesa
}

const PROPS_FLUJO = ['position', 'top', 'left', 'width', 'boxSizing', 'pointerEvents', 'transformOrigin'] as const

/** Absoluta en el mismo lugar que ocupaba (medido contra su contenedor, sin margen ni y en vuelo). Devuelve cómo deshacerlo. */
function sacarDelFlujo(el: HTMLElement): () => void {
  const previo = PROPS_FLUJO.map((k) => [k, el.style[k]] as const)
  const cont = (el.offsetParent as HTMLElement | null) ?? el.parentElement
  const r = el.getBoundingClientRect()
  const c = cont?.getBoundingClientRect() ?? { top: 0, left: 0 }
  const estilo = getComputedStyle(el)
  const top = r.top - c.top - (cont?.clientTop ?? 0) + (cont?.scrollTop ?? 0) - (parseFloat(estilo.marginTop) || 0) - yActual(el)
  const left = r.left - c.left - (cont?.clientLeft ?? 0) + (cont?.scrollLeft ?? 0) - (parseFloat(estilo.marginLeft) || 0)
  const ancho = el.offsetWidth || r.width
  el.style.position = 'absolute'
  el.style.top = `${top}px`
  el.style.left = `${left}px`
  el.style.boxSizing = 'border-box'
  el.style.width = `${ancho}px`
  el.style.pointerEvents = 'none'
  el.style.transformOrigin = '50% 50%'
  return () => {
    for (const [k, v] of previo) el.style[k] = v
  }
}

function contenedorScroll(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p
  }
  return null
}

/**
 * Si el cuerpo estaba scrolleado al fondo, sacar la tarjeta lo dejaría pasado del final y el navegador lo
 * recortaría al quitarla (salto). Se baja el scroll ahora y la tarjeta se corre para quedar donde se ve; lo de
 * arriba entra en el FLIP porque se mide después.
 */
function acomodarScroll(el: HTMLElement) {
  const cont = contenedorScroll(el)
  if (!cont) return
  const display = el.style.display
  el.style.display = 'none'
  const sinTarjeta = cont.scrollHeight
  el.style.display = display
  const max = Math.max(0, sinTarjeta - cont.clientHeight)
  const exceso = cont.scrollTop - max
  if (exceso <= 0.5) return
  cont.scrollTop = max
  el.style.top = `${(parseFloat(el.style.top) || 0) - exceso}px`
}

/** 5.7.5 / 5.7.7: el texto viejo sale hacia arriba, `cambiar` pone el nuevo y entra desde abajo. */
export function fundirTexto(el: HTMLElement, cambiar: () => void, soft: boolean): Tl {
  return cruzar(el, cambiar, soft, 4)
}

/** 5.7.9: el número rueda (sale hacia arriba, entra desde abajo). Sin `cambiar`, solo la entrada del nuevo. */
export function rodarNumero(el: HTMLElement, soft: boolean, cambiar?: () => void): Tl {
  if (cambiar) return cruzar(el, cambiar, soft, 8)
  gsap.killTweensOf(el)
  const tl = gsap.timeline()
  if (soft) tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: DUR.suave, ease: 'none', overwrite: 'auto' })
  else tl.fromTo(el, { y: 8, opacity: 0 }, { y: 0, opacity: 1, duration: DUR.texto[1], ease: ENTRA, overwrite: 'auto' })
  return tl
}

/**
 * Sale, cambia y entra. La entrada no se pinta de entrada (`immediateRender: false`), si no la salida arrancaría
 * desde opacidad 0. Si se interrumpe antes de cambiar, cambia igual (una vez) y vuelve a verse.
 */
function cruzar(el: HTMLElement, cambiar: () => void, soft: boolean, recorrido: number): Tl {
  gsap.killTweensOf(el)
  const tl = gsap.timeline()
  const cambio = unaVez(cambiar)
  const corte = () => {
    cambio()
    gsap.set(el, { clearProps: 'opacity,transform' })
  }
  if (soft) {
    const medio = DUR.suave / 2
    tl.to(el, { opacity: 0, duration: medio, ease: 'none', overwrite: 'auto', onComplete: cambio, onInterrupt: corte })
    tl.to(el, { opacity: 1, duration: medio, ease: 'none', overwrite: 'auto' })
    return tl
  }
  const [sale, entra] = DUR.texto
  tl.to(el, { y: -recorrido, opacity: 0, duration: sale, ease: SALE, overwrite: 'auto', onComplete: cambio, onInterrupt: corte })
  tl.fromTo(
    el,
    { y: recorrido, opacity: 0 },
    { y: 0, opacity: 1, duration: entra, ease: ENTRA, overwrite: 'auto', immediateRender: false },
  )
  return tl
}

/**
 * 5.7.6 (ruling P10): el bloque ya tiene su alto (lo de abajo compensa con `animarFlip`); su contenido entra con
 * opacidad y `scaleY` desde .96 con origen arriba, los renglones en cascada, y la flecha gira 90°. Plegar es al
 * revés y más rápido; quien llama saca el bloque al terminar. Al abrir, deja los estilos inline limpios.
 */
export function plegar(el: HTMLElement, abrir: boolean, soft: boolean, flecha?: HTMLElement | null): Tl {
  const filas = [...el.children] as HTMLElement[]
  gsap.killTweensOf([el, ...filas, ...(flecha ? [flecha] : [])])
  const limpiar = () => {
    gsap.set(el, { clearProps: 'transform,opacity,transformOrigin' })
    if (filas.length) gsap.set(filas, { clearProps: 'transform,opacity' })
  }
  const tl = gsap.timeline(abrir ? { onComplete: limpiar } : {})
  if (soft) {
    if (abrir) tl.fromTo(el, { opacity: 0 }, { opacity: 1, duration: DUR.suave, ease: 'none', overwrite: 'auto' })
    else tl.to(el, { opacity: 0, duration: DUR.suave / 2, ease: 'none', overwrite: 'auto' })
    if (flecha) gsap.set(flecha, { rotation: abrir ? 90 : 0 })
    return tl
  }
  el.style.transformOrigin = '50% 0'
  if (abrir) {
    tl.fromTo(
      el,
      { opacity: 0, scaleY: SCALE_Y_PLEGADO },
      { opacity: 1, scaleY: 1, duration: DUR.desplegar, ease: ENTRA, overwrite: 'auto' },
      0,
    )
    if (filas.length) {
      const stagger = filas.length > 1 ? Math.min(CASCADA_RENGLONES_S, TOPE_CASCADA_RENGLONES_S / (filas.length - 1)) : 0
      tl.fromTo(
        filas,
        { opacity: 0, y: -4 },
        { opacity: 1, y: 0, duration: DUR.desplegar, ease: ENTRA, stagger: stagger || CASCADA_RENGLONES_S, overwrite: 'auto' },
        0.04,
      )
    }
  } else {
    tl.to(el, { opacity: 0, scaleY: SCALE_Y_PLEGADO, duration: DUR.plegar, ease: SALE, overwrite: 'auto' }, 0)
  }
  if (flecha) {
    tl.to(flecha, { rotation: abrir ? 90 : 0, duration: abrir ? DUR.desplegar : DUR.plegar, ease: abrir ? ENTRA : SALE, overwrite: 'auto' }, 0)
  }
  marcarEnCurso(abrir ? DUR.desplegar : DUR.plegar, abrir ? ENTRA : SALE)
  return tl
}

/** 5.7.10 (ruling P9): un `<span class="aro">` real de `--miel` que crece y se desvanece dos veces, sin loop. */
export function pulsoTarjeta(el: HTMLElement, soft: boolean): Tl {
  const previo = el.querySelector<HTMLElement>(':scope > span.aro')
  if (previo) gsap.killTweensOf(previo)
  previo?.remove()
  const { aro, quitar } = crearAro(el)
  const fin = unaVez(quitar)
  const tl = gsap.timeline()
  if (soft) {
    tl.fromTo(aro, { opacity: 1 }, { opacity: 0, duration: DUR.suave, ease: 'none', overwrite: 'auto', onComplete: fin, onInterrupt: fin })
    return tl
  }
  const vuelta = DUR.pulso / 2
  tl.fromTo(aro, { scale: 1, opacity: 0.9 }, { scale: 1.035, opacity: 0, duration: vuelta, ease: 'power2.out', overwrite: 'auto' })
  tl.fromTo(
    aro,
    { scale: 1, opacity: 0.9 },
    { scale: 1.035, opacity: 0, duration: vuelta, ease: 'power2.out', overwrite: 'auto', immediateRender: false, onComplete: fin, onInterrupt: fin },
  )
  return tl
}

function crearAro(el: HTMLElement): { aro: HTMLElement; quitar: () => void } {
  const aro = document.createElement('span')
  aro.className = 'aro'
  aro.setAttribute('aria-hidden', 'true')
  aro.style.cssText = 'position:absolute;inset:0;border-radius:inherit;border:2px solid var(--miel);pointer-events:none;opacity:0'
  const posicionPrevia = el.style.position
  const relativa = getComputedStyle(el).position === 'static'
  if (relativa) el.style.position = 'relative'
  el.appendChild(aro)
  return {
    aro,
    quitar: () => {
      aro.remove()
      if (relativa) el.style.position = posicionPrevia
    },
  }
}

/** Lleva el cuerpo (el contenedor que scrollea) hasta la tarjeta, con el scroll nativo (ruling P9). */
export function irATarjeta(cuerpo: HTMLElement, el: HTMLElement, soft: boolean): null {
  const margen = 8
  const top = el.getBoundingClientRect().top - cuerpo.getBoundingClientRect().top + cuerpo.scrollTop - margen
  cuerpo.scrollTo({ top: Math.max(0, top), behavior: soft ? 'auto' : 'smooth' })
  return null
}

/** El tilde de "Enviado ✓" se dibuja con stroke-dashoffset. */
export function dibujarTilde(path: SVGPathElement, soft: boolean): Tl {
  gsap.killTweensOf(path)
  const tl = gsap.timeline()
  const largo = typeof path.getTotalLength === 'function' ? path.getTotalLength() || 24 : 24
  path.style.strokeDasharray = `${largo}`
  if (soft) {
    path.style.strokeDashoffset = '0'
    tl.fromTo(path, { opacity: 0 }, { opacity: 1, duration: DUR.suave, ease: 'none', overwrite: 'auto' })
    return tl
  }
  tl.fromTo(path, { strokeDashoffset: largo }, { strokeDashoffset: 0, duration: DUR.tilde, ease: ENTRA, overwrite: 'auto' })
  return tl
}
