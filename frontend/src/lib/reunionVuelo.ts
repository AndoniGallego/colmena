/** Vuelo de la ventana "Reunión" hacia el notch y de vuelta: fases, zona de arrastre y puente con la app. */

export type FaseVuelo = 'normal' | 'yendo' | 'guardada' | 'saliendo'
export type AccionVuelo = 'al_notch' | 'oculta' | 'sale' | 'llego' | 'fallo' | 'visible_sin_aviso'

/** Igual a `nucleo::reunion::vuelo::DURACION_MS` (la app mueve la ventana con la misma duración). */
export const DURACION_VUELO_S = 0.25
export const ESCALA_NOTCH = 0.12
/** La curva del notch (NotchPill/NotchApp); la app usa la misma, 1 − (1 − t)². */
export const EASE_VUELO = 'power2.out'
/** Si la ventana se ve y no llega `sale` en este tiempo, vuelve sola a verse. */
export const GRACIA_SALE_MS = 400
/** Tramos de la página, iguales a `nucleo::reunion::vuelo` (CIERRE_MS, APERTURA_MS, PUERTA_MS). */
export const CIERRE_S = 0.24
export const APERTURA_S = 0.3
export const PUERTA_S = 0.32

/** Cómo la guardó la app: con la abejita, directo (sin animar) o una app vieja que todavía mueve la ventana. */
export type ModoGuardado = 'abeja' | 'directo' | 'vieja'
/** `abre`: se abre desde el punto de miel; `aparece`: se ve entera sin animar; `sale`: app vieja, crece desde arriba. */
export type AvisoVuelo = 'abre' | 'aparece' | 'sale'

export const modoGuardado = (r: unknown): ModoGuardado => (r === 'abeja' || r === 'directo' ? r : 'vieja')
export const avisoVuelo = (p: unknown): AvisoVuelo | null =>
  p === 'abre' || p === 'aparece' || p === 'sale' ? p : null

export function reducirVuelo(f: FaseVuelo, a: AccionVuelo): FaseVuelo {
  switch (a) {
    case 'al_notch':
      return f === 'normal' ? 'yendo' : f
    case 'oculta':
      return f === 'yendo' ? 'guardada' : f
    case 'sale':
      return f === 'yendo' || f === 'guardada' ? 'saliendo' : f
    case 'llego':
      return f === 'saliendo' ? 'normal' : f
    case 'fallo':
      return f === 'yendo' ? 'normal' : f
    case 'visible_sin_aviso':
      return f === 'yendo' || f === 'guardada' ? 'normal' : f
  }
}

/** La ventana nueva de la app (sin marco, transparente) llega con `marco=0`; una app vieja no lo pone. */
export const ventanaSinMarco = (search: string) => new URLSearchParams(search).get('marco') === '0'

const NO_ARRASTRA = 'button, input, textarea, select, a[href], [role="button"], [contenteditable="true"]'

/** El toque cae en la zona libre del encabezado (no en un botón, campo o enlace). */
export function esZonaArrastre(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return target.closest(NO_ARRASTRA) === null
}

export interface PuenteReunion {
  enPrograma: boolean
  arrastrar(): void
  /** Pide a la app guardar la ventana en el notch; `null` si no se pudo (fuera del programa o la app se negó). */
  alNotch(animar: boolean): Promise<ModoGuardado | null>
  alVuelo(cb: (aviso: AvisoVuelo) => void): Promise<() => void>
  /** Achica la ventana al alto lógico `alto` o la vuelve al abierto; `false` si la app no pudo. */
  achicar(achicada: boolean, alto?: number): Promise<boolean>
}

export function crearPuenteReunion(w: Window = window): PuenteReunion {
  const invoke = w.__TAURI__?.core?.invoke
  const enPrograma = typeof invoke === 'function'
  return {
    enPrograma,
    arrastrar() {
      if (!enPrograma) return
      invoke!('reunion_arrastrar').catch(() => undefined)
    },
    async alNotch(animar) {
      if (!enPrograma) return null
      try {
        return modoGuardado(await invoke!('reunion_al_notch', { animar }))
      } catch {
        return null
      }
    },
    async achicar(achicada, alto) {
      if (!enPrograma) return false
      try {
        await invoke!('reunion_achicar', achicada ? { achicada, alto } : { achicada })
        return true
      } catch {
        return false
      }
    },
    async alVuelo(cb) {
      const listen = w.__TAURI__?.event?.listen
      if (typeof listen !== 'function') return () => undefined
      try {
        const salir = await listen('reunion-vuelo', (e) => {
          const aviso = avisoVuelo((e as { payload?: unknown } | null)?.payload)
          if (aviso) cb(aviso)
        })
        return typeof salir === 'function' ? (salir as () => void) : () => undefined
      } catch {
        return () => undefined
      }
    },
  }
}
