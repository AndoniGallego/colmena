import { computed, ref, watch } from 'vue'
import type { Diario } from '../api/types'
import { avisosFuentes, estadoHoy, renglonesHoy, renglonTocable, type RenglonHoy } from '../lib/notchHoy'
import { diarioEvent, getDiario, refrescarDiarioApi } from './app'
import { mrs } from './mrs'
import { abrirSesion, cerrarPanel, modo, puente, sesiones } from './notch'

export { ayerAbierto } from './notchEstado'

/** El diario de hoy, tal como lo dejó el servidor (en caché: abrir no espera a que se arme). */
export const diario = ref<Diario | null>(null)
/** No se pudo pedir el diario: se dice, no se muestra como vacío. */
export const falloDiario = ref(false)
/** La app no pudo abrir el MR o el ticket tocado (app vieja o comando roto): se dice y el panel queda abierto. */
export const errorAbrir = ref(false)

export const renglones = computed(() => renglonesHoy(diario.value, mrs.items))
export const estado = computed(() => estadoHoy(diario.value, renglones.value, falloDiario.value))
export const avisos = computed(() => avisosFuentes(diario.value))
const abiertas = computed(() => new Set(sesiones.value.map((s) => s.session_id)))

/** Si el renglón abre algo; los que no, se dibujan sin toque. MR y ticket necesitan que la app sepa abrirlos. */
export function tocable(r: RenglonHoy): boolean {
  if (r.tipo === 'mr' && !puente().abrirMr) return false
  if (r.tipo === 'ticket' && !puente().abrirUrl) return false
  return renglonTocable(r, diario.value?.hosts ?? [], abiertas.value)
}

let pedido = 0

async function traer(fn: () => Promise<Diario>): Promise<void> {
  const mio = ++pedido
  try {
    const d = await fn()
    if (mio !== pedido) return
    diario.value = d
    falloDiario.value = false
  } catch (e) {
    if (mio !== pedido) return
    falloDiario.value = true
    console.warn('[hoy] no pude traer el diario', e)
  }
}

/** Al montar Hoy y con cada evento `diario`. */
export const cargarDiario = (): Promise<void> => traer(() => getDiario())

/** "reintentar": lo vuelve a armar en el servidor. */
export const refrescarDiario = (): Promise<void> => traer(() => refrescarDiarioApi())

watch(diarioEvent, (e) => {
  if (e) void cargarDiario()
})

// "No pude abrirlo" es de ese panel: al cerrarlo o reabrirlo se va.
watch(modo, () => {
  errorAbrir.value = false
})

/** Abre algo fuera del notch; si sale bien se cierra el panel, si falla se avisa y el panel queda como estaba. */
async function abrirAfuera(abrir: () => Promise<void>): Promise<void> {
  errorAbrir.value = false
  try {
    await abrir()
  } catch (e) {
    errorAbrir.value = true
    console.warn('[hoy] la app no pudo abrirlo', e)
    return
  }
  if (modo.value === 'panel') cerrarPanel()
}

/** Tocar un renglón: solo hace algo si su destino abre algo (sesión abierta, MR, ticket de un host permitido). */
export async function tocarRenglon(r: RenglonHoy): Promise<void> {
  if (!tocable(r)) return
  if (r.tipo === 'ticket') return abrirAfuera(() => puente().abrirUrl!(r.url!))
  if (r.ref === null) return
  switch (r.tipo) {
    case 'sesion':
    case 'seguir':
      abrirSesion(r.ref)
      return
    case 'mr':
      return abrirAfuera(() => puente().abrirMr!(r.ref!))
  }
}
