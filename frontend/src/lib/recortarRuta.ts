/** Recorta por el medio con `…/` y deja entero el último segmento; sin barras no toca el texto. */
export function recortarRuta(ruta: string, max: number): string {
  const t = ruta.trim().replace(/\/+$/, '')
  if (t.length <= max || !t.includes('/')) return t
  const partes = t.split('/')
  const ultimo = partes.pop() ?? ''
  const cupo = max - ultimo.length - 2
  let cabeza = ''
  for (const p of partes) {
    const cand = `${cabeza}${p}/`
    if (cand.length > cupo) break
    cabeza = cand
  }
  return `${cabeza}…/${ultimo}`
}
