import type { ConsumoApp, ConsumoRegresion, ConsumoVentana } from '../api/types'
import { t } from '../i18n'
import type { AvisoNotch } from './notchAvisos'

const MAX_TEXTO = 120
// eslint-disable-next-line no-control-regex
const INVISIBLES = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]+/g
let contador = 0

/**
 * Convierte el texto que manda la app de Windows tras actualizarse en un aviso del notch.
 * El texto viene de afuera de la página: se limpia y se recorta antes de mostrarlo.
 */
export function avisoAppActualizada(payload: unknown): AvisoNotch | null {
  if (typeof payload !== 'string') return null
  const texto = payload.replace(INVISIBLES, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_TEXTO).trim()
  if (!texto) return null
  // El título termina en " terminó": el notch lo recorta y deja la etiqueta "Terminó" al lado.
  return { id: --contador, kind: 'done', titulo: `${texto} terminó`, cuerpo: '', session_id: '' }
}

const porCiento = (pm: number): string => {
  const v = Math.round(pm) / 10
  return Number.isInteger(v) ? String(v) : String(v).replace('.', ',')
}

export function textoConsumo(c: Pick<ConsumoApp, 'cpu_pm' | 'ram_mb'> | null): string {
  if (!c) return t('secciones.rendimiento.sinDatos')
  return t('secciones.rendimiento.consumo', { cpu: porCiento(c.cpu_pm), ram: c.ram_mb })
}

export function textoVentana(v: ConsumoVentana | null): string {
  if (!v) return t('secciones.rendimiento.seArma')
  return t('secciones.rendimiento.ventana', { cpu: porCiento(v.cpu_pm_mediana), ram: v.ram_mb_mediana, cpuMax: porCiento(v.cpu_pm_max), ramMax: v.ram_mb_max })
}

export function textoRegresion(r: ConsumoRegresion): string {
  const ram = r.metrica === 'ram_mb'
  const fmt = (n: number) => (ram ? `${n} MB` : `${porCiento(n)} %`)
  return t('secciones.rendimiento.regresion', { version: r.version, que: ram ? t('secciones.rendimiento.memoria') : t('secciones.rendimiento.procesador'), anterior: r.anterior, ahora: fmt(r.ahora), antes: fmt(r.antes) })
}
