import { computed, ref, watch } from 'vue'
import { armarArbol } from '../lib/arbolHijas'
import { aplicarOrdenCongelado, aplicarOrdenManual, idDeWorkspace, sortWorkspaces } from '../lib/order'
import { boardState } from './app'
import { ordenGuardado } from './ordenTablero'
import { alRetomar, revisarRetomando } from './retomando'

/** El tablero con cada hija colgada de su madre. */
export const arbolTablero = computed(() => armarArbol(boardState.value.board?.workspaces ?? []))

/** Cuánto se queda quieto el tablero tras una acción del usuario. */
export const CONGELAR_MS = 8000
const congelado = ref<string[] | null>(null)
let relojCongelado: ReturnType<typeof setTimeout> | undefined

const ordenVivo = computed(() =>
  aplicarOrdenManual(sortWorkspaces(arbolTablero.value.workspaces), ordenGuardado.value, idDeWorkspace),
)

/** Las tarjetas en el orden en que se ven en el tablero. */
export const tarjetasVisibles = computed(() => aplicarOrdenCongelado(ordenVivo.value, congelado.value, idDeWorkspace))

/** El usuario actuó sobre una tarjeta (aprobó, contestó): el orden queda quieto un rato para que no salte debajo del dedo. */
export function congelarOrden(ms = CONGELAR_MS): void {
  congelado.value = tarjetasVisibles.value.map(idDeWorkspace)
  clearTimeout(relojCongelado)
  relojCongelado = setTimeout(() => (congelado.value = null), ms)
}

alRetomar(() => congelarOrden())
watch(
  () => boardState.value.board,
  (b) => revisarRetomando(b),
)

// Un orden manual (arrastre, «Volver al orden automático») se ve al toque.
watch(ordenGuardado, () => {
  clearTimeout(relojCongelado)
  congelado.value = null
})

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
