import { t } from '../i18n'
import { pad2 } from './formato'

const lista = (clave: string) => t(`horas.fecha.${clave}`).split(',')

export const ymd = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
export const hoyLocal = (now = Date.now()) => ymd(new Date(now))

function parse(fecha: string): Date {
  const [y, m, d] = fecha.split('-').map(Number)
  return new Date(y, m - 1, d, 12)
}

export function shiftFecha(fecha: string, days: number): string {
  const d = parse(fecha)
  d.setDate(d.getDate() + days)
  return ymd(d)
}

export const daysBetween = (a: string, b: string) => Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000)

/** "Domingo 1 de noviembre" a partir de YYYY-MM-DD. */
export function diaLargo(fecha: string): string {
  const d = parse(fecha)
  const dia = lista('diasLargos')[d.getDay()]
  return t('horas.fecha.largo', { dia: `${dia[0].toUpperCase()}${dia.slice(1)}`, n: d.getDate(), mes: lista('meses')[d.getMonth()] })
}

export function mondayOf(fecha: string): string {
  const d = parse(fecha)
  return shiftFecha(fecha, -((d.getDay() + 6) % 7))
}

export const diaCorto = (fecha: string) => lista('diasCortos')[parse(fecha).getDay()]
export const diaDelMes = (fecha: string) => parse(fecha).getDate()
export const mesCorto = (fecha: string) => lista('meses')[parse(fecha).getMonth()].slice(0, 3)
