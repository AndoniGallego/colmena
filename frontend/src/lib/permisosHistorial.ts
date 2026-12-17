import type { RegistroPermiso } from '../api/types'
import { t } from '../i18n'

export interface FilaHistorial {
  hora: string
  quien: string
  decision: string
  herramienta: string
  detalle: string
  sesion: string
}

const QUIEN = ['usuario', 'politica', 'centinela', 'colmena']
const DECISION = ['permitir', 'rechazar', 'siempre', 'descartado']

function horaTexto(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const dos = (n: number) => String(n).padStart(2, '0')
  return `${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${dos(d.getHours())}:${dos(d.getMinutes())}`
}

function decisionTexto(it: RegistroPermiso): string {
  if (it.decision && DECISION.includes(it.decision)) return t(`secciones.permisos.decision.${it.decision}`)
  if (it.quien === 'politica' || it.quien === 'centinela') return t('secciones.permisos.decision.aprobado')
  if (it.categoria === 'usuario') return t('secciones.permisos.decision.pregunto')
  return t('secciones.permisos.decision.sin')
}

function detalleTexto(entrada: RegistroPermiso['entrada']): string {
  if (!entrada || typeof entrada !== 'object') return ''
  if (typeof entrada.command === 'string') return entrada.command
  if (typeof entrada.file_path === 'string') return entrada.file_path
  return ''
}

function sesionTexto(it: RegistroPermiso): string {
  if (it.sesion) return it.sesion
  const sid = it.session_id ?? ''
  return sid ? sid.slice(0, 8) : '—'
}

export function filasHistorial(items: RegistroPermiso[]): FilaHistorial[] {
  return items.map((it) => ({
    hora: horaTexto(it.hora),
    quien: (it.quien && QUIEN.includes(it.quien) ? t(`secciones.permisos.quien.${it.quien}`) : '—'),
    decision: decisionTexto(it),
    herramienta: typeof it.herramienta === 'string' ? it.herramienta : '',
    detalle: detalleTexto(it.entrada),
    sesion: sesionTexto(it),
  }))
}
