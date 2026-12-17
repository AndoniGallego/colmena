import { pedir } from './cliente'

export const TIPOS_PROBLEMA = ['falta_archivo', 'credencial', 'herramienta', 'entorno', 'otro'] as const
export type TipoProblema = (typeof TIPOS_PROBLEMA)[number]

/** Un problema que una sesión reportó con `colmena_reportar_problema`. El detalle viene de una sesión: es texto, nunca HTML. */
export interface Problema {
  id: string
  sesion_id: string
  nombre: string
  tipo: TipoProblema
  detalle: string
  ts: number
  ultimo: number
  repeticiones: number
  visto: boolean
}

export interface ProblemasApi {
  listar(): Promise<Problema[]>
  visto(id: string): Promise<Problema | null>
  vistos(sesion?: string): Promise<void>
  borrar(id: string): Promise<void>
  limpiar(sesion?: string): Promise<void>
}

const ID_RE = /^[a-f0-9]{32}$/
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function uno(raw: any): Problema | null {
  const id = str(raw?.id, 40)
  const tipo = raw?.tipo
  if (!ID_RE.test(id) || !TIPOS_PROBLEMA.includes(tipo)) return null
  return {
    id,
    sesion_id: str(raw.sesion_id, 80),
    nombre: str(raw.nombre, 120) || str(raw.sesion_id, 80),
    tipo,
    detalle: str(raw.detalle, 400),
    ts: num(raw.ts),
    ultimo: num(raw.ultimo),
    repeticiones: Number.isInteger(raw.repeticiones) && raw.repeticiones > 0 ? raw.repeticiones : 1,
    visto: raw.visto === true,
  }
}

export function normalizeProblemas(raw: unknown): Problema[] {
  const items = (raw as any)?.items
  if (!Array.isArray(items)) return []
  return items.map(uno).filter((p): p is Problema => p !== null)
}

async function call(path: string, method: 'GET' | 'POST' | 'DELETE'): Promise<any> {
  const res = await pedir(path, { method }, { fallo: 'No pude actualizar los problemas' })
  return res.json()
}

const enc = encodeURIComponent
const porSesion = (sesion?: string) => (sesion ? `?sesion=${enc(sesion)}` : '')

export const httpProblemasApi: ProblemasApi = {
  listar: async () => normalizeProblemas(await call('/api/problemas', 'GET')),
  visto: async (id) => uno(await call(`/api/problemas/${enc(id)}/visto`, 'POST')),
  vistos: async (sesion) => void (await call(`/api/problemas/vistos${porSesion(sesion)}`, 'POST')),
  borrar: async (id) => void (await call(`/api/problemas/${enc(id)}`, 'DELETE')),
  limpiar: async (sesion) => void (await call(`/api/problemas/limpiar${porSesion(sesion)}`, 'POST')),
}
