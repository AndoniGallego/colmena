
export const lugares = (n: number) => `Buscó en ${n} ${n === 1 ? 'lugar' : 'lugares'}`

const mb = (n: number) => `${n < 10 ? n.toFixed(1).replace('.', ',') : Math.round(n)} MB`

/** "93 sesiones · 24 MB · actualizado hace 2 min" */
export function resumenIndice(e: { indexados: number; tamano_mb: number; ultima_actualizacion: string | null; actualizando: boolean }, hace: string): string {
  if (e.actualizando && !e.indexados) return 'Armando el índice…'
  if (!e.indexados) return 'Todavía no hay nada indexado'
  const partes = [`${e.indexados} ${e.indexados === 1 ? 'sesión' : 'sesiones'}`, mb(e.tamano_mb)]
  if (e.actualizando) partes.push('actualizando…')
  else if (hace) partes.push(`actualizado ${hace}`)
  return partes.join(' · ')
}
