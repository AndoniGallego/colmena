export type ModoNotch = 'cerrado' | 'panel' | 'aviso' | 'reunion'

export const UMBRAL_ARRASTRE = 5

export function superaUmbral(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > UMBRAL_ARRASTRE
}

export const ANCHO_PANEL = 440
export const ANCHO_AVISO = 390
/** Mitad del alto cerrado (cara de 42 + 1 px de borde por lado): el notch cerrado es un círculo exacto. */
export const RADIO_CERRADO = 22
export const RADIO_ABIERTO = 29
export const CASCADA_S = 0.05
/** Tope del delay total de la cascada al abrir (retardo inicial + escalonado): que no se sienta lenta. */
export const TOPE_CASCADA_S = 0.35

export function morph(soft: boolean): { duration: number; ease: string } {
  return soft ? { duration: 0, ease: 'none' } : { duration: 0.6, ease: 'expo.out' }
}

/** Borde de la pastilla (1 px por lado): con border-box, entra en el ancho y en el alto. */
const BORDE = 2

/** Alto de la pastilla cerrada para una cara de `caraH`: suma el borde igual que el ancho. */
export function altoCerrado(caraH: number): number {
  return caraH + BORDE
}

export function anchoPara(modo: ModoNotch, cara: number, pantalla: number): number {
  if (modo === 'cerrado') return cara + BORDE
  const max = pantalla - 24
  if (modo === 'panel' || modo === 'reunion') return Math.min(ANCHO_PANEL, max)
  return Math.min(ANCHO_AVISO, max)
}

/** Ancho de pastilla para el tamaño de ventana (siempre el modo abierto más ancho). */
export function anchoVentanaFijo(pantalla: number): number {
  return Math.max(anchoPara('panel', 0, pantalla), anchoPara('aviso', 0, pantalla))
}

export function altoMax(pantallaAlto: number): number {
  return pantallaAlto - 70
}

/** Mantiene el cuerpo en DOM mientras la pastilla achica al cerrar. */
export function cuerpoVisible(modo: ModoNotch, cerrando: boolean): boolean {
  return modo !== 'cerrado' || cerrando
}

/** Evita que la cara cambie de estilo hasta terminar el cierre. */
export function pillAbierto(modo: ModoNotch, cerrando: boolean): boolean {
  return modo !== 'cerrado' || cerrando
}

export type TamanoVentana = { ancho: number; alto: number }

/** Pedido a puente().tamano cuando solo cambia foco (mismo tamaño de ventana). */
export function tamanoAlCambiarFoco(
  ultimo: TamanoVentana | null,
  foco: boolean,
): (TamanoVentana & { foco: boolean }) | null {
  if (!ultimo) return null
  return { ancho: ultimo.ancho, alto: ultimo.alto, foco }
}
