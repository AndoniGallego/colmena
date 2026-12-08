import { t } from '../i18n'
import type { UsoLimite } from './usoClaude'

export interface UsoPlan {
  fiveHour: UsoLimite | null
  sevenDay: UsoLimite | null
  actualizado: string | null
  edadS: number | null
}
export type NivelPlan = 'ok' | 'atento' | 'alto'

const VIEJO_S = 30 * 60

export const nivel = (pct: number): NivelPlan => (pct >= 90 ? 'alto' : pct >= 70 ? 'atento' : 'ok')

/** «2 h 10 min», «3 d 4 h»; vacío si ya pasó o la fecha no sirve. */
export function faltaPara(resetsAt: string | null, ahora: number): string {
  const fin = resetsAt ? Date.parse(resetsAt) : NaN
  if (Number.isNaN(fin) || fin <= ahora) return ''
  const min = Math.floor((fin - ahora) / 60_000)
  if (min < 1) return t('secciones.plan.menosDeMin')
  const d = Math.floor(min / 1440)
  const h = Math.floor((min % 1440) / 60)
  const m = min % 60
  if (d > 0) return h ? t('secciones.plan.dh', { d, h }) : t('secciones.plan.d', { d })
  if (h > 0) return m ? t('secciones.plan.hm', { h, m }) : t('secciones.plan.h', { h })
  return t('secciones.plan.m', { m })
}

export interface VentanaPlan {
  key: '5h' | '7d'
  corto: string
  titulo: string
  lim: UsoLimite
}

export function ventanas(plan: UsoPlan): VentanaPlan[] {
  return [
    plan.fiveHour && { key: '5h' as const, corto: t('secciones.plan.corto5h'), titulo: t('secciones.uso.ultimas5h'), lim: plan.fiveHour },
    plan.sevenDay && { key: '7d' as const, corto: t('secciones.plan.cortoSem'), titulo: t('secciones.uso.semana'), lim: plan.sevenDay },
  ].filter((v): v is VentanaPlan => !!v)
}

export function textoCorto(plan: UsoPlan): string {
  return ventanas(plan)
    .map((v) => `${v.corto} ${v.lim.vencido ? t('secciones.plan.renovado') : `${Math.round(v.lim.pct)}%`}`)
    .join(' · ')
}

export function viejo(plan: UsoPlan, ahora: number): boolean {
  const act = plan.actualizado ? Date.parse(plan.actualizado) : NaN
  if (!Number.isNaN(act)) return (ahora - act) / 1000 > VIEJO_S
  return plan.edadS !== null && plan.edadS > VIEJO_S
}

export function ariaPlan(plan: UsoPlan): string {
  const partes = ventanas(plan).map((v) => {
    const pct = v.lim.vencido ? t('secciones.plan.renovado') : `${Math.round(v.lim.pct)}%`
    return v.key === '5h' ? t('secciones.plan.de5h', { pct }) : t('secciones.plan.semanal', { pct })
  })
  return t('secciones.plan.aria', { partes: partes.join(', ') })
}

/** Hora local corta de un instante ISO («lun 14:05»); vacío si no sirve. */
export function horaLocal(iso: string | null): string {
  const f = iso ? new Date(iso) : null
  if (!f || Number.isNaN(f.getTime())) return ''
  const dias = ['dom', 'lun', 'mar', 'mie', 'jue', 'vie', 'sab']
  return `${t(`secciones.dia.${dias[f.getDay()]}`)} ${String(f.getHours()).padStart(2, '0')}:${String(f.getMinutes()).padStart(2, '0')}`
}
