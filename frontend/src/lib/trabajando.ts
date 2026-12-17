import { t } from '../i18n'
import { toolLine, type IndexedItem } from './transcript'

const dos = (n: number) => String(n).padStart(2, '0')

/** Reloj del turno en curso: "1:42", y "1:02:05" pasada la hora. */
export function relojTrabajo(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return h ? `${h}:${dos(m)}:${dos(s % 60)}` : `${m}:${dos(s % 60)}`
}

/** Lo que queda quieto al terminar: "Trabajó 2 m 14 s". */
export function trabajoTerminado(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const partes = h
    ? [t('chat.turno.h', { n: h }), m ? t('chat.turno.m', { n: m }) : '']
    : [m ? t('chat.turno.m', { n: m }) : '', s % 60 || !m ? t('chat.turno.s', { n: s % 60 }) : '']
  return t('chat.turno.trabajo', { d: partes.filter(Boolean).join(' ') })
}

/** La herramienta que está corriendo: solo si lo último del hilo es una. */
export function herramientaEnCurso(items: IndexedItem[]): string {
  const ultimo = items[items.length - 1]
  if (ultimo?.kind !== 'tool') return ''
  const l = toolLine(ultimo.name, ultimo.summary)
  return [l.verb, l.target].filter(Boolean).join(' ')
}

/**
 * Cuándo empezó el turno: lo más nuevo entre el inicio que da el servidor (último mensaje de rol usuario, también los
 * automáticos que el chat no muestra), el último mensaje de Ando del hilo y el que acaba de mandar y aún no volvió del servidor.
 */
export function inicioDelTurno(items: IndexedItem[], turnoTs = '', enviadoTs = '', retomadoMs: number | null = null): number | null {
  // `retomadoMs`: cuándo siguió tras un permiso o una respuesta; la espera a Ando no cuenta como trabajo.
  const candidatos = [Date.parse(turnoTs), Date.parse(enviadoTs), retomadoMs ?? Number.NaN]
  for (let i = items.length - 1; i >= 0; i--) {
    if (items[i].kind !== 'user') continue
    candidatos.push(Date.parse(items[i].ts))
    break
  }
  const validos = candidatos.filter((n) => !Number.isNaN(n))
  return validos.length ? Math.max(...validos) : null
}
