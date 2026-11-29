/** Reglas del mensaje de commit del lado del cliente; el servidor vuelve a limpiarlo y validarlo. */
export const MAX_TITULO = 72

const titulo = (m: string) => (m.split('\n', 1)[0] ?? '').trimEnd()

export const largoTitulo = (m: string): number => titulo(m).length

/** '' si se puede commitear; si no, qué falta, en simple. */
export function problemaMensaje(m: string): string {
  if (!m.trim()) return 'Escribí un mensaje para el commit'
  const t = titulo(m)
  if (!t.trim()) return 'La primera línea es el título: no la dejes en blanco'
  if (t.length > MAX_TITULO) return `El título pasa de ${MAX_TITULO} caracteres: acortalo o pasá el resto abajo`
  return ''
}

const archivos = (n: number, adj: string) => (n === 1 ? `1 archivo ${adj}` : `${n} archivos ${adj}s`)

export const resumenPreparado = (n: number): string => (n ? archivos(n, 'preparado') : 'Nada preparado')

export function textoBarra(preparados: number, sinPreparar: number): string {
  const base = resumenPreparado(preparados)
  return sinPreparar ? `${base} · ${sinPreparar} sin preparar` : base
}
