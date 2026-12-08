import { t } from '../i18n'

export interface Atajo {
  /** Si se puede cambiar: el id con el que se guarda (ver lib/teclas.ts). */
  id?: string
  teclas: string[]
  /** Otra forma de hacer lo mismo. */
  tambien?: string[]
  /** Ctrl en Windows y Linux, ⌘ en Mac. */
  mod?: boolean
  /** Identificador estable del grupo (el texto visible sale de `grupo`). */
  gid: string
  que: string
  donde: string
  grupo: string
}

type Base = Pick<Atajo, 'id' | 'teclas' | 'tambien' | 'mod'>

/** Los textos son getters: se resuelven al leerlos, así siguen el idioma activo. */
const fila = (gid: string, donde: string, clave: string, base: Base): Atajo => ({
  ...base,
  gid,
  get grupo() {
    return t(`secciones.atajos.donde.${gid}`)
  },
  get que() {
    return t(`secciones.atajos.que.${clave}`)
  },
  get donde() {
    return t(`secciones.atajos.donde.${donde}`)
  },
})

export const ATAJOS: Atajo[] = [
  fila('toda', 'toda', 'buscador', { id: 'buscador', teclas: ['Ctrl', 'K'], mod: true }),
  fila('toda', 'todaTeclado', 'sesionN', { teclas: ['Alt', '1', '–', '9'] }),
  fila('toda', 'todaTeclado', 'tarjetaN', { teclas: ['Alt', 'Shift', '1', '–', '9'] }),
  fila('toda', 'todaTeclado', 'proximaEspera', { id: 'proxima-espera', teclas: ['Alt', '0'] }),
  fila('toda', 'toda', 'esc', { teclas: ['Esc'] }),
  fila('toda', 'buscador', 'moverResultados', { teclas: ['↑'], tambien: ['↓'] }),
  fila('toda', 'buscador', 'abrirResultado', { teclas: ['Enter'] }),
  fila('toda', 'buscador', 'grupoSiguiente', { teclas: ['Tab'] }),
  fila('escribir', 'escribirTeclado', 'mandar', { teclas: ['Enter'] }),
  fila('escribir', 'escribir', 'saltoLinea', { teclas: ['Shift', 'Enter'] }),
  fila('escribir', 'escribir', 'dictar', { id: 'dictar', teclas: ['Ctrl', 'Shift', 'Espacio'], mod: true }),
  fila('escribir', 'dictando', 'cancelarDictado', { teclas: ['Esc'] }),
  fila('pregunta', 'pregunta', 'confirmar', { teclas: ['Enter'] }),
  fila('pregunta', 'pregunta', 'anterior', { teclas: ['←'], tambien: ['Retroceso'] }),
  fila('pregunta', 'pregunta', 'siguiente', { teclas: ['→'] }),
  fila('pregunta', 'pregunta', 'opcion', { teclas: ['1', '–', '6'] }),
  fila('pregunta', 'pregunta', 'minimizar', { id: 'minimizar-preguntas', teclas: ['M'] }),
  fila('pregunta', 'pregunta', 'cerrarPreguntas', { teclas: ['Esc'] }),
  fila('cambios', 'cambios', 'cambioSiguiente', { teclas: ['J'], tambien: ['↓'] }),
  fila('cambios', 'cambios', 'cambioAnterior', { teclas: ['K'], tambien: ['↑'] }),
  fila('cambios', 'comentar', 'comentar', { id: 'comentar', teclas: ['Ctrl', 'Enter'], mod: true }),
  fila('terminal', 'terminal', 'crearTerminal', { id: 'crear-terminal', teclas: ['Ctrl', 'Enter'], mod: true }),
  fila('biblioteca', 'biblioteca', 'buscar', { teclas: ['/'] }),
  fila('biblioteca', 'biblioteca', 'mover', { teclas: ['J'], tambien: ['↓'] }),
  fila('biblioteca', 'biblioteca', 'abrirArchivo', { teclas: ['Enter'] }),
  fila('biblioteca', 'biblioteca', 'vistaRapida', { teclas: ['Espacio'] }),
  fila('biblioteca', 'biblioteca', 'archivoSig', { teclas: ['['], tambien: [']'] }),
  fila('biblioteca', 'biblioteca', 'pantallaCompleta', { teclas: ['F'] }),
  fila('biblioteca', 'biblioteca', 'grillaLista', { teclas: ['G'] }),
  fila('biblioteca', 'biblioteca', 'filtrarTipo', { teclas: ['1', '–', '9'] }),
  fila('biblioteca', 'biblioteca', 'abrirClaudeAi', { teclas: ['O'] }),
  fila('biblioteca', 'biblioteca', 'irSesion', { teclas: ['S'] }),
  fila('biblioteca', 'biblioteca', 'copiarRuta', { teclas: ['C'] }),
  fila('biblioteca', 'biblioteca', 'recargar', { teclas: ['R'] }),
  fila('biblioteca', 'biblioteca', 'quitar', { teclas: ['Supr'] }),
  fila('biblioteca', 'biblioteca', 'verTeclas', { teclas: ['?'] }),
  fila('diagrama', 'diagrama', 'diagPantalla', { teclas: ['F'] }),
  fila('diagrama', 'diagramaFull', 'zoom', { teclas: ['+'], tambien: ['-'] }),
  fila('diagrama', 'diagrama', 'elemento', { teclas: ['←'], tambien: ['→'] }),
]

export function gruposDeAtajos(lista: Atajo[] = ATAJOS): { grupo: string; items: Atajo[] }[] {
  const out: { gid: string; grupo: string; items: Atajo[] }[] = []
  for (const a of lista) {
    const g = out.find((x) => x.gid === a.gid)
    if (g) g.items.push(a)
    else
      out.push({
        gid: a.gid,
        get grupo() {
          return a.grupo
        },
        items: [a],
      })
  }
  return out
}
