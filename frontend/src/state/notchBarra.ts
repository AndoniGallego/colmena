import { computed, reactive, ref } from 'vue'
import { elegirDestino } from '../lib/notchBarra'
import { newId } from '../lib/reply'
import { getDestinoNotch, inOrder, postMensaje } from './app'
import { enfocarBarra, sesiones } from './notch'
import { pulsarTarjeta } from './notchTarjetas'

export { enfocarBarra }

/**
 * Lo que devuelve mandar desde la barra. En `error`, `motivo` es el detalle del servidor, o un código del notch:
 * `vacio` (no hay nada que mandar) o `sin-destino` (la sesión elegida ya no está).
 */
export type ResultadoBarra = { tipo: 'enviado' | 'pregunta-pendiente' | 'error'; sid?: string; motivo?: string }

/** La sesión a la que escribe la barra; la elige `alAbrirPanel` y el chip la cambia solo para este panel abierto. */
export const destino = ref<string | null>(null)

/**
 * Un borrador por destino, en memoria: sobrevive a cerrar y abrir el panel hasta mandarlo. El `id` se genera una vez
 * por borrador; reintentar lo reusa y el servidor contesta `409 Ya se mandó` si ya había llegado.
 */
export const borradores = reactive(new Map<string, { texto: string; id: string }>())

const clave = () => destino.value ?? ''

/** El campo de la barra: lee y escribe el borrador del destino actual. */
export const textoBarra = computed<string>({
  get: () => borradores.get(clave())?.texto ?? '',
  set: (texto) => {
    pedidoDestino++
    escribir(clave(), texto)
  },
})

function escribir(k: string, texto: string) {
  if (!texto) {
    borradores.delete(k)
    return
  }
  const b = borradores.get(k)
  if (b) b.texto = texto
  else borradores.set(k, { texto, id: newId() })
}

// Lo que Ando elige o escribe gana sobre la respuesta del destino que llega tarde.
let pedidoDestino = 0

/** Pone el destino; lo escrito cuando todavía no había destino pasa al elegido sin pisar lo que ya tenía. */
function fijarDestino(sid: string | null) {
  const huerfano = destino.value === null ? borradores.get('') : undefined
  destino.value = sid
  if (!huerfano || sid === null) return
  borradores.delete('')
  const antes = borradores.get(sid)?.texto ?? ''
  escribir(sid, antes.trim() ? `${antes}\n${huerfano.texto}` : huerfano.texto)
}

export function cambiarDestino(sid: string) {
  pedidoDestino++
  fijarDestino(sid)
}

/** Al abrir el panel: un destino al instante con lo que hay, y después el que dice el backend (la última mirada). */
export async function alAbrirPanel(): Promise<void> {
  const mio = ++pedidoDestino
  fijarDestino(elegirDestino(destino.value, sesiones.value))
  let mirada: string | null = null
  try {
    mirada = await getDestinoNotch()
  } catch (e) {
    console.warn('[barra] no pude pedir el destino; uso el de la sesión más reciente', e)
  }
  if (mio !== pedidoDestino) return
  fijarDestino(elegirDestino(mirada, sesiones.value))
}

/** "Mandarlo como mensaje" de una tarjeta: el texto pasa a la barra con esa sesión de destino, sin pisar lo que había. */
export function ponerEnBarra(sid: string, texto: string) {
  cambiarDestino(sid)
  const antes = borradores.get(sid)?.texto ?? ''
  escribir(sid, antes.trim() ? `${antes}\n${texto}` : texto)
  enfocarBarra.value++
}

/**
 * Manda lo escrito. A una sesión con una pregunta en Te toca no manda: pulsa su tarjeta y el texto
 * queda, así nada contesta una pregunta por la puerta de atrás. Si falla, el texto queda para reintentar con el mismo id.
 */
export async function mandarBarra(): Promise<ResultadoBarra> {
  const k = clave()
  const b = borradores.get(k)
  if (!b || !b.texto.trim()) return { tipo: 'error', motivo: 'vacio' }
  const sid = destino.value
  const s = sid ? sesiones.value.find((x) => x.session_id === sid) : undefined
  if (!sid || !s) return { tipo: 'error', motivo: 'sin-destino' }
  if (s.estado === 'te-toca') {
    pulsarTarjeta.value = { sid, n: (pulsarTarjeta.value?.n ?? 0) + 1 }
    return { tipo: 'pregunta-pendiente', sid }
  }
  const { id, texto } = b
  const r = await inOrder(s.pane_id, () => postMensaje(s.pane_id, s.titulo, texto, [], id))
  if (!r.ok) return { tipo: 'error', motivo: r.error }
  // Lo que salió es una copia: si Ando siguió escribiendo, eso queda como un borrador nuevo (otro id).
  const ahora = borradores.get(k)
  if (ahora?.id === id) {
    if (ahora.texto === texto) borradores.delete(k)
    else ahora.id = newId()
  }
  return { tipo: 'enviado', sid }
}
