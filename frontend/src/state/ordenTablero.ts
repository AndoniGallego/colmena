import { t as tr } from '../i18n'
import { computed, ref, watch } from 'vue'
import { ApiError } from '../api/types'
import {
  auth,
  ordenPestanasEvent,
  ordenTableroEvent,
  plegadasEvent,
  desplegadasEvent,
  silenciadasEvent,
  setOrdenPestanas as putOrdenPestanas,
  setOrdenTablero as putOrden,
  setPlegadas as putPlegadas,
  setDesplegadas as putDesplegadas,
  setSilencio as putSilencio,
  getOrdenTablero,
} from './app'

export const ordenError = ref('')
export const plegadasError = ref('')
export const ordenGuardado = ref<string[]>([])
export const ordenPestanasGuardado = ref<Record<string, string[]>>({})
export const plegadasGuardado = ref<string[]>([])
export const desplegadasGuardado = ref<string[]>([])
export const desplegadasError = ref('')
export const silenciadasGuardado = ref<string[]>([])
export const silencioError = ref<{ sid: string; texto: string } | null>(null)

export const hayOrdenManual = computed(
  () => ordenGuardado.value.length > 0 || Object.keys(ordenPestanasGuardado.value).length > 0,
)

export function plegadasIguales(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i])
}

let started = false

export async function cargarOrdenTablero(): Promise<void> {
  if (auth.value !== 'ready') return
  try {
    const data = await getOrdenTablero()
    ordenGuardado.value = data.orden
    ordenPestanasGuardado.value = { ...data.pestanas }
    plegadasGuardado.value = [...data.plegadas]
    desplegadasGuardado.value = [...(data.desplegadas ?? [])]
    silenciadasGuardado.value = [...(data.silenciadas ?? [])]
  } catch {
    /* se reintenta al reconectar */
  }
}

export async function guardarOrden(orden: string[]): Promise<void> {
  const prev = ordenGuardado.value
  ordenGuardado.value = orden
  ordenError.value = ''
  try {
    await putOrden(orden)
  } catch (e) {
    ordenGuardado.value = prev
    if (!(e instanceof ApiError && e.status === 401)) ordenError.value = tr('compartido.orden.guardar')
  }
}

export async function guardarOrdenPestanas(grupo: string, orden: string[]): Promise<void> {
  const prev = { ...ordenPestanasGuardado.value }
  const next = { ...prev }
  if (orden.length) next[grupo] = orden
  else delete next[grupo]
  ordenPestanasGuardado.value = next
  try {
    await putOrdenPestanas(grupo, orden)
  } catch (e) {
    ordenPestanasGuardado.value = prev
    if (!(e instanceof ApiError && e.status === 401)) ordenError.value = tr('compartido.orden.guardar')
  }
}

export async function guardarPlegadas(plegadas: string[]): Promise<void> {
  const prev = plegadasGuardado.value
  plegadasGuardado.value = [...plegadas]
  plegadasError.value = ''
  try {
    await putPlegadas(plegadas)
  } catch (e) {
    plegadasGuardado.value = prev
    if (!(e instanceof ApiError && e.status === 401)) plegadasError.value = tr('compartido.orden.plegada')
  }
}

export async function alternarDesplegada(clave: string, vivas: ReadonlySet<string>): Promise<void> {
  const prev = desplegadasGuardado.value
  await escribirDesplegadas(prev.includes(clave) ? prev.filter((x) => x !== clave) : [...prev, clave], vivas)
}

/** Despliega todas las claves que falten con una sola escritura (varias seguidas se pisarían al volver atrás). */
export async function desplegarClaves(claves: readonly string[], vivas: ReadonlySet<string>): Promise<void> {
  const prev = desplegadasGuardado.value
  const faltan = [...new Set(claves)].filter((c) => !prev.includes(c))
  if (faltan.length) await escribirDesplegadas([...prev, ...faltan], vivas)
}

async function escribirDesplegadas(lista: string[], vivas: ReadonlySet<string>): Promise<void> {
  const prev = desplegadasGuardado.value
  const next = vivas.size > 0 ? lista.filter((x) => vivas.has(x)) : lista
  desplegadasGuardado.value = next
  desplegadasError.value = ''
  try {
    await putDesplegadas(next)
  } catch (e) {
    desplegadasGuardado.value = prev
    if (!(e instanceof ApiError && e.status === 401)) desplegadasError.value = tr('compartido.orden.desplegada')
  }
}

export async function silenciarSesion(sid: string, on: boolean): Promise<void> {
  const prev = silenciadasGuardado.value
  silenciadasGuardado.value = on ? (prev.includes(sid) ? prev : [...prev, sid]) : prev.filter((x) => x !== sid)
  silencioError.value = null
  try {
    await putSilencio(sid, on)
  } catch (e) {
    silenciadasGuardado.value = prev
    if (!(e instanceof ApiError && e.status === 401)) silencioError.value = { sid, texto: tr('compartido.orden.silencio') }
  }
}

export async function volverOrdenAutomatico(): Promise<void> {
  const prevCards = ordenGuardado.value
  const prevPest = { ...ordenPestanasGuardado.value }
  ordenGuardado.value = []
  ordenPestanasGuardado.value = {}
  try {
    await putOrden([])
  } catch (e) {
    ordenGuardado.value = prevCards
    ordenPestanasGuardado.value = prevPest
    if (!(e instanceof ApiError && e.status === 401)) ordenError.value = tr('compartido.orden.guardar')
  }
}

export function initOrdenTablero(): void {
  if (started) return
  started = true
  watch(() => auth.value, (a) => a === 'ready' && void cargarOrdenTablero(), { immediate: true })
  watch(ordenTableroEvent, (e) => {
    if (e) ordenGuardado.value = [...e.orden]
  })
  watch(ordenPestanasEvent, (e) => {
    if (!e) return
    if (!e.grupo) {
      ordenPestanasGuardado.value = {}
      return
    }
    const next = { ...ordenPestanasGuardado.value }
    if (e.orden.length) next[e.grupo] = [...e.orden]
    else delete next[e.grupo]
    ordenPestanasGuardado.value = next
  })
  watch(silenciadasEvent, (e) => {
    if (e) silenciadasGuardado.value = [...e.silenciadas]
  })
  watch(plegadasEvent, (e) => {
    if (!e) return
    const next = [...e.plegadas]
    if (plegadasIguales(plegadasGuardado.value, next)) return
    plegadasGuardado.value = next
  })
  watch(desplegadasEvent, (e) => {
    if (!e) return
    const next = [...e.desplegadas]
    if (plegadasIguales(desplegadasGuardado.value, next)) return
    desplegadasGuardado.value = next
  })
}
