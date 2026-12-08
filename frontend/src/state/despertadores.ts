import { t as tr } from '../i18n'
import { reactive } from 'vue'
import type { Despertador, DespertadoresApi, DisparoDespertador } from '../api/despertadoresApi'
import { httpDespertadoresApi } from '../api/despertadoresApi'
import { mensajeError } from '../lib/errores'
import { relojDe, vivo } from '../lib/despertadores'
import { haptic } from '../motion'

/** Despertadores de todas las sesiones y la hoja «Despertar…» (una a la vez). */
export const dz = reactive({
  items: [] as Despertador[],
  loaded: false,
  open: false,
  pane: '',
  nombre: '',
  busy: false,
  error: '',
})

let api: DespertadoresApi = httpDespertadoresApi
export function setDespertadoresApi(a: DespertadoresApi): void {
  api = a
}

let seq = 0
export async function cargarDespertadores(): Promise<void> {
  const mine = ++seq
  try {
    const items = await api.listar()
    if (mine !== seq) return
    dz.items = items
    dz.loaded = true
  } catch (e) {
    if (mine === seq && dz.open) dz.error = mensajeError(e, tr('compartido.despertadores.traer'))
  }
}

/** El servidor avisó que cambió algo (otra pestaña, una sesión, una entrega). */
export function onDespertadoresEvent(): void {
  void cargarDespertadores()
}

export const relojDeSesion = (pane: string) => relojDe(dz.items, pane)
export const delaSesion = () => dz.items.filter((d) => d.destino.pane_id === dz.pane)

export function abrirDespertar(pane: string, nombre: string): void {
  dz.pane = pane
  dz.nombre = nombre
  dz.error = ''
  dz.open = true
  void cargarDespertadores()
}

export function cerrarDespertar(): void {
  dz.open = false
  dz.error = ''
}

export async function programar(texto: string, disparo: DisparoDespertador | null): Promise<boolean> {
  const t = texto.trim()
  if (!t || !disparo || !dz.pane || dz.busy) return false
  dz.busy = true
  dz.error = ''
  ++seq
  try {
    const nuevo = await api.crear(dz.pane, t, disparo)
    if (nuevo) dz.items = [nuevo, ...dz.items.filter((d) => d.id !== nuevo.id)]
    haptic(8)
    return true
  } catch (e) {
    dz.error = mensajeError(e, tr('compartido.despertadores.programar'))
    return false
  } finally {
    dz.busy = false
  }
}

export async function cancelarDespertador(id: string): Promise<boolean> {
  const i = dz.items.findIndex((d) => d.id === id)
  if (i < 0 || !vivo(dz.items[i])) return false
  const prev = dz.items[i]
  ++seq
  dz.items[i] = { ...prev, estado: 'cancelado' }
  try {
    const out = await api.cancelar(id)
    const j = dz.items.findIndex((d) => d.id === id)
    if (out && j >= 0) dz.items[j] = out
    dz.error = ''
    return true
  } catch (e) {
    const j = dz.items.findIndex((d) => d.id === id)
    if (j >= 0) dz.items[j] = prev
    dz.error = mensajeError(e, tr('compartido.despertadores.cancelar'))
    return false
  }
}
