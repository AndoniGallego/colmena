import { t } from '../i18n'
import { nombreObrera, type Ia } from './ias'
/** `claude` = la pestaña de Claude; `claude_fondo` = la Obrera Claude; `fondo` = la IA de Ajustes al correr. */
export type Agente = 'claude' | 'cursor' | 'codex' | 'gemini' | 'claude_fondo' | 'fondo'
export type TipoCuando = 'diaria' | 'dias' | 'semanal'

export interface Cuando {
  tipo: TipoCuando
  hora: string
  dias?: number[]
  dia?: number | null
}

export interface FormPrograma {
  nombre: string
  repo: string
  pedido: string
  modo: 'pestana' | 'fondo'
  /** '' = la de Ajustes. */
  fondoIa: '' | Ia
  modelo: string
  tipo: TipoCuando
  hora: string
  dias: number[]
  dia: number
}

export interface CuerpoPrograma {
  nombre: string
  repo: string
  pedido: string
  agente: Agente
  modelo: string
  cuando: Cuando
}

/** El SSE de api/http.ts lo dispara cuando el backend avisa un cambio en las tareas programadas. */
export const EVENTO_PROGRAMADAS = 'orq:programadas'
/** Igual, cuando cambia un trabajador de Cursor (evento SSE `cursor`). */
export const EVENTO_CURSOR = 'orq:cursor'
export const MAX_PEDIDO = 3800
export const MAX_NOMBRE = 60
const DIAS = ['lun', 'mar', 'mie', 'jue', 'vie', 'sab', 'dom']
export const diasCortos = () => DIAS.map((d) => t(`hojas.tareasLib.corto.${d}`))
export const diasLetra = () => DIAS.map((d) => t(`hojas.tareasLib.letra.${d}`))
const diasPlural = () => DIAS.map((d) => t(`hojas.tareasLib.plural.${d}`))
const HORA_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const MODELO_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,79}$/

export function cuandoTexto(c: Cuando): string {
  if (c.tipo === 'diaria') return t('hojas.tareasLib.diaria', { hora: c.hora })
  if (c.tipo === 'semanal') return t('hojas.tareasLib.semanal', { dia: diasPlural()[c.dia ?? 0] ?? '', hora: c.hora })
  const cortos = diasCortos()
  const n = [...(c.dias ?? [])].sort((a, b) => a - b).map((d) => cortos[d] ?? '')
  const union = n.length <= 1 ? (n[0] ?? '') : t('hojas.tareasLib.union', { lista: n.slice(0, -1).join(', '), ultimo: n[n.length - 1] })
  return t('hojas.tareasLib.dias', { dias: union, hora: c.hora })
}

const dos = (n: number) => String(n).padStart(2, '0')

/** `proxima` en epoch (segundos); null = pausada. */
export function proximaTexto(proxima: number | null, ahora: number = Date.now() / 1000): string {
  if (proxima == null) return t('hojas.tareasLib.pausada')
  const d = new Date(proxima * 1000)
  const hoy = new Date(ahora * 1000)
  const hora = `${dos(d.getHours())}:${dos(d.getMinutes())}`
  const dia0 = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const dif = Math.round((dia0(d) - dia0(hoy)) / 86400000)
  if (dif === 0) return t('hojas.tareasLib.hoy', { hora })
  if (dif === 1) return t('hojas.tareasLib.manana', { hora })
  const sem = diasCortos()[(d.getDay() + 6) % 7]
  return `${sem} ${dos(d.getDate())}/${dos(d.getMonth() + 1)} ${hora}`
}

export function formDesdeAgente(agente: Agente): Pick<FormPrograma, 'modo' | 'fondoIa'> {
  if (agente === 'claude') return { modo: 'pestana', fondoIa: '' }
  if (agente === 'fondo') return { modo: 'fondo', fondoIa: '' }
  return { modo: 'fondo', fondoIa: agente === 'claude_fondo' ? 'claude' : agente }
}

export function agenteDeForm(f: FormPrograma): Agente {
  if (f.modo === 'pestana') return 'claude'
  if (f.fondoIa === '') return 'fondo'
  return f.fondoIa === 'claude' ? 'claude_fondo' : f.fondoIa
}

/** La IA que se ve en la tarjeta de la tarea. */
export function etiquetaAgente(agente: Agente): string {
  const { modo, fondoIa } = formDesdeAgente(agente)
  if (modo === 'pestana') return t('hojas.tareaForm.pestana')
  return fondoIa ? nombreObrera(fondoIa) : t('hojas.tareasLib.fondoAjustes')
}

/** La Obrera elegida (no la de Ajustes) que hoy no se puede usar, o ''. */
export function obreraNoDisponible(f: Pick<FormPrograma, 'modo' | 'fondoIa'>, disponibles: Record<string, boolean>): string {
  return f.modo === 'fondo' && f.fondoIa !== '' && disponibles[f.fondoIa] !== true ? nombreObrera(f.fondoIa) : ''
}

export function validarPrograma(f: FormPrograma, disponibles: Record<string, boolean>): string {
  if (!f.nombre.trim()) return t('hojas.tareasLib.sinNombre')
  if (!f.repo) return t('hojas.tareasLib.sinRepo')
  if (!f.pedido.trim()) return t('hojas.tareasLib.sinPedido')
  if (f.pedido.length > MAX_PEDIDO) return t('hojas.tareasLib.pedidoLargo', { max: MAX_PEDIDO })
  if (!HORA_RE.test(f.hora)) return t('hojas.tareasLib.horaInvalida')
  if (f.tipo === 'dias' && f.dias.length === 0) return t('hojas.tareasLib.sinDia')
  if (f.modo === 'fondo') {
    const falta = obreraNoDisponible(f, disponibles)
    if (falta) return t('hojas.tareasLib.sinObrera', { obrera: falta })
    if (f.fondoIa !== '' && f.modelo.trim() && !MODELO_RE.test(f.modelo.trim())) return t('hojas.tareasLib.modeloInvalido')
  }
  return ''
}

export function armarCuerpoPrograma(f: FormPrograma): CuerpoPrograma {
  const cuando: Cuando =
    f.tipo === 'dias' ? { tipo: 'dias', hora: f.hora, dias: [...f.dias].sort((a, b) => a - b) } : f.tipo === 'semanal' ? { tipo: 'semanal', hora: f.hora, dia: f.dia } : { tipo: 'diaria', hora: f.hora }
  return { nombre: f.nombre.trim(), repo: f.repo, pedido: f.pedido.trim(), agente: agenteDeForm(f), modelo: f.modo === 'fondo' && f.fondoIa !== '' ? f.modelo.trim() : '', cuando }
}

export type IconoCorrida = 'check' | 'warn' | 'minus' | 'clock'

export function estadoCorrida(estado: string): { icono: IconoCorrida; etiqueta: string } {
  switch (estado) {
    case 'ok':
      return { icono: 'check', etiqueta: t('hojas.tareasLib.corrio') }
    case 'fallo':
      return { icono: 'warn', etiqueta: t('hojas.tareasLib.fallo') }
    case 'salteada':
      return { icono: 'minus', etiqueta: t('hojas.tareasLib.salteada') }
    case 'en_curso':
      return { icono: 'clock', etiqueta: t('hojas.tareasLib.enCurso') }
    default:
      return { icono: 'minus', etiqueta: estado }
  }
}
