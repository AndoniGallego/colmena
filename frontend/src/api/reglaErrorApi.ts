import { pedir } from './cliente'

export type OrigenRegla = 'traba' | 'problema'
export type DestinoRegla = 'kit' | 'repo'

/** Borrador que armó Claude: nada está escrito hasta que Ando lo aprueba. */
export interface PropuestaRegla {
  id: string
  tipo: 'regla' | 'gancho'
  titulo: string
  texto: string
  patron: string
  mensaje: string
  destino: DestinoRegla
  tiene_repo: boolean
}

export interface PedidoProponer {
  origen: OrigenRegla
  sesion_id: string
  nombre: string
  tipo: string
  detalle: string
}

export interface EdicionRegla {
  destino: DestinoRegla
  titulo: string
  texto: string
  patron: string
  mensaje: string
}

export interface ReglaErrorApi {
  proponer(p: PedidoProponer): Promise<PropuestaRegla | null>
  aprobar(id: string, e: EdicionRegla): Promise<string>
  rechazar(id: string): Promise<void>
}

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

export function normalizePropuesta(raw: any): PropuestaRegla | null {
  const id = str(raw?.id, 40)
  if (!/^[a-f0-9]{32}$/.test(id) || (raw.tipo !== 'regla' && raw.tipo !== 'gancho')) return null
  return {
    id,
    tipo: raw.tipo,
    titulo: str(raw.titulo, 80),
    texto: str(raw.texto, 2000),
    patron: str(raw.patron, 400),
    mensaje: str(raw.mensaje, 400),
    destino: raw.destino === 'repo' ? 'repo' : 'kit',
    tiene_repo: raw.tiene_repo === true,
  }
}

const post = (path: string, body?: unknown, fallo = 'No pude armar la propuesta') =>
  pedir(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body ?? {}) }, { fallo }).then((r) => r.json())

export const httpReglaErrorApi: ReglaErrorApi = {
  proponer: async (p) => normalizePropuesta(await post('/api/regla-error/proponer', p)),
  aprobar: async (id, e) => str((await post(`/api/regla-error/${encodeURIComponent(id)}/aprobar`, e, 'No pude guardar la regla'))?.archivo, 400),
  rechazar: async (id) => void (await post(`/api/regla-error/${encodeURIComponent(id)}/rechazar`, {}, 'No pude descartar la propuesta')),
}
