import { ApiError } from './types'
import { pedir } from './cliente'
import { t } from '../i18n'

export type PipeEstado = 'ok' | 'fallo' | 'corriendo' | 'cancelado' | 'manual' | 'sin'

export interface MrPersona {
  username: string
  nombre: string
}

export interface MrPipeline {
  estado: PipeEstado
  id: number
  url: string
}

export type TipoNecesidad = 'pipeline' | 'conflicto' | 'comentario' | 'review' | 'tope'

/** Algo del MR que pide a Ando (o a su sesión): lo calcula el vigía; la clave identifica el evento para descartarlo. */
export interface Necesidad {
  clave: string
  tipo: TipoNecesidad
  texto: string
}

export interface Mr {
  ref: string
  project_id: number
  iid: number
  repo: string
  repo_corto: string
  titulo: string
  rama: string
  target: string
  rol: 'autor' | 'revisor'
  autor: MrPersona
  draft: boolean
  conflictos: boolean
  estado_merge: string
  puede_mergear: boolean
  sha: string
  pipeline: MrPipeline
  aprobaciones: { dadas: number; requeridas: number; faltan: number; por: MrPersona[]; yo: boolean; puedo: boolean }
  reviewers: MrPersona[]
  hilos_sin_resolver: number
  comentarios_nuevos: number
  url: string
  actualizado: string
  creado: string
  pausado: boolean
  /** Cambia cuando hay actividad nueva (sha, notas de otros, reviewers). */
  firma: string
  /** Cuántas de las necesidades todavía no se vieron: es lo que enciende el punto y la campana. */
  sin_ver?: number
  necesita: Necesidad[]
}

export interface MrsListado {
  items: Mr[]
  error: string
  actualizado: number
  refrescando: boolean
  disponible: boolean
  habilitado: boolean
  /** session_id → ref del MR de su rama. */
  sesiones: Record<string, string>
  /** Vigilar pipelines tras el push de una sesión (ajuste). */
  vigilar: boolean
  /** Refs cuyo pipeline Colmena está mirando ahora. */
  vigilados: string[]
}

export interface MrRepo {
  path: string
  proyecto: string
  nombre: string
  rama: string
  ramas: string[]
}

export interface CrearOpciones {
  repos: MrRepo[]
  sugerido: { repo: string; rama: string }
  equipo: MrPersona[]
}

export interface RamaInfo {
  pusheada: boolean
  target: string
  existente: { ref: string; iid: number; url: string } | null
}

export interface NuevoMr {
  repo: string
  rama: string
  target: string
  titulo: string
  descripcion: string
  reviewers: string[]
  session_id?: string | null
}

export interface MrsApi {
  listar(): Promise<MrsListado>
  refrescar(): Promise<MrsListado>
  aprobar(ref: string, aprobar: boolean): Promise<void>
  reintentar(ref: string, cual: { pipeline_id: number }): Promise<void>
  reviewers(ref: string, usernames: string[]): Promise<void>
  draft(ref: string, draft: boolean): Promise<void>
  pausar(ref: string, pausar: boolean): Promise<void>
  vigilar(activo: boolean): Promise<void>
  pedirActualizar(ref: string): Promise<void>
  descartar(ref: string, clave: string): Promise<void>
  /** Ando abrió la vista: lo que hoy piden los MRs queda visto en el servidor. */
  vistos(vistos: Record<string, string[]>): Promise<void>
  abrirSesion(ref: string): Promise<{ pedido: string }>
  mergear(ref: string, pin: string, sha: string): Promise<void>
  cerrar(ref: string, pin: string): Promise<void>
  opciones(sessionId?: string): Promise<CrearOpciones>
  rama(repo: string, rama: string): Promise<RamaInfo>
  redactar(repo: string, rama: string, target: string): Promise<{ titulo: string; descripcion: string; nota: string }>
  crear(body: NuevoMr): Promise<{ ref: string; url: string }>
}

export const REF_RE = /^(\d{1,12}):(\d{1,9})$/

