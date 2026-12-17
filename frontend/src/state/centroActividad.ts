import { computed, ref } from 'vue'
import { itemsCentro, trabasDelTablero, type ItemCentro } from '../lib/centroActividad'
import { agentesTeToca, teTocaItems } from '../lib/teToca'
import { permisoRiesgoso } from '../lib/pedidoCard'
import { boardState } from './app'
import { cargarDespertadores, dz } from './despertadores'
import { decidirPedido } from './dialogo'
import { cargarMrs, irAMr, mrDeRef, mrs } from './mrs'
import { pedidosAbiertos } from './permisos'
import { pedidosPestana } from './pedidosPestana'
import { openSessionChat } from './session'
import { openTerminal } from './terminales'

/** Pestaña del centro de actividad: lo de ahora o el historial plano de avisos. */
export const pestanaCentro = ref<'ahora' | 'historial'>('ahora')

/** Reloj del centro: se pone al día al abrirlo y con cada cambio de las fuentes (sin polling). */
const ahora = ref(Date.now())
export const tocarReloj = () => (ahora.value = Date.now())

export const itemsDelCentro = computed<ItemCentro[]>(() => {
  const board = boardState.value.board
  const now = ahora.value
  return itemsCentro({
    teToca: teTocaItems({ agentes: agentesTeToca(board), pedidos: pedidosAbiertos, pedidosPestana: pedidosPestana.items, now }),
    pedidosPestana: pedidosPestana.items.map((p) => ({ id: p.id, ts: p.ts, vence: p.vence, nombre: p.nombre, mensaje: p.mensaje, origen: p.origen })),
    trabas: trabasDelTablero(board),
    mrs: mrs.items.filter((m) => !m.pausado).map((m) => ({
      ref: m.ref, titulo: m.titulo, repo_corto: m.repo_corto, iid: m.iid, necesita: m.necesita,
      actualizadoMs: Date.parse(m.actualizado) || 0,
    })),
    despertadores: dz.items,
    now,
  })
})

export const necesitanAndo = computed(() => itemsDelCentro.value.filter((i) => i.nivel === 'necesita'))
/** Lo que cuenta la campana: lo que espera a Ando, sin los despertadores (esos los recibe una sesión). */
export const cuentaCampana = computed(() => necesitanAndo.value.filter((i) => i.tipo !== 'despertador' && !(i.tipo === 'mr' && i.ref && mrDeRef(i.ref)?.sin_ver === 0)).length)
export const informativos = computed(() => itemsDelCentro.value.filter((i) => i.nivel === 'info'))

let cargadoAlMontar = false
/** Primera carga de la app: aunque la campana se monte en varios lugares, una sola vez. */
export function prepararCentroUnaVez(): void {
  if (cargadoAlMontar) return
  cargadoAlMontar = true
  prepararCentro()
}

/** Trae lo que el centro necesita y no se carga solo (MRs y despertadores). */
export function prepararCentro(): void {
  tocarReloj()
  if (!mrs.loaded && !mrs.loading) void cargarMrs(true)
  void cargarDespertadores()
}

/** El pedido de permiso abierto de esa sesión, si se puede aprobar desde la lista (no los riesgosos). */
export function permisoAprobable(sid: string | undefined) {
  if (!sid) return null
  const p = pedidosAbiertos.find((x) => x.session_id === sid && x.estado === 'abierto')
  return p && !permisoRiesgoso(p) ? p : null
}

export async function permitirDesdeCentro(it: ItemCentro): Promise<boolean> {
  const p = permisoAprobable(it.sid)
  if (!p) return false
  const r = await decidirPedido(p.id, 'permitir')
  return !!r
}

/** Acción principal de una fila: abrir la sesión, la terminal o el MR. */
export function abrirItemCentro(it: ItemCentro): void {
  if (it.ref) return irAMr(it.ref)
  const sid = it.sid || agentesTeToca(boardState.value.board).find((a) => a.pane_id === it.pane)?.session_id
  if (sid) return openSessionChat(sid)
  if (it.pane) openTerminal(it.pane)
}
