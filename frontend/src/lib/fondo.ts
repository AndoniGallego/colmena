import type { FondoTarea } from '../api/types'
import { t as tr } from '../i18n'

const ROTULO_CLAVE: Record<FondoTarea['tipo'], string> = {
  cursor: 'cursor',
  agente: 'agente',
  comando: 'comando',
  workflow: 'workflow',
}

export function rotuloTarea(t: FondoTarea): string {
  return `${tr(`compartido.fondo.rotulo.${ROTULO_CLAVE[t.tipo] ?? 'tarea'}`)} · ${t.texto}`
}

export interface MetaCtx { pide: boolean; pill: boolean; doing: boolean; mr: boolean; otroKind: boolean; abejas: boolean; traba?: boolean }

export function mostrarMeta(c: MetaCtx): boolean {
  return c.pide || c.pill || c.doing || c.mr || c.otroKind || c.abejas || !!c.traba
}
