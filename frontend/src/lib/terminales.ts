import { t } from '../i18n'
import { textosVivos } from './textosVivos'
import { ApiError, type Board, type Tab, type Terminal, type TerminalPreview, type Workspace } from '../api/types'

export interface TerminalRef {
  ws: Workspace
  tab: Tab
  terminal: Terminal
}

export function findTerminal(board: Board | null, paneId: string | null): TerminalRef | null {
  if (!paneId || !board) return null
  for (const ws of board.workspaces)
    for (const tab of ws.tabs) {
      const terminal = (tab.terminales ?? []).find((t) => t.pane_id === paneId)
      if (terminal) return { ws, tab, terminal }
    }
  return null
}

/** La sesión de Claude que vive en ese pane: se abre como conversación, nunca en el visor de terminal. */
export function sesionDePane(board: Board | null, paneId: string | null): string | null {
  if (!paneId || !board) return null
  for (const ws of board.workspaces)
    for (const tab of ws.tabs) {
      const agent = tab.agents.find((a) => a.pane_id === paneId)
      if (agent) return agent.session_id || null
    }
  return null
}

export const ESTADO_LABEL: Record<string, string> = textosVivos(['prompt', 'corriendo', 'desconocido'], (k) => t(`compartido.terminales.estado.${k}`))

export function terminalTitle(term: Terminal): string {
  return term.titulo || term.proceso || t('terminales.terminal')
}

const RULES: Array<[RegExp, string]> = [
  [/escritura apagada/, 'escrituraApagada'],
  [/sesión de agente/, 'sesionAgente'],
  [/panel del orquestador/, 'panelColmena'],
  [/ubicar su pestaña/, 'cambio'],
  [/ya se hizo/, 'yaSeHizo'],
  [/workspace protegido/, 'protegido'],
  [/la terminal cambió/, 'cambio'],
  [/se movió o cambió de carpeta/, 'seMovio'],
  [/quedó sola en su pestaña/, 'quedoSola'],
  [/la terminal ya no está/, 'yaNoEsta'],
  [/programa corriendo/, 'programaCorriendo'],
  [/la línea cambió|confirmación venció/, 'lineaCambio'],
]

/** Frases fijas del servidor traducidas a un mensaje corto; lo que no se reconoce no se muestra tal cual. */
export function terminalError(e: unknown): string {
  const m = (k: string, p?: Record<string, unknown>) => t(`compartido.terminales.error.${k}`, p ?? {})
  if (!(e instanceof ApiError)) return m('sinServidor')
  // Un pedido descartado lo dice aunque venga con 502/500: el motivo importa más que el código.
  const es = e.original
  if (/otra terminal/.test(es)) return m('otraTerminal')
  if (/descarté el pedido/.test(es)) return m('descarte')
  if (e.status === 401 && /abrí la escritura/.test(es)) return m('escrituraCerrada')
  if (e.status === 429) return e.retryAfter ? m('demasiadasEn', { s: e.retryAfter }) : m('demasiadas')
  if (e.status === 502) return m('noRespondieron')
  if (e.status === 401) return m('sesionVencio')
  for (const [re, key] of RULES) if (re.test(es)) return m(key)
  return e.status >= 500 ? m('servidor') : m('noSePudo')
}

/** Aviso de la hoja cuando cerrar se lleva más que la terminal. */
export function notaCierre(p: Pick<TerminalPreview, 'cierra' | 'tab' | 'workspace'>): string {
  if (p.cierra === 'pestana') return t(p.tab ? 'compartido.terminales.nota.pestanaNombre' : 'compartido.terminales.nota.pestana', { nombre: p.tab ?? '' })
  if (p.cierra === 'espacio') return t(p.workspace ? 'compartido.terminales.nota.espacioNombre' : 'compartido.terminales.nota.espacio', { nombre: p.workspace ?? '' })
  return ''
}

export type AccionKind = 'ctrl-c' | 'repetir' | 'comando' | 'cerrar'

export const MAX_COMANDO = 500
// Igual que el servidor: control, formato (bidi, ancho cero), sustitutos sueltos, uso privado, sin asignar,
// separadores de línea/párrafo, espacios que no son el común y rellenos que no se ven.
const PROHIBIDO = '[\\p{Cc}\\p{Cf}\\p{Cs}\\p{Co}\\p{Cn}\\p{Zl}\\p{Zp}\\u115F\\u1160\\u3164\\uFFA0\\u2800]|(?! )\\p{Zs}'
const INVISIBLE = new RegExp(PROHIBIDO, 'u')
const INVISIBLE_ALL = new RegExp(PROHIBIDO, 'gu')

/** Réplica de la validación del servidor para avisar antes de abrir el PIN; el servidor decide. */
export function validarComando(raw: string): string | null {
  const text = raw.normalize('NFC')
  if (!text) return t('compartido.terminales.comando.vacio')
  if (text.length > MAX_COMANDO) return t('compartido.terminales.comando.largo', { max: MAX_COMANDO })
  if (INVISIBLE.test(text)) return t('compartido.terminales.comando.prohibido')
  if (text !== text.trim() || !text.trim()) return t('compartido.terminales.comando.espacios')
  if (text.startsWith('-')) return t('compartido.terminales.comando.guion')
  // Con `\` al final el Enter agrega una línea en vez de mandar el comando.
  if (text.endsWith('\\')) return t('compartido.terminales.comando.barra')
  return null
}

/** Los invisibles se muestran como ⟨U+XXXX⟩ para que lo que se ve sea lo que va. */
export function verInvisibles(text: string): string {
  return text.replace(INVISIBLE_ALL, (c) => `⟨U+${c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}⟩`)
}

export const HISTORIAL_MAX = 30
const SECRETISH = /(password|passwd|pwd\s*[=:]|token|secret|api[_-]?key|authorization|bearer)|:\/\/[^/\s:@]+:[^@\s]+@|\bAKIA[0-9A-Z]{16}|\b(ghp_|github_pat_|glpat-|sk-)/i

/** Historial local: lo más nuevo primero, sin repetidos y sin comandos que parezcan llevar un secreto. */
export function addHistorial(list: string[], cmd: string): string[] {
  if (SECRETISH.test(cmd)) return list
  return [cmd, ...list.filter((c) => c !== cmd)].slice(0, HISTORIAL_MAX)
}
