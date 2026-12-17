import { t } from '../i18n'
import type { CloseBlocker, ClosePane, ClosePreview, CloseRequest, CloseSession, CloseTipo, Tab, Workspace } from '../api/types'

const SESSION = /^[A-Za-z0-9_-]{8,64}$/

export const closeBody = (r: { id: string; tipo: CloseTipo; targetId: string; huella: string; origen: 'manual' | 'jefe'; destino: string; porQue: string; sinGuardar?: boolean; forzar?: boolean }): CloseRequest => ({
  id: r.id,
  tipo: r.tipo,
  target_id: r.targetId,
  huella: r.huella,
  origen: r.origen,
  destino: r.destino,
  por_que: r.porQue,
  ...(r.sinGuardar ? { sin_guardar: true } : {}),
  ...(r.forzar ? { forzar: true } : {}),
})

/** Row text for the confirmation list: "Claude · Arreglando el login", "Terminal · node". */
export function paneLine(p: ClosePane): { who: string; what: string } {
  if (p.kind) return { who: p.kind === 'claude' ? 'Claude' : p.kind, what: p.titulo || t('compartido.cerrar.sinTitulo') }
  return { who: t('terminales.terminal'), what: p.proceso ?? '' }
}

const quote = (v: string) => `'${v.replace(/'/g, `'\\''`)}'`

const ODD_CHARS = /[\x00-\x1f\x7f-\x9f\u2028\u2029\u200e\u200f\u202a-\u202e\u2066-\u2069]/

/** The folder cannot be pasted into a shell safely, so the UI asks to resume by hand. */
export const unsafeCwd = (s: CloseSession) => ODD_CHARS.test(s.cwd)

/** Shell command to resume a closed Claude session; null when the ids or the folder are not safe to paste. */
export function resumeCommand(s: CloseSession): string | null {
  if (!s.session_id || !SESSION.test(s.session_id) || unsafeCwd(s)) return null
  return `${s.cwd ? `cd -- ${quote(s.cwd)} && ` : ''}claude --resume ${s.session_id}`
}

/** What the server says is about to close, by its own names and id; never what Centinela called it. */
export function targetLine(p: ClosePreview): string {
  const name = p.label || p.target_id
  if (p.tipo === 'workspace') return t('compartido.cerrar.workspace', { nombre: name, id: p.target_id })
  return t('compartido.cerrar.tab', { workspace: p.workspace_label || t('compartido.cerrar.sinNombre'), nombre: name, id: p.target_id })
}

/** True when every blocker is "no sé si está trabajando": the only kind the user may override with "Cerrar igual". */
export const soloUnknown = (bs: CloseBlocker[]): boolean => bs.length > 0 && bs.every((b) => b.status === 'unknown')

/** Sessions that are blocking, with the reason the UI should give for each. */
export function blockerHint(status: string): string {
  if (status === 'working') return t('compartido.cerrar.hint.working')
  if (status === 'fondo') return t('compartido.cerrar.hint.fondo')
  if (status === 'blocked') return t('compartido.cerrar.hint.blocked')
  return t('compartido.cerrar.hint.unknown')
}

/**
 * In a protected workspace only a tab without Claude (marked by the guardian or seen by process) can close, and never
 * the last one (it would take the workspace with it). Just whether to offer the button: the server decides.
 */
export function protectedTabClosable(ws: Workspace, tab: Tab): boolean {
  if (!ws.pinned || ws.tabs.length < 2 || tab.agents.length) return false
  const terms = tab.terminales ?? []
  return terms.length > 0 && !terms.some((t) => t.proceso === 'claude')
}
