import { sesionDePane } from '../lib/terminales'
import { boardState } from './app'
import { openSessionChat } from './session'
import { openTerminal, soltarTerminal } from './terminales'

/** Un pane con una sesión de Claude abre su conversación; uno sin agente, el visor de terminal. */
export function irAPane(paneId: string): void {
  const sid = sesionDePane(boardState.value.board, paneId)
  if (sid) openSessionChat(sid)
  else openTerminal(paneId)
}

/** El visor estaba abierto sobre una sesión de Claude: deja su lugar a la conversación sin apilar historial. */
export function pasarASesion(sessionId: string): void {
  const conEntrada = soltarTerminal()
  openSessionChat(sessionId, { reemplazar: true, conEntrada })
}
