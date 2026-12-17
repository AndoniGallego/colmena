import { computed, reactive } from 'vue'
import { t as tr } from '../i18n'
import type { Problema, ProblemasApi } from '../api/problemasApi'
import { httpProblemasApi } from '../api/problemasApi'
import { mensajeError } from '../lib/errores'

/** Problemas que reportaron las sesiones y la hoja que los lista (filtrada por sesión o de todas). */
export const pz = reactive({ items: [] as Problema[], loaded: false, open: false, pane: '', error: '' })

let api: ProblemasApi = httpProblemasApi
export function setProblemasApi(a: ProblemasApi): void {
  api = a
}

export const sinVer = computed(() => pz.items.filter((p) => !p.visto).length)
export const sinVerDe = (pane: string): number => pz.items.filter((p) => !p.visto && p.sesion_id === pane).length
export const delFiltro = (): Problema[] => (pz.pane ? pz.items.filter((p) => p.sesion_id === pz.pane) : pz.items)

let seq = 0
export async function cargarProblemas(): Promise<void> {
  const mine = ++seq
  try {
    const items = await api.listar()
    if (mine !== seq) return
    pz.items = items
    pz.loaded = true
  } catch (e) {
    if (mine === seq && pz.open) pz.error = mensajeError(e, tr('compartido.problemas.traer'))
  }
}

/** El servidor avisó que cambió algo (una sesión reportó, o Ando marcó desde otro lado). */
export function onProblemasEvent(): void {
  void cargarProblemas()
}

export function abrirProblemas(pane: string): void {
  pz.pane = pane
  pz.error = ''
  pz.open = true
  void cargarProblemas()
}

export function cerrarProblemas(): void {
  pz.open = false
  pz.error = ''
}

async function accion(fn: () => Promise<void>, aplicar: () => void): Promise<void> {
  ++seq
  try {
    await fn()
    aplicar()
    pz.error = ''
  } catch (e) {
    pz.error = mensajeError(e, tr('compartido.problemas.actualizar'))
  }
}

export async function marcarVisto(id: string): Promise<void> {
  await accion(
    async () => void (await api.visto(id)),
    () => (pz.items = pz.items.map((p) => (p.id === id ? { ...p, visto: true } : p))),
  )
}

/** Con la hoja filtrada por sesión, solo esa sesión; sin filtro, todas. */
const delPane = (p: Problema): boolean => !pz.pane || p.sesion_id === pz.pane

export const marcarTodosVistos = () =>
  accion(() => api.vistos(pz.pane || undefined), () => (pz.items = pz.items.map((p) => (delPane(p) ? { ...p, visto: true } : p))))

export const borrarProblema = (id: string) =>
  accion(() => api.borrar(id), () => (pz.items = pz.items.filter((p) => p.id !== id)))

export const limpiarVistos = () =>
  accion(() => api.limpiar(pz.pane || undefined), () => (pz.items = pz.items.filter((p) => !(p.visto && delPane(p)))))
