import type { Guardado, GuardadoPane, GuardadoTarget } from '../api/types'
import { t } from '../i18n'

const PANE: GuardadoPane['estado'][] = ['guardando', 'listo', 'bloqueado', 'fallo']

export const paneEstadoLabel = (e: GuardadoPane['estado']): string => (PANE.includes(e) ? t(`chat.guardando.pane.${e}`) : e)

const TARGET: GuardadoTarget['estado'][] = ['guardando', 'cerrando', 'cerrado', 'error', 'cancelado']

export const targetEstadoLabel = (e: GuardadoTarget['estado']): string => (TARGET.includes(e) ? t(`chat.guardando.target.${e}`) : e)

/** Lo que la barra de espera le dice al usuario según el estado del lote. */
export function leyenda(g: Guardado): string {
  if (g.terminado) return t('chat.guardando.listo')
  if (g.vencido) return t('chat.guardando.vencido')
  if (g.targets.some((t) => t.panes.some((p) => p.estado === 'bloqueado'))) return t('chat.guardando.bloqueado')
  return t('chat.guardando.pedido')
}

/** Con una sesión esperando respuesta, que falló o con el tiempo vencido el usuario puede cerrar igual o esperar más. */
export const puedeEsperarMas = (g: Guardado): boolean => g.vencido && !g.terminado
