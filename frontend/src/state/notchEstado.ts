import { computed, reactive, ref, watch } from 'vue'
import { resumenNotch, sesionesNotch } from '../lib/notchCeldas'
import type { ModoNotch } from '../lib/notchMovimiento'
import type { Puente } from '../lib/notchPuente'
import { agentesTeToca, teTocaItems } from '../lib/teToca'
import { boardState } from './app'
import { pedidosAbiertos } from './permisos'
import { pedidosPestana } from './pedidosPestana'

export const modo = ref<ModoNotch>('cerrado')
export const enviadas = reactive(new Map<string, number>())

const puenteStub: Puente = {
  enPrograma: false,
  tamano() {},
  forma() {},
  arrastrar() {},
  abrirColmena() {},
  abrirBiblioteca() {},
  aviso() {},
  mostrarReunion() {},
  ventanaEnNotch: async () => false,
}
let bridge: Puente = puenteStub

export function setPuente(p: Puente) {
  bridge = p
}

export function puente() {
  return bridge
}

export const sesiones = computed(() => {
  const board = boardState.value.board
  const items = teTocaItems({
    agentes: agentesTeToca(board),
    pedidos: pedidosAbiertos,
    pedidosPestana: pedidosPestana.items,
    now: Date.now(),
  })
  return sesionesNotch({
    board,
    items,
    enviadas: new Set(enviadas.keys()),
  })
})


/** Le avisa a la app cuántas sesiones esperan (ícono de la bandeja); solo cuando la cuenta cambia. */
export function iniciarContadorBandeja(): () => void {
  return watch(
    () => resumenNotch(sesiones.value).teToca,
    (n) => bridge.bandejaContador?.(n),
    { immediate: true },
  )
}

/** El "Buen día" está en la cabecera (unos segundos después de abrirse solo). */
export const buenDia = ref(false)
/** "ver ayer" desplegado en Hoy. */
export const ayerAbierto = ref(false)
