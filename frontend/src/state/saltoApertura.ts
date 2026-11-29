import { ref } from 'vue'
import { openSessionChat, openSessionId } from './session'
import { saltoElegido, type SaltoElegido } from './saltos'

export type DireccionSalto = -1 | 0 | 1

/** La próxima apertura del chat viene de un salto: App la anima con el vuelo del salto y la consume. */
export const aperturaPorSalto = ref<{ id: string; dir: DireccionSalto } | null>(null)

/** Lo registra App: `salir` anima el chat que se deja (sin promesa: se abre ya); `volver` lo deja entero si el salto se canceló. */
export interface VueloDeSalto {
  salir(dir: DireccionSalto): Promise<void> | void
  volver(): void
}
let vuelo: VueloDeSalto | null = null
export function registrarVueloDeSalto(v: VueloDeSalto | null) {
  vuelo = v
}

let seq = 0

/** Abre `id` desde un atajo: pulso en el número, salida del chat abierto y, al terminar, la apertura marcada como salto. */
export function saltarA(id: string, dir: DireccionSalto, elegido?: SaltoElegido) {
  const mio = ++seq
  saltoElegido.value = elegido ? { ...elegido, seq: mio } : null
  if (openSessionId.value === id) {
    aperturaPorSalto.value = null
    vuelo?.volver()
    return
  }
  aperturaPorSalto.value = { id, dir }
  const saliendo = vuelo?.salir(dir)
  if (!saliendo) return openSessionChat(id)
  void saliendo.then(() => {
    if (mio === seq) openSessionChat(id)
  })
}

/** La marca de salto si es de la sesión que se acaba de abrir, o null; siempre la limpia. */
export function tomarAperturaPorSalto(id: string | null): { id: string; dir: DireccionSalto } | null {
  const m = aperturaPorSalto.value
  aperturaPorSalto.value = null
  return m && m.id === id ? m : null
}
