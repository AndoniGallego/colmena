import { t as tr } from '../i18n'
import { reactive, ref } from 'vue'
import { ApiError } from '../api/types'

export const AVISO_MS = 5000
export const errBorrar = () => tr('compartido.avisoAccion.borrar')

export interface AvisoAccion {
  id: string
  texto: string
  accion?: { label: string; hacer: () => void }
  /** Ejecuta la acción, quita el aviso y evita que llegue `alVencer`. */
  tocar: () => void
}

export type CausaPausa = 'puntero' | 'foco'

interface Entrada {
  timer: ReturnType<typeof setTimeout> | undefined
  restante: number
  desde: number
  causas: Set<CausaPausa>
  vencer: () => void
  alCancelar?: () => void
  devolverFoco?: () => void
}

export const avisosAccion = reactive<AvisoAccion[]>([])
/** Aviso al que el componente le pasa el foco (para quien tiene el foco atrapado en otra vista). */
export const enfocarAviso = ref('')

const entradas = new Map<string, Entrada>()
let contador = 0

function armar(id: string, e: Entrada) {
  e.desde = Date.now()
  e.timer = setTimeout(() => {
    quitarAvisoAccion(id)
    e.vencer()
  }, e.restante)
}

/** Quita el aviso sin llamar `alVencer` ni `alCancelar`. */
export function quitarAvisoAccion(id: string): void {
  const e = entradas.get(id)
  if (!e) return
  clearTimeout(e.timer)
  entradas.delete(id)
  const i = avisosAccion.findIndex((a) => a.id === id)
  if (i < 0) return
  const el = typeof document === 'undefined' ? null : document.querySelector(`[data-aviso-id="${id}"]`)
  const activo = typeof document === 'undefined' ? null : document.activeElement
  const teniaFoco = !!el && !!activo && el.contains(activo)
  avisosAccion.splice(i, 1)
  if (enfocarAviso.value === id) enfocarAviso.value = ''
  if (e.devolverFoco && (teniaFoco || !activo || activo === document.body)) e.devolverFoco()
}

export function avisarAccion(o: {
  texto: string
  accion?: { label: string; hacer: () => void }
  ms?: number
  alVencer?: () => void
  /** Se llama si el aviso se cancela sin vencer ni tocarse (p. ej. al perder el login). */
  alCancelar?: () => void
  /** Mueve el foco al botón del aviso al aparecer. */
  enfocar?: boolean
  /** A dónde vuelve el foco cuando el aviso se va teniéndolo. */
  devolverFoco?: () => void
}): string {
  const id = `aviso-${++contador}`
  const e: Entrada = {
    timer: undefined,
    restante: o.ms ?? AVISO_MS,
    desde: 0,
    causas: new Set(),
    vencer: () => o.alVencer?.(),
    alCancelar: o.alCancelar,
    devolverFoco: o.devolverFoco,
  }
  entradas.set(id, e)
  avisosAccion.push({
    id,
    texto: o.texto,
    accion: o.accion,
    tocar: () => {
      if (!entradas.has(id)) return
      quitarAvisoAccion(id)
      o.accion?.hacer()
    },
  })
  armar(id, e)
  if (o.enfocar) enfocarAviso.value = id
  return id
}

/** Mientras haya puntero encima o foco dentro, el reloj se detiene. */
export function pausarAviso(id: string, causa: CausaPausa): void {
  const e = entradas.get(id)
  if (!e) return
  const yaPausado = e.causas.size > 0
  e.causas.add(causa)
  if (yaPausado) return
  clearTimeout(e.timer)
  e.restante = Math.max(0, e.restante - (Date.now() - e.desde))
}

export function reanudarAviso(id: string, causa: CausaPausa): void {
  const e = entradas.get(id)
  if (!e || !e.causas.delete(causa) || e.causas.size > 0) return
  armar(id, e)
}

/** Borra todo lo pendiente sin ejecutarlo: cada borrado vuelve a mostrarse. */
export function reiniciarAvisosAccion(): void {
  const pendientes = [...entradas.values()]
  for (const e of pendientes) clearTimeout(e.timer)
  entradas.clear()
  avisosAccion.splice(0)
  enfocarAviso.value = ''
  for (const e of pendientes) e.alCancelar?.()
}

/**
 * Borrado reversible: oculta ya, avisa con Deshacer y manda el borrado real al vencer el aviso.
 * Si el aviso no llega a vencer (se cierra la app, se pierde el login), no se borra nada.
 */
export function borrarConDeshacer(o: {
  texto: string
  ocultar: () => void
  mostrar: () => void
  borrar: () => Promise<void>
  /** Si el borrado falla, reemplaza a `mostrar` (p. ej. para volver a mostrar solo lo que no se borró). */
  alFallar?: () => void
  enfocar?: boolean
  devolverFoco?: () => void
}): void {
  o.ocultar()
  avisarAccion({
    texto: o.texto,
    accion: { label: tr('compartido.avisoAccion.deshacer'), hacer: o.mostrar },
    alCancelar: o.mostrar,
    enfocar: o.enfocar,
    devolverFoco: o.devolverFoco,
    alVencer: async () => {
      try {
        await o.borrar()
      } catch (e) {
        // Sin sesión no hay nada que mostrar ni que avisar: la pantalla de login ya lo dice.
        if (e instanceof ApiError && e.status === 401) return
        ;(o.alFallar ?? o.mostrar)()
        avisarAccion({ texto: errBorrar() })
      }
    },
  })
}
