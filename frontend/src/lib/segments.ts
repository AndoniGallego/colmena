import { bloquesDeTarjeta, lenientJson } from './bloques'
import { toDiagrama, type Diagrama } from './diagrama'
import { diagramaLegado, fenceCanonico, LEGACY_FENCE } from './legado'
import { toOpciones, type Opciones } from './opciones'
import { toAvisoRef, type AvisoRef } from './avisoCard'
import { toPreguntaRef, type PreguntaRef } from './preguntaCard'
import { toEstado, type Estado } from './estado'
import { toPruebas, type Pruebas } from './pruebas'
import { toComando, type Comando } from './comando'
import { toFormulario, type Formulario } from './formulario'
import { toPlan, type Plan } from './plan'
import { toKanban, type Kanban } from './kanban'
import { toTimeline, type Timeline } from './timeline'
import { toGrafico, type Grafico } from './grafico'

export type Segment =
  | { type: 'md'; text: string }
  | { type: 'opciones'; data: Opciones }
  | { type: 'diagrama'; data: Diagrama }
  | { type: 'pregunta'; data: PreguntaRef }
  | { type: 'aviso'; data: AvisoRef }
  | { type: 'estado'; data: Estado }
  | { type: 'pruebas'; data: Pruebas }
  | { type: 'comando'; data: Comando }
  | { type: 'formulario'; data: Formulario }
  | { type: 'plan'; data: Plan }
  | { type: 'kanban'; data: Kanban }
  | { type: 'timeline'; data: Timeline }
  | { type: 'grafico'; data: Grafico }
  | { type: 'pending'; kind: string }

type Valor = Opciones | Diagrama | PreguntaRef | AvisoRef | Estado | Pruebas | Comando | Formulario | Plan | Kanban | Timeline | Grafico
const CONVERT: Record<string, (v: unknown) => Valor | null> = {
  opciones: toOpciones,
  diagrama: toDiagrama,
  pregunta: toPreguntaRef,
  aviso: toAvisoRef,
  estado: toEstado,
  pruebas: toPruebas,
  comando: toComando,
  formulario: toFormulario,
  plan: toPlan,
  kanban: toKanban,
  timeline: toTimeline,
  grafico: toGrafico,
  [LEGACY_FENCE]: diagramaLegado,
}

/** Splits a message into markdown and card segments, in order, for any number of ```opciones / ```diagrama blocks. */
export function parseSegments(text: string, streaming = false): Segment[] {
  const out: Segment[] = []
  const md = (s: string) => {
    const t = s.trim()
    if (t) out.push({ type: 'md', text: t })
  }
  let mdStart = 0
  for (const b of bloquesDeTarjeta(text)) {
    const kind = fenceCanonico(b.fuente)
    const push = (value: Valor | null) => {
      if (!value) return false
      md(text.slice(mdStart, b.inicio))
      out.push({ type: kind, data: value } as Segment)
      return true
    }
    if (!b.cerrado && streaming) {
      md(text.slice(mdStart, b.inicio))
      out.push({ type: 'pending', kind })
      return out
    }
    if (push(CONVERT[b.fuente](lenientJson(text.slice(b.cuerpoInicio, b.cuerpoFin))))) {
      if (!b.cerrado) return out
      mdStart = b.fin
    } else if (!b.cerrado) break
  }
  md(text.slice(mdStart))
  return out
}
