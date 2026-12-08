import { computed, ref } from 'vue'
import { armarArbol } from '../lib/arbolHijas'
import { aplicarOrdenManual, idDeWorkspace, sortWorkspaces } from '../lib/order'
import { boardState } from './app'
import { ordenGuardado } from './ordenTablero'

/** El tablero con cada hija colgada de su madre. */
export const arbolTablero = computed(() => armarArbol(boardState.value.board?.workspaces ?? []))

/** Las tarjetas en el orden en que se ven en el tablero. */
export const tarjetasVisibles = computed(() =>
  aplicarOrdenManual(sortWorkspaces(arbolTablero.value.workspaces), ordenGuardado.value, idDeWorkspace),
)

/** Qué números de salto se ven: con Alt, los de las sesiones de la tarjeta abierta; con Alt+Shift (o sin sesión abierta), los de las tarjetas. */
export type NumerosDeSalto = 'nada' | 'sesiones' | 'tarjetas'
export const numerosDeSalto = ref<NumerosDeSalto>('nada')

export type SaltoElegido = { modo: 'sesiones' | 'tarjetas'; n: number }

/** El número que se acaba de elegir con el atajo (su pastilla hace un pulso miel); `seq` reinicia el pulso. */
export const saltoElegido = ref<(SaltoElegido & { seq: number }) | null>(null)

/** Al soltar Alt: sin números y sin pulso pendiente. */
export function ocultarNumerosDeSalto() {
  numerosDeSalto.value = 'nada'
  saltoElegido.value = null
}
