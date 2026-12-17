import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { SesionNotch } from '../lib/notchCeldas'

const estado = vi.hoisted(() => ({ sesiones: null as unknown as import('vue').Ref<SesionNotch[]> }))

vi.mock('./notchEstado', async () => {
  const { ref: r } = await import('vue')
  estado.sesiones = r<SesionNotch[]>([])
  return { sesiones: estado.sesiones }
})

const ses = (pane: string, over: Partial<SesionNotch> = {}): SesionNotch => ({
  pane_id: pane,
  session_id: 's-' + pane,
  titulo: 'T ' + pane,
  donde: pane,
  workspace: 'Acme',
  pestana: '1',
  madre: null,
  estado: 'trabajando',
  motivo: null,
  preguntas: 0,
  desdeMs: null,
  linea: '',
  paso: null,
  hizo: '',
  subagentes: 0,
  last_activity: '2026-12-15T10:00:00Z',
  hue: 0,
  traba: false,
  ...over,
})

describe('estado del enjambre', () => {
  beforeEach(() => {
    vi.resetModules()
    vi.useFakeTimers()
  })
  afterEach(() => vi.useRealTimers())

  const cargar = async (s: SesionNotch[]) => {
    // El mock de notchEstado sobrevive a resetModules: se vacía para que cada test arranque sin lugares.
    if (estado.sesiones) estado.sesiones.value = []
    const m = await import('./notchEnjambre')
    estado.sesiones.value = s
    await nextTick()
    return m
  }

  it('asigna lugares estables y arma las abejas', async () => {
    const m = await cargar([ses('a'), ses('b')])
    expect(m.abejas.value.map((x) => [x.lugar, x.pane_id])).toEqual([
      [0, 'a'],
      [1, 'b'],
    ])
    estado.sesiones.value = [ses('b'), ses('c')]
    await nextTick()
    expect(m.abejas.value.map((x) => [x.lugar, x.pane_id])).toEqual([
      [0, 'c'],
      [1, 'b'],
    ])
  })

  it('una te toca trabada sale urgente; sin traba no', async () => {
    const m = await cargar([ses('a', { estado: 'te-toca', desdeMs: 900, traba: true }), ses('b', { estado: 'te-toca', desdeMs: 300 })])
    expect(Object.fromEntries(m.abejas.value.map((x) => [x.pane_id, x.urgente]))).toEqual({ a: true, b: false })
    expect(m.urgente.value).toBe(true)
  })
})
