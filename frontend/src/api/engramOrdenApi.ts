import { pedir } from './cliente'
import { ApiError } from './types'

/** Una memoria de Engram tal como la muestra «Ordenar memorias». */
export interface MemoriaEngram {
  id: number
  titulo: string
  tipo: string
  /** YYYY-MM-DD */
  fecha: string
  extracto: string
  fijada: boolean
}

export interface PanoramaEngram {
  total: number
  fijadas: MemoriaEngram[]
  /** Las que pasaron su fecha de revisión (hasta 30); el total va aparte. */
  vencidas: MemoriaEngram[]
  vencidas_total: number
  /** Resúmenes de sesión más viejos que `dias`. */
  resumenes_viejos: number
  dias: number
  /** Reglas, convenciones, preferencias y patrones que todavía no están fijadas. */
  sugeridas: MemoriaEngram[]
}

export interface GrupoParecidas {
  tema: string
  items: MemoriaEngram[]
}

/** Texto unido que propone Claude, con la huella de la vista previa de Engram. */
export interface BorradorJunta {
  titulo: string
  contenido: string
  tipo: string
  fingerprint: string
  /** «Lo hizo Claude porque X falló» cuando la IA elegida no pudo; vacía si no hubo respaldo. */
  nota?: string
}

export interface Parecidas {
  grupos: GrupoParecidas[]
  nota: string
}

export interface EngramOrdenApi {
  panorama(): Promise<PanoramaEngram>
  buscar(q: string): Promise<MemoriaEngram[]>
  fijar(id: number, fijar: boolean): Promise<void>
  revisada(id: number): Promise<void>
  descartar(id: number): Promise<void>
  archivar(dias: number): Promise<{ archivados: number; respaldo: string | null }>
  parecidas(): Promise<Parecidas>
  borrador(ids: number[]): Promise<BorradorJunta>
  /** Devuelve el id de la memoria nueva. */
  juntar(ids: number[], b: BorradorJunta): Promise<number>
}

const str = (v: unknown, max = 4000) => (typeof v === 'string' ? v.slice(0, max) : '')
const entero = (v: unknown) => (typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : 0)

function memoria(raw: any): MemoriaEngram | null {
  const id = raw?.id
  const titulo = str(raw?.titulo, 300)
  if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || !titulo) return null
  return { id, titulo, tipo: str(raw.tipo, 40), fecha: str(raw.fecha, 10), extracto: str(raw.extracto, 400), fijada: raw.fijada === true }
}

const lista = (v: unknown): MemoriaEngram[] => (Array.isArray(v) ? v.map(memoria).filter((m): m is MemoriaEngram => m !== null) : [])

export function normalizePanorama(raw: any): PanoramaEngram {
  return {
    total: entero(raw?.total),
    fijadas: lista(raw?.fijadas),
    vencidas: lista(raw?.vencidas),
    vencidas_total: entero(raw?.vencidas_total),
    resumenes_viejos: entero(raw?.resumenes_viejos),
    dias: entero(raw?.dias) || 30,
    sugeridas: lista(raw?.sugeridas),
  }
}

async function call(path: string, body?: unknown, method: 'GET' | 'POST' = body === undefined ? 'GET' : 'POST'): Promise<any> {
  const res = await pedir(path, { method, body: body === undefined ? undefined : JSON.stringify(body) }, { fallo: 'No pude ordenar la memoria' })
  return res.json()
}

const enviar = (path: string, body: unknown = {}) => call(path, body, 'POST')

export const httpEngramOrdenApi: EngramOrdenApi = {
  panorama: async () => normalizePanorama(await call('/api/memoria/engram')),
  buscar: async (q) => lista((await call(`/api/memoria/engram/buscar?q=${encodeURIComponent(q)}`))?.items),
  fijar: async (id, fijar) => void (await enviar(`/api/memoria/engram/${id}/fijar`, { fijar })),
  revisada: async (id) => void (await enviar(`/api/memoria/engram/${id}/revisada`)),
  descartar: async (id) => void (await enviar(`/api/memoria/engram/${id}/descartar`)),
  archivar: async (dias) => {
    const r = await enviar('/api/memoria/engram/archivar', { dias })
    return { archivados: entero(r?.archivados), respaldo: str(r?.respaldo, 200) || null }
  },
  parecidas: async () => {
    const r = await enviar('/api/memoria/engram/parecidas')
    const grupos = Array.isArray(r?.grupos)
      ? r.grupos
          .map((g: any) => ({ tema: str(g?.tema, 120), items: lista(g?.items) }))
          .filter((g: GrupoParecidas) => g.tema && g.items.length >= 2)
      : []
    return { grupos, nota: str(r?.nota, 200) }
  },
  borrador: async (ids) => {
    const r = await enviar('/api/memoria/engram/borrador', { ids })
    const b = { titulo: str(r?.titulo, 300), contenido: str(r?.contenido, 20000), tipo: str(r?.tipo, 40), fingerprint: str(r?.fingerprint, 200), nota: str(r?.nota, 200) }
    if (!b.titulo || !b.contenido || !b.fingerprint) throw new ApiError(502, 'Claude no armó un texto que se pueda usar')
    return b
  },
  juntar: async (ids, b) => {
    const { nota: _nota, ...cuerpo } = b
    const r = await enviar('/api/memoria/engram/juntar', { ids, ...cuerpo })
    const id = r?.id
    if (typeof id !== 'number') throw new ApiError(502, 'Engram no confirmó la memoria nueva')
    return id
  },
}
