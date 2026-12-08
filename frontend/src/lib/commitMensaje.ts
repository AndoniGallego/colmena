import { t } from '../i18n'

/** Reglas del mensaje de commit del lado del cliente; el servidor vuelve a limpiarlo y validarlo. */
export const MAX_TITULO = 72

const titulo = (m: string) => (m.split('\n', 1)[0] ?? '').trimEnd()

export const largoTitulo = (m: string): number => titulo(m).length

/** '' si se puede commitear; si no, qué falta, en simple. */
export function problemaMensaje(m: string): string {
  if (!m.trim()) return t('cambios.lib.escribi')
  const tit = titulo(m)
  if (!tit.trim()) return t('cambios.lib.primeraLinea')
  if (tit.length > MAX_TITULO) return t('cambios.lib.tituloLargo', { max: MAX_TITULO })
  return ''
}

export const resumenPreparado = (n: number): string => (n ? t('cambios.lib.preparados', { n }, n) : t('cambios.lib.nada'))

export function textoBarra(preparados: number, sinPreparar: number): string {
  const base = resumenPreparado(preparados)
  return sinPreparar ? t('cambios.lib.barra', { base, n: sinPreparar }) : base
}
