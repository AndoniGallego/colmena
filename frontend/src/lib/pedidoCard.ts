import type { PedidoPermiso } from '../api/types'
import { t } from '../i18n'

function asText(value: unknown): string {
  if (typeof value === 'string') return value
  return JSON.stringify(value, null, 2)
}

function bloqueAntesDespues(antes: unknown, despues: unknown): string {
  return `${t('tarjetas.pedido.antes')}\n${asText(antes)}\n\n${t('tarjetas.pedido.despues')}\n${asText(despues)}`
}

/** Bash, o lo que la política o el clasificador de Colmena ya marcaron: no se acepta con teclado. */
export function permisoRiesgoso(p: Pick<PedidoPermiso, 'herramienta' | 'categoria' | 'regla_politica' | 'motivo_politica'>): boolean {
  return p.herramienta === 'Bash' || p.categoria === 'gris' || p.categoria === 'usuario' || !!p.regla_politica || !!p.motivo_politica
}

export function detalleEntrada(pedido: Pick<PedidoPermiso, 'herramienta' | 'entrada'>): string {
  const { herramienta, entrada } = pedido

  if (entrada.recortada === true) {
    return `${t('tarjetas.pedido.recortada')}\n\n${asText(entrada.texto ?? '')}`
  }

  if (herramienta === 'Edit') {
    const path = entrada.file_path != null ? asText(entrada.file_path) : ''
    const cuerpo = bloqueAntesDespues(entrada.old_string, entrada.new_string)
    return path ? `${path}\n\n${cuerpo}` : cuerpo
  }

  if (herramienta === 'MultiEdit') {
    const path = entrada.file_path != null ? `${asText(entrada.file_path)}\n\n` : ''
    const edits = Array.isArray(entrada.edits) ? entrada.edits : []
    const partes = edits.map((ed, i) => {
      const e = ed && typeof ed === 'object' ? (ed as Record<string, unknown>) : {}
      const head = edits.length > 1 ? `${t('tarjetas.pedido.edicion', { n: i + 1 })}\n` : ''
      return `${head}${bloqueAntesDespues(e.old_string, e.new_string)}`
    })
    return `${path}${partes.join('\n\n')}`.trimEnd()
  }

  if (herramienta === 'Write') {
    const path = entrada.file_path != null ? `${asText(entrada.file_path)}\n\n` : ''
    return `${path}${asText(entrada.content)}`.trimEnd()
  }

  if (herramienta === 'ExitPlanMode') {
    return asText(entrada.plan)
  }

  if (herramienta === 'Bash') {
    const lines: string[] = []
    if (entrada.command != null) lines.push(asText(entrada.command))
    if (entrada.description != null) lines.push(asText(entrada.description))
    if (lines.length) return lines.join('\n\n')
  }

  return JSON.stringify(entrada, null, 2)
}
