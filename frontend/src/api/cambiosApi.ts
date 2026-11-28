import { pedir } from './cliente'

export interface CambioArchivo {
  path: string
  estado: string
  adds: number
  dels: number
  binario: boolean
  generado: boolean
  viejo: string
  submodulo: string
}

export interface CambioCommit {
  sha: string
  titulo: string
}

export interface BaseCandidata {
  nombre: string
  ref: string
  propios: number
}

export interface Cambios {
  repo: boolean
  rama: string
  head: string
  base: string
  /** true si la base la eligió el servidor (no hay una manual guardada ni pedida). */
  base_auto: boolean
  /** Nombre de la base automática (la más cercana), aunque haya una manual; '' si no hay candidatas. */
  base_automatica: string
  base_candidatas: BaseCandidata[]
  alcance: string
  commits: CambioCommit[]
  commits_total: number
  sin_guardar: number
  archivos: CambioArchivo[]
  archivos_total: number
  sin_seguimiento_total: number
  firma: string
  aviso: string
}

export interface ArchivoDiff {
  path: string
  diff: string
  truncado: boolean
  head: string
}

/** Qué pedir: `base` vacía o ausente deja que el servidor elija (la guardada o la automática). */
export interface Consulta {
  refrescar?: boolean
  alcance?: string
  base?: string
}

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
const lista = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => x && typeof x === 'object') : [])

export function normalizeCambios(raw: unknown): Cambios {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const commits = lista(r.commits)
    .map((c) => ({ sha: str(c.sha, 40), titulo: str(c.titulo, 300) }))
    .filter((c) => c.sha)
  const archivos = lista(r.archivos)
    .map((a) => ({
      path: str(a.path, 1000),
      estado: str(a.estado, 1) || 'M',
      adds: num(a.adds),
      dels: num(a.dels),
      binario: a.binario === true,
      generado: a.generado === true,
      viejo: str(a.viejo, 1000),
      submodulo: str(a.submodulo, 200),
    }))
    .filter((a) => a.path)
  const base_candidatas = lista(r.base_candidatas)
    .map((c) => ({ nombre: str(c.nombre, 200), ref: str(c.ref, 300), propios: num(c.propios) }))
    .filter((c) => c.nombre)
  return {
    repo: r.repo === true,
    rama: str(r.rama, 200),
    head: str(r.head, 40),
    base: str(r.base, 200),
    base_auto: r.base_auto !== false,
    base_automatica: str(r.base_automatica, 200),
    base_candidatas,
    alcance: str(r.alcance, 60) || 'todo',
    commits,
    commits_total: Math.max(num(r.commits_total), commits.length),
    sin_guardar: num(r.sin_guardar),
    archivos,
    archivos_total: Math.max(num(r.archivos_total), archivos.length),
    sin_seguimiento_total: num(r.sin_seguimiento_total),
    firma: str(r.firma, 200),
    aviso: str(r.aviso, 300),
  }
}

function query(q: Consulta, extra: Record<string, string> = {}): string {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(extra)) if (k === 'path') p.set(k, v)
  if (q.refrescar) p.set('refrescar', '1')
  if (q.alcance && q.alcance !== 'todo') p.set('alcance', q.alcance)
  if (q.base) p.set('base', q.base)
  for (const [k, v] of Object.entries(extra)) if (k !== 'path') p.set(k, v)
  const s = p.toString()
  return s ? `?${s}` : ''
}

const ruta = (sid: string, resto = '') => `/api/sesiones/${encodeURIComponent(sid)}/cambios${resto}`
const json = (method: string, body: unknown): RequestInit => ({
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
})

export async function getCambios(sid: string, q: Consulta = {}): Promise<Cambios> {
  return normalizeCambios(await (await pedir(ruta(sid) + query(q), {}, { fallo: 'No pude leer los cambios' })).json())
}

export async function getArchivo(sid: string, path: string, q: Consulta = {}): Promise<ArchivoDiff> {
  const r = (await (await pedir(ruta(sid, '/archivo') + query({ ...q, refrescar: false }, { path }), {}, { fallo: 'No pude leer el diff' })).json()) as Record<string, unknown>
  return { path: str(r.path, 1000), diff: typeof r.diff === 'string' ? r.diff : '', truncado: r.truncado === true, head: str(r.head, 40) }
}

export async function getFirma(sid: string, q: Consulta = {}): Promise<string> {
  const r = (await (await pedir(ruta(sid) + query({ ...q, refrescar: false }, { solo_firma: '1' }), {}, { fallo: 'No pude leer los cambios' })).json()) as Record<string, unknown>
  return str(r.firma, 200)
}

export async function putBase(sid: string, base: string | null): Promise<void> {
  await pedir(ruta(sid, '/base'), json('PUT', { base }), { fallo: 'No pude cambiar la base' })
}

export interface PendientesServidor {
  comentarios: unknown[]
  op: string
}

export async function getPendientes(sid: string): Promise<PendientesServidor> {
  const r = (await (await pedir(ruta(sid, '/pendientes'), {}, { fallo: 'No pude leer los comentarios pendientes' })).json()) as Record<string, unknown>
  return { comentarios: Array.isArray(r.comentarios) ? r.comentarios : [], op: str(r.op, 64) }
}

/** Guarda uniendo con lo del servidor; devuelve la lista unida. */
export async function putPendientes(sid: string, comentarios: unknown[], op: string): Promise<PendientesServidor | undefined> {
  const r = (await (await pedir(ruta(sid, '/pendientes'), json('PUT', { comentarios, op }), { fallo: 'No pude guardar los comentarios' })).json()) as Record<string, unknown> | null
  if (!r || !Array.isArray(r.comentarios)) return undefined
  return { comentarios: r.comentarios, op: str(r.op, 64) }
}