/** `pid:iid` → segmento de URL; nada que no sean dos enteros llega a armar una ruta. */
export function refPath(ref: string): string {
  const m = REF_RE.exec(ref)
  if (!m) throw new ApiError(422, 'MR inválido')
  return `${m[1]}/${m[2]}`
}

const str = (v: unknown, max = 500) => (typeof v === 'string' ? v.slice(0, max) : '')
const int = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 ? (v as number) : 0)
const bool = (v: unknown) => v === true
const gitlabUrl = (v: unknown) => (typeof v === 'string' && v.startsWith('https://gitlab.com/') ? v : '')
const ESTADOS: PipeEstado[] = ['ok', 'fallo', 'corriendo', 'cancelado', 'manual', 'sin']
const estado = (v: unknown): PipeEstado => (ESTADOS.includes(v as PipeEstado) ? (v as PipeEstado) : 'sin')
const persona = (v: any): MrPersona => ({ username: str(v?.username, 80), nombre: str(v?.nombre, 120) })
const lista = (v: unknown): any[] => (Array.isArray(v) ? v : [])

export function normalizeMr(raw: any): Mr | null {
  const ref = str(raw?.ref, 30)
  if (!REF_RE.test(ref)) return null
  const ap = raw?.aprobaciones ?? {}
  const necesita = lista(raw.necesita).map(necesidad).filter((n): n is Necesidad => !!n)
  return {
    ref,
    project_id: int(raw.project_id),
    iid: int(raw.iid),
    repo: str(raw.repo, 300),
    repo_corto: str(raw.repo_corto, 120),
    titulo: str(raw.titulo, 255),
    rama: str(raw.rama, 200),
    target: str(raw.target, 200),
    rol: raw.rol === 'revisor' ? 'revisor' : 'autor',
    autor: persona(raw.autor),
    draft: bool(raw.draft),
    conflictos: bool(raw.conflictos),
    estado_merge: str(raw.estado_merge, 40),
    puede_mergear: bool(raw.puede_mergear),
    sha: /^[0-9a-f]{40}$/.test(str(raw.sha, 40)) ? raw.sha : '',
    pipeline: { estado: estado(raw.pipeline?.estado), id: int(raw.pipeline?.id), url: gitlabUrl(raw.pipeline?.url) },
    aprobaciones: {
      dadas: int(ap.dadas),
      requeridas: int(ap.requeridas),
      faltan: int(ap.faltan),
      por: lista(ap.por).map(persona),
      yo: bool(ap.yo),
      puedo: bool(ap.puedo),
    },
    reviewers: lista(raw.reviewers).map(persona),
    hilos_sin_resolver: int(raw.hilos_sin_resolver),
    comentarios_nuevos: int(raw.comentarios_nuevos),
    url: gitlabUrl(raw.url),
    actualizado: str(raw.actualizado, 40),
    creado: str(raw.creado, 40),
    pausado: bool(raw.pausado),
    firma: str(raw.firma, 400),
    necesita,
    sin_ver: raw.sin_ver === undefined ? necesita.length : Math.min(int(raw.sin_ver), necesita.length),
  }
}

const TIPOS: TipoNecesidad[] = ['pipeline', 'conflicto', 'comentario', 'review', 'tope']
function necesidad(raw: any): Necesidad | null {
  const clave = str(raw?.clave, 200)
  if (!clave || !TIPOS.includes(raw?.tipo)) return null
  return { clave, tipo: raw.tipo, texto: str(raw?.texto, 200) }
}

export function normalizeListado(raw: any): MrsListado {
  const sesiones: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw?.sesiones ?? {})) if (typeof v === 'string' && REF_RE.test(v)) sesiones[k] = v
  return {
    items: lista(raw?.items).map(normalizeMr).filter((m): m is Mr => !!m),
    error: str(raw?.error, 300),
    actualizado: int(raw?.actualizado),
    refrescando: bool(raw?.refrescando),
    disponible: raw?.disponible !== false,
    habilitado: raw?.habilitado !== false,
    sesiones,
    vigilar: raw?.vigilar !== false,
    vigilados: refs(raw?.vigilados),
  }
}

