import { coincideCtrlOCmd } from './teclas'
import type { Workspace } from '../api/types'
import { t as tr } from '../i18n'
import { CLAVES, guardarTexto, leerTexto } from './storage'

export type CarpetaItem = { ruta: string; real?: string; nombre: string; repo?: boolean; copia?: boolean }

export type GrupoItem = { id: string; nombre: string; carpeta: string | null }

export type TipoNueva = 'shell' | 'claude'

export type NuevaTerminalBody = {
  carpeta: string
  tipo: TipoNueva
  id: string
  nombre?: string
  grupo?: string
}

const GRUPO_RE = /^g\d{1,6}$/

const CONTROL = /[\x00-\x1f\x7f-\x9f\u2028\u2029]/

export function filtrarCarpetas(carpetas: CarpetaItem[], q: string): CarpetaItem[] {
  const needle = q.trim().toLowerCase()
  if (!needle) return carpetas
  return carpetas.filter((c) => c.nombre.toLowerCase().includes(needle) || c.ruta.toLowerCase().includes(needle))
}

export function validarNombreNueva(raw: string): string {
  const t = raw.trim()
  if (!t) return ''
  if (t.length > 60) return tr('hojas.nuevaLib.max60')
  if (CONTROL.test(t)) return tr('hojas.nuevaLib.caracteres')
  return ''
}

export function placeholderNombre(c: CarpetaItem | null): string {
  return c?.nombre ?? ''
}

export function carpetaSugerida(grupoId: string | null, grupos: GrupoItem[], carpetas: CarpetaItem[]): CarpetaItem | null {
  if (!grupoId) return null
  const g = grupos.find((x) => x.id === grupoId)
  if (!g?.carpeta) return null
  return carpetas.find((c) => c.ruta === g.carpeta) ?? null
}

export function armarCuerpoNueva(
  carpeta: CarpetaItem,
  tipo: TipoNueva,
  nombre: string,
  id: string,
  grupo: string | null,
): NuevaTerminalBody {
  const body: NuevaTerminalBody = { carpeta: carpeta.ruta, tipo, id }
  const t = nombre.trim()
  if (t) body.nombre = t
  if (grupo && GRUPO_RE.test(grupo)) body.grupo = grupo
  return body
}

export function idOperacionNueva(): string {
  const base = crypto.randomUUID().replace(/-/g, '')
  return `nt${base}`.slice(0, 32)
}

export type ModoNueva = 'terminal' | 'tarea'

export type NuevaTareaBody = {
  id: string
  repo: string
  tarea: string
  nombre?: string
  rama?: string
  ticket?: string
  grupo?: string
  base?: 'defecto' | 'mi_rama'
  base_pane?: string
}

export type SesionRepo = { pane_id: string; nombre: string }

/** Sesiones de Claude abiertas en el repo o en una copia suya (`<repo>-algo`); el servidor vuelve a validar. */
export function sesionesDelRepo(workspaces: Workspace[] | undefined, repo: string): SesionRepo[] {
  const r = repo.replace(/\/+$/, '')
  if (!r) return []
  const sirve = (cwd: string) => cwd === r || cwd.startsWith(`${r}/`) || cwd.startsWith(`${r}-`)
  return (workspaces ?? [])
    .flatMap((w) => w.tabs.flatMap((t) => t.agents))
    .filter((a) => a.kind === 'claude' && a.pane_id && a.cwd && sirve(a.cwd))
    .map((a) => ({ pane_id: a.pane_id, nombre: a.title.trim() || a.pane_id }))
}

export const MAX_TAREA = 4000
// Con ticket, el back antepone ~280 caracteres de instrucciones (nueva_tarea.mensaje_ticket) dentro del mismo tope.
export const MAX_NOTA_TICKET = 3700

export const TICKET_RE = /^[A-Z][A-Z0-9]{1,9}-[1-9][0-9]{0,5}$/
const RAMA_RE = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,79}$/

const leer = (key: string): string => leerTexto(key) ?? ''
const guardar = (key: string, valor: string): void => void guardarTexto(key, valor)

export function leerModo(): ModoNueva {
  return leer(CLAVES.nuevaModo) === 'tarea' ? 'tarea' : 'terminal'
}

export function guardarModo(modo: ModoNueva): void {
  guardar(CLAVES.nuevaModo, modo)
}

export function leerUltimoRepo(): string {
  return leer(CLAVES.nuevaRepo)
}

export function guardarUltimoRepo(ruta: string): void {
  guardar(CLAVES.nuevaRepo, ruta)
}

export function soloRepos(carpetas: CarpetaItem[]): CarpetaItem[] {
  return carpetas.filter((c) => c.repo === true && c.copia !== true)
}

export function separarCopias(carpetas: CarpetaItem[]): { propias: CarpetaItem[]; copias: CarpetaItem[] } {
  return { propias: carpetas.filter((c) => c.copia !== true), copias: carpetas.filter((c) => c.copia === true) }
}

export function repoInicial(repos: CarpetaItem[], ultimo: string, grupoCarpeta: string | null): CarpetaItem | null {
  const por = (ruta: string | null) => (ruta ? repos.find((r) => r.ruta === ruta) : undefined)
  return por(grupoCarpeta) ?? por(ultimo) ?? repos[0] ?? null
}

export function validarTicket(raw: string): string {
  const t = raw.trim()
  if (!t) return ''
  return TICKET_RE.test(t.toUpperCase()) ? '' : tr('hojas.nuevaLib.ticket')
}

export function ramaDeTicket(raw: string): string {
  const t = raw.trim().toUpperCase()
  return t && TICKET_RE.test(t) ? `feature/${t}` : ''
}

export function validarTarea(raw: string, ticket = ''): string {
  const t = raw.trim()
  if (!t && !ramaDeTicket(ticket)) return tr('hojas.nuevaLib.queHacer')
  const tope = ramaDeTicket(ticket) ? MAX_NOTA_TICKET : MAX_TAREA
  if (t.length > tope) return tr('hojas.nuevaLib.max', { n: tope })
  return ''
}

export function validarRamaNueva(raw: string): string {
  const t = raw.trim()
  if (!t) return ''
  const malo =
    !RAMA_RE.test(t) || t.includes('..') || t.includes('//') || t.endsWith('/') || t.endsWith('.') || t.split('/').some((p) => p.startsWith('.') || p.endsWith('.lock'))
  return malo ? tr('hojas.nuevaLib.rama') : ''
}

export function armarCuerpoTarea(repo: CarpetaItem, tarea: string, nombre: string, rama: string, id: string, ticket = '', grupo = '', basePane = ''): NuevaTareaBody {
  const body: NuevaTareaBody = { id, repo: repo.ruta, tarea: tarea.trim() }
  if (grupo) body.grupo = grupo
  if (nombre.trim()) body.nombre = nombre.trim()
  if (basePane) {
    body.base = 'mi_rama'
    body.base_pane = basePane
  } else if (ticket.trim()) body.ticket = ticket.trim().toUpperCase()
  else if (rama.trim()) body.rama = rama.trim()
  return body
}

export function esAtajoEnviar(e: { key: string; ctrlKey: boolean; metaKey: boolean; altKey?: boolean; shiftKey?: boolean }, combo: string = 'mod+enter'): boolean {
  return coincideCtrlOCmd(e, combo)
}
