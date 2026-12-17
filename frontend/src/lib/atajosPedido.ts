import { esAtajoEnviar } from './nuevaTerminal'

export type AtajoPedido = 'aceptar' | null

interface TeclaPedido {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey?: boolean
  shiftKey?: boolean
  isComposing?: boolean
  defaultPrevented?: boolean
  target: EventTarget | null
}

const ESCRIBIENDO = new Set(['TEXTAREA', 'INPUT', 'SELECT'])

function escribiendo(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null
  return !!el && (ESCRIBIENDO.has(el.tagName ?? '') || el.isContentEditable === true)
}

/**
 * Atajo de una tarjeta de pedido con el foco adentro: ⌘/Ctrl+Enter acepta. Rechazar es solo con el botón (irreversible):
 * Esc nunca lo hace y le queda al chat o a la hoja. `aceptarConAtajo` es false en las acciones peligrosas; con el foco en
 * otro botón (p. ej. «Rechazar») tampoco acepta.
 */
export function atajoPedido(e: TeclaPedido, o: { aceptarConAtajo: boolean }): AtajoPedido {
  if (e.defaultPrevented || e.isComposing || escribiendo(e.target)) return null
  if (botonAjeno(e.target)) return null
  return esAtajoEnviar(e) && o.aceptarConAtajo ? 'aceptar' : null
}

function botonAjeno(target: EventTarget | null): boolean {
  const el = target as { tagName?: string; dataset?: Record<string, string | undefined> } | null
  return el?.tagName === 'BUTTON' && el.dataset?.aceptar === undefined
}

/** Solo en PC: con dedo no hay teclado físico que atender ni pistas que mostrar. */
export function hayAtajosPedido(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(hover: hover) and (pointer: fine)').matches
}

export const TECLAS_ACEPTAR = 'Control+Enter Meta+Enter'
