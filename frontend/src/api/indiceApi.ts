import { pedir } from './cliente'

/** Commitear desde Colmena: índice, preparar/sacar por archivo o por parte (hunk), mensaje y commit. Nunca push. */

export type Lado = 'staged' | 'unstaged' | 'nuevos'

export interface ArchivoIndice {
  path: string
  estado: string
  adds: number
  dels: number
  binario: boolean
  /** Enlace o submódulo: Colmena lo muestra pero no lo toca. */
  solo_lectura: boolean
}

export interface EstadoIndice {
  repo: boolean
  aviso: string
  rama: string
  head: string
  protegida: boolean
  /** Por qué no se puede commitear ahora ('' si se puede). */
  bloqueo: string
  en_curso: string
  firma: string
  staged: ArchivoIndice[]
  unstaged: ArchivoIndice[]
  nuevos: ArchivoIndice[]
  tiene_precommit: boolean
}

export interface Hunk {
  id: string
  encabezado: string
  lineas: string[]
  adds: number
  dels: number
}

export interface ArchivoHunks {
  path: string
  lado: Lado
  por_hunk: boolean
  nuevo: boolean
  binario: boolean
  solo_lectura: boolean
  truncado: boolean
  hunks: Hunk[]
}

export interface ItemIndice {
  path: string
  hunks?: string[]
}

export interface ResultadoCommit {
  sha: string
  titulo: string
  rama: string
}

const str = (v: unknown, max = 1000) => (typeof v === 'string' ? v.slice(0, max) : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0)
const lista = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter((x): x is Record<string, unknown> => !!x && typeof x === 'object') : []

const archivo = (a: Record<string, unknown>): ArchivoIndice => ({
  path: str(a.path), estado: str(a.estado, 4), adds: num(a.adds), dels: num(a.dels),
  binario: a.binario === true, solo_lectura: a.solo_lectura === true,
})
const archivos = (v: unknown) => lista(v).map(archivo).filter((a) => a.path)

export function normalizeIndice(raw: unknown): EstadoIndice {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return {
    repo: r.repo === true,
    aviso: str(r.aviso, 300),
    rama: str(r.rama, 200),
    head: str(r.head, 40),
    protegida: r.protegida === true,
    bloqueo: str(r.bloqueo, 300),
    en_curso: str(r.en_curso, 60),
    firma: str(r.firma, 200),
    staged: archivos(r.staged),
    unstaged: archivos(r.unstaged),
    nuevos: archivos(r.nuevos),
    tiene_precommit: r.tiene_precommit === true,
  }
}

function normalizeArchivo(raw: unknown): ArchivoHunks {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const lado = r.lado === 'staged' || r.lado === 'nuevos' ? r.lado : 'unstaged'
  const hunks = lista(r.hunks)
    .filter((h) => typeof h.encabezado === 'string')
    .map((h) => ({
      id: str(h.id, 12), encabezado: str(h.encabezado, 300),
      lineas: Array.isArray(h.lineas) ? h.lineas.filter((l): l is string => typeof l === 'string') : [],
      adds: num(h.adds), dels: num(h.dels),
    }))
  return {
    path: str(r.path), lado, por_hunk: r.por_hunk === true, nuevo: r.nuevo === true, binario: r.binario === true,
    solo_lectura: r.solo_lectura === true, truncado: r.truncado === true, hunks,
  }
}

const ruta = (sid: string, resto: string) => `/api/sesiones/${encodeURIComponent(sid)}/cambios${resto}`
const post = (body: unknown): RequestInit => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const leer = async (r: Response) => (await r.json()) as unknown

export async function getIndice(sid: string): Promise<EstadoIndice> {
  return normalizeIndice(await leer(await pedir(ruta(sid, '/indice'), {}, { fallo: 'No pude leer qué está preparado' })))
}

export async function getIndiceArchivo(sid: string, path: string, lado: Lado): Promise<ArchivoHunks> {
  const q = new URLSearchParams({ path, lado }).toString()
  return normalizeArchivo(await leer(await pedir(ruta(sid, `/indice/archivo?${q}`), {}, { fallo: 'No pude leer el archivo' })))
}

export async function preparar(sid: string, firma: string, items: ItemIndice[]): Promise<void> {
  await pedir(ruta(sid, '/stage'), post({ firma, items }), { fallo: 'No pude preparar' })
}

export async function sacar(sid: string, firma: string, items: ItemIndice[]): Promise<void> {
  await pedir(ruta(sid, '/unstage'), post({ firma, items }), { fallo: 'No pude sacarlo de lo preparado' })
}

export async function commitear(sid: string, firma: string, mensaje: string, confirmoRama?: string): Promise<ResultadoCommit> {
  const body = { firma, mensaje, ...(confirmoRama ? { confirmo_rama: confirmoRama } : {}) }
  const r = (await leer(await pedir(ruta(sid, '/commit'), post(body), { fallo: 'No pude commitear' }))) as Record<string, unknown> | null
  return { sha: str(r?.sha, 64), titulo: str(r?.titulo, 300), rama: str(r?.rama, 200) }
}

export interface EntradaPapelera {
  id: string
  /** Segundos desde epoch, como lo guarda el servidor. */
  ts: number
  rama: string
  sid: string
  rutas: string[]
  items: ItemPapelera[]
  bytes: number
}

export function normalizePapelera(raw: unknown): EntradaPapelera[] {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  return lista(r.entradas)
    .map((e) => ({
      id: str(e.id, 40), ts: typeof e.ts === 'number' && Number.isFinite(e.ts) ? e.ts : 0, rama: str(e.rama, 200),
      sid: str(e.sid, 100),
      rutas: Array.isArray(e.rutas) ? e.rutas.filter((x): x is string => typeof x === 'string').map((x) => x.slice(0, 1000)) : [],
      items: lista(e.items).map((i) => ({ path: str(i.path), hunks: typeof i.hunks === 'number' ? num(i.hunks) : null, nuevo: i.nuevo === true })),
      bytes: num(e.bytes),
    }))
    .filter((e) => /^\d{10}-[0-9a-f]{12}$/.test(e.id))
}

/** Descarta lo sin preparar: el servidor lo guarda antes en la papelera y devuelve su id para Deshacer. */
export async function descartar(sid: string, firma: string, items: ItemIndice[]): Promise<string> {
  const r = (await leer(await pedir(ruta(sid, '/descartar'), post({ firma, items }), { fallo: 'No pude descartar' }))) as Record<string, unknown> | null
  return str(r?.papelera_id, 40)
}

export async function getPapelera(sid: string): Promise<EntradaPapelera[]> {
  return normalizePapelera(await leer(await pedir(ruta(sid, '/papelera'), {}, { fallo: 'No pude leer la papelera' })))
}

export async function restaurar(sid: string, id: string): Promise<void> {
  await pedir(ruta(sid, `/papelera/${encodeURIComponent(id)}/restaurar`), post({}), { fallo: 'No pude devolverlo' })
}

export async function getMensaje(sid: string): Promise<{ borrador: string; propuesta: string }> {
  const r = (await leer(await pedir(ruta(sid, '/mensaje'), {}, { fallo: 'No pude leer el mensaje' }))) as Record<string, unknown> | null
  return { borrador: str(r?.borrador, 6000), propuesta: str(r?.propuesta, 2000) }
}

export async function pedirMensaje(sid: string, id: string): Promise<void> {
  await pedir(ruta(sid, '/mensaje/pedir'), post({ id }), { fallo: 'No pude pedírselo a la sesión' })
}

export interface ItemPapelera {
  path: string
  hunks: number | null
  nuevo: boolean
}
