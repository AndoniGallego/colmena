import { t } from '../i18n'

/**
 * Atajos que se pueden cambiar. Combinación: `[mod+][alt+][shift+]tecla`, en minúsculas.
 * `mod` es Ctrl en Windows y Linux, ⌘ en Mac. Debe coincidir con backend/orquestador/atajos.py.
 */
export type Combo = string

export interface AtajoEditable {
  id: string
  que: string
  original: Combo
  /** Dos atajos chocan si tienen la misma combinación y alguno es global o comparten ámbito. */
  ambito: string
  /** Puede ser una tecla sola, sin Ctrl/Alt/Shift. */
  sinModificador?: boolean
}

const editable = (id: string, original: Combo, ambito: string, sinModificador?: boolean): AtajoEditable => ({
  id,
  get que() {
    return t(`compartido.teclas.que.${id}`)
  },
  original,
  ambito,
  ...(sinModificador ? { sinModificador } : {}),
})

export const EDITABLES: AtajoEditable[] = [
  editable('buscador', 'mod+k', 'global'),
  editable('dictar', 'mod+shift+space', 'global'),
  editable('minimizar-preguntas', 'm', 'preguntas', true),
  editable('crear-terminal', 'mod+enter', 'terminal'),
  editable('comentar', 'mod+enter', 'cambios'),
  editable('proxima-espera', 'alt+0', 'global'),
]

export interface TeclaLike {
  key: string
  code?: string
  ctrlKey?: boolean
  metaKey?: boolean
  altKey?: boolean
  shiftKey?: boolean
}

export function esMac(): boolean {
  return typeof navigator !== 'undefined' && /mac|iphone|ipad/i.test(navigator.platform || navigator.userAgent || '')
}

const SOLO_MODIFICADOR = new Set(['control', 'shift', 'alt', 'meta', 'altgraph', 'capslock', 'os'])

function nombreDeTecla(e: TeclaLike): string | null {
  const k = e.key ?? ''
  if (k === ' ' || e.code === 'Space') return 'space'
  if (SOLO_MODIFICADOR.has(k.toLowerCase())) return null
  const bajo = k.toLowerCase()
  if (bajo.length === 1 && /[a-z0-9]/.test(bajo)) return bajo
  const m = /^(?:Key([A-Z])|Digit(\d))$/.exec(e.code ?? '')
  if (m) return (m[1] ?? m[2]).toLowerCase()
  if (!k || k === 'Dead' || k === 'Unidentified') return null
  return bajo
}

/** La combinación del evento, o null si es solo un modificador o usa el modificador ajeno a la plataforma. */
export function armarCombo(e: TeclaLike, mac: boolean = esMac()): Combo | null {
  const tecla = nombreDeTecla(e)
  if (!tecla) return null
  const modPropio = mac ? !!e.metaKey : !!e.ctrlKey
  const modAjeno = mac ? !!e.ctrlKey : !!e.metaKey
  if (modAjeno) return null
  return [modPropio && 'mod', e.altKey && 'alt', e.shiftKey && 'shift', tecla].filter(Boolean).join('+')
}

export function coincide(e: TeclaLike, combo: Combo, mac: boolean = esMac()): boolean {
  const c = armarCombo(e, mac)
  if (c === combo) return true
  // Una tecla sola (como M) se dispara aunque esté el Shift o las mayúsculas.
  return !!c && !combo.includes('+') && c === `shift+${combo}`
}

/** Como `coincide`, pero Ctrl y ⌘ valen igual (para atajos que aceptaban los dos). */
export function coincideCtrlOCmd(e: TeclaLike, combo: Combo): boolean {
  return coincide(e, combo, false) || coincide(e, combo, true)
}


export function partesCombo(combo: Combo, mac: boolean = esMac()): string[] {
  return combo.split('+').map((p) => {
    if (p === 'mod') return mac ? '⌘' : 'Ctrl'
    if (p === 'alt') return mac ? '⌥' : 'Alt'
    if (p === 'shift') return 'Shift'
    return p === 'space' ? t('compartido.teclas.espacio') : p === 'enter' ? 'Enter' : p === 'tab' ? 'Tab' : p.toUpperCase()
  })
}

export function etiquetaCombo(combo: Combo, mac: boolean = esMac()): string {
  return partesCombo(combo, mac).join(mac ? '' : ' ')
}

const RESERVADAS: Record<string, string> = {
  'mod+t': 'nuevaPestana',
  'mod+shift+t': 'reabrir',
  'mod+w': 'cerrarPestana',
  'mod+shift+w': 'cerrarVentana',
  'mod+n': 'nuevaVentana',
  'mod+shift+n': 'ventanaPrivada',
  'mod+l': 'barra',
  'mod+r': 'recargar',
  'mod+shift+r': 'recargar',
  f5: 'recargar',
  'mod+tab': 'cambiar',
  'mod+shift+tab': 'cambiar',
  'alt+f4': 'cerrarVentana',
  'mod+p': 'imprimir',
  'mod+s': 'guardar',
  'mod+q': 'salir',
  'mod+f': 'buscar',
  'mod+d': 'marcador',
  'mod+h': 'historial',
}

/** Texto de error en lenguaje simple, o null si la combinación sirve para ese atajo. */
export function validarCombo(id: string, combo: Combo, efectivos: Record<string, Combo>, mac: boolean = esMac()): string | null {
  const propio = EDITABLES.find((a) => a.id === id)
  if (!propio) return t('compartido.teclas.error.noCambia')
  const reservada = RESERVADAS[combo]
  if (reservada) return t('compartido.teclas.error.reservada', { combo: partesCombo(combo, mac).join('+'), accion: t(`compartido.teclas.reservada.${reservada}`) })
  const partes = combo.split('+')
  const tecla = partes[partes.length - 1]
  const mods = partes.slice(0, -1)
  if (!mods.length && propio.sinModificador && (/^[1-6]$/.test(tecla) || ['enter', 'tab', 'space'].includes(tecla)))
    return t('compartido.teclas.error.preguntas')
  if (!mods.length && !propio.sinModificador) return t('compartido.teclas.error.necesita', { mod: mac ? '⌘' : 'Ctrl' })
  if (mods.length === 1 && mods[0] === 'shift' && tecla.length === 1 && !propio.sinModificador)
    return t('compartido.teclas.error.shiftSolo')
  for (const otro of EDITABLES) {
    if (otro.id === id) continue
    if ((efectivos[otro.id] ?? otro.original) !== combo) continue
    if (otro.ambito === 'global' || propio.ambito === 'global' || otro.ambito === propio.ambito) return t('compartido.teclas.error.yaUsada', { que: otro.que })
  }
  return null
}
