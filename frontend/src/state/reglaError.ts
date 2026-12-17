import { reactive } from 'vue'
import { t as tr } from '../i18n'
import type { EdicionRegla, PedidoProponer, PropuestaRegla, ReglaErrorApi } from '../api/reglaErrorApi'
import { httpReglaErrorApi } from '../api/reglaErrorApi'
import { mensajeError } from '../lib/errores'

export const MAX_LINEAS_REGLA = 3

/** «Que no se repita»: la hoja con la propuesta de regla o gancho. Se escribe recién al aprobar. */
export const rz = reactive({
  open: false,
  cargando: false,
  guardando: false,
  error: '',
  guardado: '',
  propuesta: null as PropuestaRegla | null,
  edicion: { destino: 'kit', titulo: '', texto: '', patron: '', mensaje: '' } as EdicionRegla,
})

let api: ReglaErrorApi = httpReglaErrorApi
export function setReglaErrorApi(a: ReglaErrorApi): void {
  api = a
}

let seq = 0

export function lineasDe(texto: string): number {
  return texto.split('\n').filter((l) => l.trim()).length
}

/** Lo que bloquea el botón de aprobar: una regla de más de 3 líneas o vacía, o un gancho sin patrón. */
export function edicionValida(tipo: 'regla' | 'gancho', e: EdicionRegla): boolean {
  if (!e.titulo.trim()) return false
  if (tipo === 'gancho') return !!e.patron.trim() && e.destino === 'kit'
  const n = lineasDe(e.texto)
  return n >= 1 && n <= MAX_LINEAS_REGLA
}

export async function proponerRegla(p: PedidoProponer): Promise<void> {
  const mine = ++seq
  Object.assign(rz, { open: true, cargando: true, guardando: false, error: '', guardado: '', propuesta: null })
  try {
    const prop = await api.proponer(p)
    if (mine !== seq) return
    if (!prop) throw new Error(tr('hojas.reglaError.sinPropuesta'))
    rz.propuesta = prop
    rz.edicion = { destino: prop.destino, titulo: prop.titulo, texto: prop.texto, patron: prop.patron, mensaje: prop.mensaje }
  } catch (e) {
    if (mine === seq) rz.error = mensajeError(e, tr('hojas.reglaError.sinPropuesta'))
  } finally {
    if (mine === seq) rz.cargando = false
  }
}

export async function aprobarRegla(): Promise<void> {
  const p = rz.propuesta
  if (!p || rz.guardando || !edicionValida(p.tipo, rz.edicion)) return
  rz.guardando = true
  rz.error = ''
  try {
    rz.guardado = await api.aprobar(p.id, { ...rz.edicion })
    rz.propuesta = null
  } catch (e) {
    rz.error = mensajeError(e, tr('hojas.reglaError.noGuardo'))
  } finally {
    rz.guardando = false
  }
}

/** Descartar avisa al servidor para que suelte el borrador; si falla, igual se cierra. */
export async function cerrarReglaError(rechazar = false): Promise<void> {
  const p = rz.propuesta
  ++seq
  rz.open = false
  rz.cargando = false
  rz.propuesta = null
  rz.error = ''
  rz.guardado = ''
  if (rechazar && p) {
    try {
      await api.rechazar(p.id)
    } catch {
      /* el borrador vence solo */
    }
  }
}
