export type AccionAbrirReunion = 'vista' | 'mostrar_ventana'

const VIVAS: readonly string[] = ['escuchando', 'pausada', 'sin_pc', 'llena']

/** La reunión sigue viva (escucha, está en pausa o falta guardarla): la sigue la ventana "Reunión". */
export function reunionViva(estado: string): boolean {
  return VIVAS.includes(estado)
}

/** El botón Reunión del panel: con una reunión viva la sigue la ventana "Reunión" (solo en la app de Windows); si no, abre la vista del notch. */
export function accionAlAbrirReunion(o: { estadoReunion: string; enPrograma: boolean }): AccionAbrirReunion {
  return o.enPrograma && reunionViva(o.estadoReunion) ? 'mostrar_ventana' : 'vista'
}

const TIPOS_NUEVAS: readonly string[] = ['pregunta', 'requerimiento']

/** Preguntas y pedidos que llegaron después de guardar la ventana en el notch. */
export function contarNuevas(lineas: readonly { id: string; tipo: string }[], vistas: ReadonlySet<string>): number {
  return lineas.filter((l) => TIPOS_NUEVAS.includes(l.tipo) && !vistas.has(l.id)).length
}

/** El contador late una vez cada vez que sube, salvo con menos movimiento. */
export function debeLatir(antes: number, ahora: number, soft: boolean): boolean {
  return !soft && ahora > antes
}

/** La puerta giratoria del notch: el frente es el botón REUNIÓN por donde entra la abejita; el dorso, la pastilla con el contador. */
export interface Puerta {
  visible: boolean
  cara: 'frente' | 'dorso'
  /** Gira de vuelta para dejar salir la abejita; al terminar de girar se va. */
  sale: boolean
}
/** `llega`: se acerca la abejita; `en_notch`/`fuera`: la app la guardó o la sacó; `tocar`: pastilla o botón del panel; `girada`: terminó de girar. */
export type AccionPuerta = 'llega' | 'en_notch' | 'tocar' | 'girada' | 'fuera'

export const PUERTA_CERRADA: Puerta = { visible: false, cara: 'frente', sale: false }

export function reducirPuerta(p: Puerta, a: AccionPuerta): Puerta {
  switch (a) {
    case 'llega':
      return p.visible ? p : { visible: true, cara: 'frente', sale: false }
    case 'en_notch':
      return { visible: true, cara: 'dorso', sale: false }
    case 'tocar':
      return p.visible && p.cara === 'dorso' && !p.sale ? { visible: true, cara: 'frente', sale: true } : p
    case 'girada':
      return p.sale ? PUERTA_CERRADA : p
    case 'fuera':
      return p.sale ? p : PUERTA_CERRADA
  }
}
