/** Acciones globales de la app de Windows; los ids son los de la PC (`Accion::clave`), no los atajos web. */
export const ACCIONES_PC = ['notas', 'notch', 'colmena', 'guia'] as const
export type AccionPc = (typeof ACCIONES_PC)[number]

export interface TeclaEvento {
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
  metaKey: boolean
  code: string
}

const MODIFICADOR = /^(Control|Alt|Shift|Meta|OS)(Left|Right)?$/

/** Port de `nombre_tecla` (nucleo/src/atajo_teclas.rs): la tecla en formato Windows o null si no se admite. */
function nombreTecla(code: string): string | null {
  const l = /^Key([A-Z])$/.exec(code)
  if (l) return l[1]
  const d = /^Digit([0-9])$/.exec(code)
  if (d) return d[1]
  if (/^F([1-9]|1[0-2])$/.test(code)) return code
  return ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(code) ? code : null
}

const RESERVADAS = new Set(['alt+F4', 'alt+Tab', 'alt+Space', 'ctrl+Escape', 'ctrl+shift+Escape', 'ctrl+alt+Delete'])

/**
 * Port de `armar_atajo`: la combinación en formato Windows (`Ctrl+Alt+K`), `null` si la tecla es un modificador
 * (se sigue esperando) y `'invalido'` si la PC la rechazaría. La PC revalida igual: esto solo ahorra el viaje.
 */
export function armarAtajoWindows(e: TeclaEvento): string | 'invalido' | null {
  if (MODIFICADOR.test(e.code)) return null
  if (e.metaKey) return 'invalido'
  const mods = [e.ctrlKey && 'ctrl', e.altKey && 'alt', e.shiftKey && 'shift'].filter(Boolean) as string[]
  if (RESERVADAS.has([...mods, e.code].join('+'))) return 'invalido'
  const tecla = nombreTecla(e.code)
  if (!tecla) return 'invalido'
  const esF = /^F\d/.test(e.code)
  if (mods.length < (esF ? 1 : 2)) return 'invalido'
  if (e.ctrlKey && e.altKey && (e.code === 'KeyQ' || e.code === 'KeyE' || e.code.startsWith('Digit'))) return 'invalido'
  const nombres: Record<string, string> = { ctrl: 'Ctrl', alt: 'Alt', shift: 'Shift' }
  return [...mods.map((m) => nombres[m]), tecla].join('+')
}

const LETRAS = Array.from({ length: 26 }, (_, i) => `Key${String.fromCharCode(65 + i)}`)
const DIGITOS = Array.from({ length: 10 }, (_, i) => `Digit${i}`)
const FUNCION = Array.from({ length: 12 }, (_, i) => `F${i + 1}`)
/** Las teclas que acepta `armarAtajoWindows`, para elegirlas en pantalla sin teclado físico. */
export const TECLAS_ELEGIBLES: readonly string[] = [...LETRAS, ...DIGITOS, ...FUNCION, 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']

/** Lo mismo que la captura, con los modificadores y la tecla elegidos a mano. */
export function armarAtajoElegido(mods: { ctrl: boolean; alt: boolean; shift: boolean }, code: string): string | 'invalido' {
  if (!TECLAS_ELEGIBLES.includes(code)) return 'invalido'
  return armarAtajoWindows({ ctrlKey: mods.ctrl, altKey: mods.alt, shiftKey: mods.shift, metaKey: false, code }) ?? 'invalido'
}
