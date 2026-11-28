import { pedir } from './cliente'

export type DisparoDespertador =
  | { tipo: 'en'; minutos: number }
  | { tipo: 'hora'; hora: string }
  | { tipo: 'sesion_termina'; sesion: string; nombre?: string }
  | { tipo: 'pipeline_termina'; mr: string }

export interface Despertador {
  id: string
  texto: string
  /** pendiente · por_entregar · entregado · salteado · cancelado · vencido · sin_destino */
  estado: string
  disparo: DisparoDespertador | null
  /** «15:30» si es por hora o minutos; «al terminar !12» si es por evento. */
  cuando_texto: string
  /** Segundos epoch en que vence; null si espera un evento. */
  vence: number | null
  destino: { pane_id: string; nombre: string }
  /** 'ando' o el nombre de la sesión que lo pidió. */
  origen: string
  creado: number
}

export interface DespertadoresApi {
  listar(): Promise<Despertador[]>
  crear(paneId: string, texto: string, disparo: DisparoDespertador): Promise<Despertador | null>
  cancelar(id: string): Promise<Despertador | null>
}

const ID_RE = /^[a-f0-9]{32}$/
const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '')
const entero = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v > 0 ? v : null)

function disparo(raw: any): DisparoDespertador | null {
  const tipo = raw?.tipo
  if (tipo === 'en' && entero(raw.minutos)) return { tipo, minutos: raw.minutos }
  if (tipo === 'hora' && /^\d{1,2}:\d{2}$/.test(str(raw.hora))) return { tipo, hora: raw.hora }
  if (tipo === 'sesion_termina' && str(raw.sesion)) {
    const out: DisparoDespertador = { tipo, sesion: str(raw.sesion, 64) }
    if (str(raw.nombre)) out.nombre = str(raw.nombre, 120)
    return out
  }
  if (tipo === 'pipeline_termina' && /^\d+:\d+$/.test(str(raw.mr))) return { tipo, mr: raw.mr }
  return null
}

function uno(raw: any): Despertador | null {
  const id = str(raw?.id)
  const pane = str(raw?.destino?.pane_id, 64)
  const estado = str(raw?.estado, 40)
  if (!ID_RE.test(id) || !pane || !estado) return null
  const origen = raw?.origen?.tipo === 'sesion' ? str(raw.origen.nombre, 120) || 'otra sesión' : 'ando'
  return {
    id,
    texto: str(raw.texto),
    estado,
    disparo: disparo(raw.disparo),
    cuando_texto: str(raw.cuando_texto, 120),
    vence: entero(raw.vence),
    destino: { pane_id: pane, nombre: str(raw.destino.nombre, 120) || pane },
    origen,
    creado: entero(raw.creado) ?? 0,
  }
}

export function normalizeDespertadores(raw: unknown): Despertador[] {
  const items = (raw as any)?.items
  if (!Array.isArray(items)) return []
  return items.map(uno).filter((d): d is Despertador => d !== null)
}

async function call(path: string, method: 'GET' | 'POST' | 'DELETE', body?: unknown): Promise<any> {
  const res = await pedir(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }, { fallo: 'No pude guardar el despertador' })
  return res.json()
}

export const httpDespertadoresApi: DespertadoresApi = {
  listar: async () => normalizeDespertadores(await call('/api/despertadores', 'GET')),
  crear: async (pane_id, texto, d) => uno(await call('/api/despertadores', 'POST', { pane_id, texto, disparo: d })),
  cancelar: async (id) => uno(await call(`/api/despertadores/${encodeURIComponent(id)}`, 'DELETE')),
}
