import { describe, expect, it } from 'vitest'
import { COMANDO_LIMITES } from './comando'
import { ESTADO_CHARS } from './estado'
import { FORMULARIO_LIMITES } from './formulario'
import { PLAN_LIMITES } from './plan'
import { MAX_DETALLE, MAX_LABEL, MAX_OPCIONES, MAX_PREGUNTA } from './opciones'
import { PRUEBAS_LIMITES } from './pruebas'
import { KANBAN_LIMITES } from './kanban'
import { TIMELINE_LIMITES } from './timeline'
import { GRAFICO_LIMITES, TIPOS_GRAFICO } from './grafico'
import { ESTADOS_HITO } from './timeline'
import limites from '../../../backend/orquestador/bloques_limites.json?raw'

/** Contrato con el backend: backend/orquestador/bloques_limites.json se genera de bloques.LIMITES. */
const back = JSON.parse(limites)

describe('límites de bloques: el front coincide con el backend', () => {
  it('estado', () => {
    expect(ESTADO_CHARS).toBe(back.estado.chars)
  })
  it('opciones', () => {
    expect({ max_opciones: MAX_OPCIONES, label: MAX_LABEL, detalle: MAX_DETALLE, pregunta: MAX_PREGUNTA }).toEqual(back.opciones)
  })
  it('pruebas', () => {
    const { resultados, ...numeros } = back.pruebas
    expect(PRUEBAS_LIMITES).toEqual(numeros)
    expect(resultados).toEqual(['ok', 'falla', 'omitida'])
  })
  it('comando', () => {
    expect(COMANDO_LIMITES.comando).toBe(back.comando.largo)
  })
  it('formulario', () => {
    const { campos, opciones, titulo, pregunta } = FORMULARIO_LIMITES
    expect({ campos, opciones, titulo, pregunta }).toEqual(back.formulario)
  })
  it('plan', () => {
    const { pasos, texto, titulo } = PLAN_LIMITES
    expect({ pasos, texto, titulo }).toEqual(back.plan)
  })
  it('kanban', () => {
    expect(KANBAN_LIMITES).toEqual(back.kanban)
  })
  it('timeline', () => {
    const { estados, ...numeros } = back.timeline
    expect(TIMELINE_LIMITES).toEqual(numeros)
    expect(ESTADOS_HITO).toEqual(estados)
  })
  it('grafico', () => {
    const { tipos, ...numeros } = back.grafico
    expect(GRAFICO_LIMITES).toEqual(numeros)
    expect(TIPOS_GRAFICO).toEqual(tipos)
  })
})
// Diagrama: el front (diagrama.ts LIM/MAX_CONEXIONES) y el back (bloques.LIMITES) tienen límites distintos
// (título 100 vs 120, conexiones 80 vs 400); es una diferencia previa que hay que decidir, ver la memoria pendientes-de-docs-borrados.
