import { localeIntl, t } from '../i18n'

export const lugares = (n: number) => t('secciones.memoria.lugares', { n }, n)

const mb = (n: number) => `${n < 10 ? n.toFixed(1).replace('.', localeIntl() === 'en-US' ? '.' : ',') : Math.round(n)} MB`

/** "93 sesiones · 24 MB · actualizado hace 2 min" */
export function resumenIndice(e: { indexados: number; tamano_mb: number; ultima_actualizacion: string | null; actualizando: boolean }, hace: string): string {
  if (e.actualizando && !e.indexados) return t('secciones.memoria.armando')
  if (!e.indexados) return t('secciones.memoria.nadaIndexado')
  const partes = [t('secciones.memoria.sesiones', { n: e.indexados }, e.indexados), mb(e.tamano_mb)]
  if (e.actualizando) partes.push(t('secciones.memoria.actualizando'))
  else if (hace) partes.push(t('secciones.memoria.actualizado', { hace }))
  return partes.join(' · ')
}