function refs(raw: unknown): string[] {
  return lista(raw).filter((r): r is string => typeof r === 'string' && REF_RE.test(r))
}

async function call(path: string, body?: unknown): Promise<any> {
  const res = await pedir(path, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) }, { fallo: 'GitLab no respondió' })
  return res.json()
}

const q = (params: Record<string, string>) => new URLSearchParams(params).toString()

export const httpMrsApi: MrsApi = {
  listar: async () => normalizeListado(await call('/api/mrs')),
  refrescar: async () => normalizeListado(await call('/api/mrs/refrescar', {})),
  aprobar: async (ref, aprobar) => void (await call(`/api/mrs/${refPath(ref)}/aprobar`, { aprobar })),
  reintentar: async (ref, cual) => void (await call(`/api/mrs/${refPath(ref)}/reintentar`, cual)),
  reviewers: async (ref, reviewers) => void (await call(`/api/mrs/${refPath(ref)}/reviewers`, { reviewers })),
  draft: async (ref, draft) => void (await call(`/api/mrs/${refPath(ref)}/draft`, { draft })),
  pausar: async (ref, pausar) => void (await call(`/api/mrs/${refPath(ref)}/pausa`, { pausar })),
  vigilar: async (activo) => void (await call('/api/mrs/vigilar', { activo })),
  pedirActualizar: async (ref) => void (await call(`/api/mrs/${refPath(ref)}/pedir-actualizar`, {})),
  vistos: async (vistos) => void (await call('/api/mrs/vistos', { vistos })),
  descartar: async (ref, clave) => void (await call(`/api/mrs/${refPath(ref)}/descartar`, { clave })),
  async abrirSesion(ref) {
    const raw = await call(`/api/mrs/${refPath(ref)}/abrir-sesion`, {})
    return { pedido: str(raw?.pedido, 80) }
  },
  mergear: async (ref, pin, sha) => void (await call(`/api/mrs/${refPath(ref)}/mergear`, { pin, sha })),
  cerrar: async (ref, pin) => void (await call(`/api/mrs/${refPath(ref)}/cerrar`, { pin })),
  async opciones(sessionId) {
    const raw = await call(`/api/mrs/crear/opciones${sessionId ? `?${q({ session_id: sessionId })}` : ''}`)
    return {
      repos: lista(raw?.repos).map((r) => ({ path: str(r?.path), proyecto: str(r?.proyecto, 300), nombre: str(r?.nombre, 120), rama: str(r?.rama, 200), ramas: lista(r?.ramas).map((x) => str(x, 200)).filter(Boolean) })).filter((r) => r.path),
      sugerido: { repo: str(raw?.sugerido?.repo), rama: str(raw?.sugerido?.rama, 200) },
      equipo: lista(raw?.equipo).map(persona).filter((p) => p.username),
    }
  },
  async rama(repo, rama) {
    const raw = await call(`/api/mrs/crear/rama?${q({ repo, rama })}`)
    const ex = raw?.existente
    return {
      pusheada: bool(raw?.pusheada),
      target: str(raw?.target, 200),
      existente: ex && REF_RE.test(str(ex.ref, 30)) ? { ref: ex.ref, iid: int(ex.iid), url: gitlabUrl(ex.url) } : null,
    }
  },
  async redactar(repo, rama, target) {
    const raw = await call('/api/mrs/crear/redactar', { repo, rama, target })
    return { titulo: str(raw?.titulo, 255), descripcion: str(raw?.descripcion, 20000), nota: str(raw?.nota, 200) }
  },
  async crear(body) {
    const raw = await call('/api/mrs/crear', body)
    return { ref: REF_RE.test(str(raw?.ref, 30)) ? raw.ref : '', url: gitlabUrl(raw?.url) }
  },
}

export const pipeLabel = (estado: PipeEstado): string => t(`cambios.mrs.pipe.${estado}`)
