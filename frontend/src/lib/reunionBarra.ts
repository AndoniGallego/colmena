import { t } from '../i18n'

/** Cuentas puras de la barra de la ventana "Reunión": tiempo, horas, achicar y confirmar Terminar. */

/** Alto de la barra (px CSS). Fuente única: el CSS de la barra lo toma de acá por variable. */
export const ALTO_BARRA = 44
/** Alto de la línea con la última nota cuando la ventana está achicada. */
export const ALTO_LINEA_CORTA = 34
/** Ventana achicada: barra + una línea + el borde de 1 px arriba y abajo. */
export const ALTO_ACHICADO = ALTO_BARRA + ALTO_LINEA_CORTA + 2
/** Cuánto dura armado el "¿Terminar?" antes de volver solo. */
export const CONFIRMAR_MS = 3000

const dos = (n: number) => String(n).padStart(2, '0')

/** Tiempo desde `inicioS` (epoch en segundos) hasta `ahoraMs`: "12:34" o "1:02:03"; `null` sin inicio. */
export function transcurrido(inicioS: number | null, ahoraMs: number): string | null {
  if (inicioS === null) return null
  const s = Math.max(0, Math.floor(ahoraMs / 1000 - inicioS))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const seg = s % 60
  return h > 0 ? `${h}:${dos(m)}:${dos(seg)}` : `${m}:${dos(seg)}`
}

/** "09:05" en la hora local, desde un epoch en segundos. */
export function horaCorta(ts: number): string {
  const d = new Date(ts * 1000)
  return `${dos(d.getHours())}:${dos(d.getMinutes())}`
}

/** La app nueva (con el comando `reunion_achicar`) abre la ventana con `achica=1`. */
export const ventanaAchica = (search: string) => new URLSearchParams(search).get('achica') === '1'

/** Terminar pide un segundo toque; con la reunión llena (ya destacado) termina de una. */
export function pasoTerminar(confirmando: boolean, llena: boolean): { confirmando: boolean; terminar: boolean } {
  if (confirmando || llena) return { confirmando: false, terminar: true }
  return { confirmando: true, terminar: false }
}

export interface AlertasReunion {
  estado: string
  sinSubtitulos: boolean
  sinTexto: boolean
  copiloto: string
}

/** Achicada, la línea corta muestra la alerta que haya en vez de la última nota; `null` si no hay ninguna. */
export function avisoAchicada(a: AlertasReunion): string | null {
  if (a.estado === 'llena') return t('notch.reunion.alertaCorta.llena')
  if (a.estado === 'sin_pc') return t('notch.reunion.alertaCorta.sinPc')
  if (a.sinSubtitulos) return t('notch.reunion.alertaCorta.sinSubtitulos')
  if (a.copiloto === 'sin_copiloto') return t('notch.reunion.alertaCorta.sinCopiloto')
  if (a.sinTexto) return t('notch.reunion.alertaCorta.sinTexto')
  return null
}
