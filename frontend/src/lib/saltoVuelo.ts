import { gsap, isSoft } from '../motion'
import { DURACION_VUELO_S, EASE_VUELO } from './reunionVuelo'
import type { DireccionSalto, VueloDeSalto } from '../state/saltoApertura'

/**
 * El chat que se deja se cierra hacia su centro (como la Reunión al irse al notch: power2.in, corto) y el que
 * se abre crece desde ahí con la curva y la duración del vuelo. El desplazamiento sigue la lista: si la sesión
 * nueva está más abajo, el chat viejo sube y el nuevo entra desde abajo.
 */
export const SALIDA_SALTO_S = 0.14
export const ENTRADA_SALTO_S = DURACION_VUELO_S
export const ESCALA_SALTO = 0.97
export const DESPLAZA_SALTO_PX = 12
/** Con movimiento reducido: solo opacidad, corta. */
export const FUNDIDO_SUAVE_S = 0.12

/** El vuelo del salto sobre la capa del chat. `activa` dice si hay chat a la vista para animar (escritorio). */
export function crearVueloDeSalto(capa: () => HTMLElement | null, activa: () => boolean): VueloDeSalto {
  return {
    salir(dir: DireccionSalto) {
      const el = capa()
      // Sin movimiento no hay salida: se abre ya y la entrada es un fundido corto.
      if (!el || !activa() || isSoft()) return
      return new Promise<void>((listo) => {
        gsap.killTweensOf(el)
        gsap.to(el, {
          opacity: 0,
          scale: ESCALA_SALTO,
          y: -dir * DESPLAZA_SALTO_PX * 0.6,
          transformOrigin: '50% 50%',
          duration: SALIDA_SALTO_S,
          ease: 'power2.in',
          onComplete: listo,
          onInterrupt: listo,
        })
      })
    },
    volver() {
      const el = capa()
      if (!el) return
      gsap.killTweensOf(el)
      gsap.to(el, { opacity: 1, scale: 1, y: 0, duration: isSoft() ? 0 : SALIDA_SALTO_S, ease: EASE_VUELO, clearProps: 'transform,opacity,transformOrigin' })
    },
  }
}

/** Entrada del chat abierto por un salto. */
export function entrarPorSalto(el: HTMLElement, dir: DireccionSalto) {
  gsap.killTweensOf(el)
  if (isSoft()) {
    return gsap.fromTo(el, { opacity: 0 }, { opacity: 1, duration: FUNDIDO_SUAVE_S, ease: 'none', clearProps: 'opacity' })
  }
  return gsap.fromTo(
    el,
    { opacity: 0, scale: ESCALA_SALTO, y: dir * DESPLAZA_SALTO_PX, transformOrigin: '50% 50%' },
    {
      opacity: 1,
      scale: 1,
      y: 0,
      duration: ENTRADA_SALTO_S,
      ease: EASE_VUELO,
      clearProps: 'transform,opacity,transformOrigin',
    },
  )
}
