import { nextTick, ref, watch, type Ref } from 'vue'
import { gsap, isSoft, useGsap } from '../../motion'
import { animarFlip, DUR, desplazamientosFlip, entrarTarjeta, medirTops, plegar, salirTarjeta } from '../../lib/notchMovimientoPanel'

/** Los bloques del panel que están debajo de `el` (fuera de él): los que se corren cuando `el` cambia de alto. */
export function bloquesDebajo(el: HTMLElement | null): HTMLElement[] {
  if (!el) return []
  const raiz = el.closest('.pill') ?? el.ownerDocument
  return [...raiz.querySelectorAll<HTMLElement>('[data-bloque]')].filter(
    (b) => !el.contains(b) && !b.contains(el) && !!(el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING),
  )
}

/**
 * Un bloque que se despliega y se pliega (5.7.6): `abierto` es lo que eligió Ando; `montado`, si está en el DOM.
 * Al abrir, el bloque toma su alto de una vez, lo de abajo baja con FLIP y el contenido entra con `plegar`; al
 * cerrar, el contenido sale más rápido y recién al terminar se saca el bloque (lo de abajo sube con FLIP).
 * `vecinos` dice qué se corre: lo de abajo del bloque, dentro y fuera del componente.
 */
export function usarDesplegable(opts: {
  abierto: Ref<boolean>
  bloque: Ref<HTMLElement | null>
  flecha?: Ref<Element | null>
  vecinos: () => HTMLElement[]
}) {
  const { run } = useGsap()
  const montado = ref(opts.abierto.value)

  async function conFlip(cambio: () => void) {
    const soft = isSoft()
    const antes = medirTops(opts.vecinos())
    cambio()
    await nextTick()
    const despues = medirTops(opts.vecinos().filter(seVe))
    run(() => animarFlip(desplazamientosFlip(antes, despues), soft))
  }

  watch(opts.abierto, async (abrir) => {
    const soft = isSoft()
    const flecha = () => opts.flecha?.value as HTMLElement | null | undefined
    if (abrir) {
      if (montado.value && opts.bloque.value && seVe(opts.bloque.value)) {
        // Se volvió a abrir a mitad del plegado: vuelve desde donde está.
        const el = opts.bloque.value
        run(() => plegar(el, true, soft, flecha()))
        return
      }
      await conFlip(() => (montado.value = true))
      const el = opts.bloque.value
      if (el && opts.abierto.value && seVe(el)) run(() => plegar(el, true, soft, flecha()))
      return
    }
    const el = opts.bloque.value
    if (!el || !seVe(el)) {
      montado.value = false
      return
    }
    run(() =>
      plegar(el, false, soft, flecha()).eventCallback('onComplete', () => {
        if (!opts.abierto.value) void conFlip(() => (montado.value = false))
      }),
    )
  })

  return { montado }
}

const CASCADA_LOTE_S = 0.03

/**
 * Con el panel cerrado (cuerpo oculto) no se anima nada: no se ve, y GSAP, para medir un elemento sin caja, lo saca y
 * lo vuelve a poner en el DOM sin respetar los comentarios que Vue usa de ancla (lo de un `v-if` terminaría antes).
 */
export const seVe = (el: Element): boolean => el.getClientRects().length > 0

/**
 * Marca de lo que está entrando: no cuenta como hermano de una salida ni de otra entrada, que le matarían el tween a
 * medio camino y lo dejarían semitransparente.
 */
export const ATRIBUTO_ENTRANDO = 'data-entrando'

export const estaEntrando = (el: Element): boolean => el.hasAttribute(ATRIBUTO_ENTRANDO)

type ConEventos = { eventCallback(tipo: 'onComplete' | 'onInterrupt', fn: () => void): unknown }

/** Marca `els` como entrando hasta que su animación termina o se corta; si se corta, vuelven a verse enteras. */
export function marcarEntrando(els: HTMLElement[], anim: ConEventos | null): void {
  if (!anim) return
  for (const el of els) el.setAttribute(ATRIBUTO_ENTRANDO, '')
  const listo = (cortada: boolean) => () => {
    for (const el of els) el.removeAttribute(ATRIBUTO_ENTRANDO)
    if (cortada) gsap.set(els, { clearProps: 'opacity' })
  }
  anim.eventCallback('onComplete', listo(false))
  anim.eventCallback('onInterrupt', listo(true))
}

/** Varias que llegan juntas se funden juntas: `entrarTarjeta` de una mataría a medio camino la entrada de la otra. */
export function entrarJuntas(els: HTMLElement[], soft: boolean): void {
  gsap.killTweensOf(els)
  const tween = gsap.fromTo(
    els,
    { opacity: 0 },
    { opacity: 1, duration: soft ? DUR.suave : DUR.entra, ease: soft ? 'none' : 'power3.out', stagger: soft ? 0 : CASCADA_LOTE_S, overwrite: 'auto', clearProps: 'opacity' },
  )
  marcarEntrando(els, tween)
}

/**
 * Entrada y salida de filas de una lista (`TransitionGroup` con `:css="false"`). Una fila sola entra con
 * `entrarTarjeta` (lo de abajo baja con FLIP); varias de una vez (llegó la lista) se funden juntas en cascada: animadas
 * una por una, cada entrada mataría a medio camino la de la anterior y la dejaría invisible. Las que están entrando
 * no cuentan como hermanas de una salida, por lo mismo.
 */
export function usarFilasAnimadas(hermanos: () => HTMLElement[]) {
  const { run } = useGsap()
  let lote: HTMLElement[] = []
  const quietos = () => hermanos().filter((h) => !estaEntrando(h))

  function animarLote() {
    const els = lote.filter((e) => e.isConnected)
    lote = []
    if (!els.length) return
    const soft = isSoft()
    if (els.length === 1) {
      const el = els[0]
      marcarEntrando([el], run(() => entrarTarjeta(el, quietos(), soft)))
      return
    }
    run(() => entrarJuntas(els, soft))
  }

  function entrar(el: Element, done: () => void) {
    done()
    if (!seVe(el)) return
    lote.push(el as HTMLElement)
    if (lote.length === 1) queueMicrotask(animarLote)
  }

  function salir(el: Element, done: () => void) {
    el.removeAttribute(ATRIBUTO_ENTRANDO)
    if (!seVe(el)) return done()
    void run(() => salirTarjeta(el as HTMLElement, quietos(), isSoft())).then(done, done)
  }

  return { entrar, salir }
}
