const CASTELLANO = /[¿¡ñáéíóúÁÉÍÓÚÑ]|\b(el|los|las|que|para|con|una|sesión|está|del)\b/i
const INGLES = /\b(the|and|with|you|your|this|is|of)\b/i

export function textosDe(valor: unknown): string[] {
  if (typeof valor === 'string') return [valor]
  if (Array.isArray(valor)) return valor.flatMap(textosDe)
  if (valor && typeof valor === 'object') return Object.values(valor).flatMap(textosDe)
  return []
}

const restos = (textos: string[], patron: RegExp, permitidos: RegExp[]) =>
  textos.filter((t) => patron.test(t) && !permitidos.some((p) => p.test(t)))

export const restosDeCastellano = (textos: string[], permitidos: RegExp[] = []) => restos(textos, CASTELLANO, permitidos)

export const restosDeIngles = (textos: string[], permitidos: RegExp[] = []) => restos(textos, INGLES, permitidos)
