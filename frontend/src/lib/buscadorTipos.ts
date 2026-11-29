// Tipos del buscador aparte, así comandos.ts los usa sin importar buscador.ts (sin ciclo).
export type GrupoId = 'pendiente' | 'reciente' | 'ir' | 'accion' | 'sesion' | 'tablero' | 'biblioteca' | 'aviso'

export type Seccion = 'board' | 'biblioteca' | 'ajustes' | (string & {})
export type AccionId = 'tema' | (string & {})

/** Todo destino es navegar o abrir algo local: ninguno manda mensajes ni cambia estado remoto. */
export type Destino =
  | { t: 'seccion'; s: Seccion }
  | { t: 'accion'; a: AccionId }
  | { t: 'sesion'; id: string }
  | { t: 'terminal'; id: string }
  | { t: 'pane'; id: string }
  | { t: 'biblioteca'; id: string }
  | { t: 'aviso'; id: number }
  | { t: 'pedido'; id: string }

export type IconoBuscador = 'board' | 'clock' | 'library' | 'chat' | 'grid' | 'sun' | 'sparkle' | 'terminal' | 'pulse' | 'doc' | 'diagrama' | 'image' | 'film' | 'bell' | 'warn' | 'ask' | 'check' | 'calendar'

export interface Entrada {
  id: string
  grupo: GrupoId
  titulo: string
  sub: string
  icono: IconoBuscador
  /** Texto extra que también busca pero no se resalta. */
  claves: string
  destino: Destino
  /** Matiz del ícono (estado de la sesión). */
  tono?: 'working' | 'blocked' | 'done' | 'idle' | 'fondo'
}
