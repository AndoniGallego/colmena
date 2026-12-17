import { describe, expect, it } from 'vitest'
import type { AvisoNotch } from './notchAvisos'
import type { FormaRespuesta } from './notchRespuesta'
import type { SesionNotch } from './notchCeldas'
import {
  accionAResolver,
  claveToast,
  clavesAQuitar,
  debeEscalar,
  ESCALAR_MS,
  leerAccionToast,
  pedidoAbribleDesdeToast,
  recordarLeidos,
  toastDesde,
  type AccionToast,
} from './toastAvisos'

const aviso = (kind: AvisoNotch['kind'], extra: Partial<AvisoNotch> = {}): AvisoNotch => ({
  id: 7,
  kind,
  titulo: 'colmena te pregunta',
  cuerpo: '¿Sigo?',
  session_id: 'abc-1',
  ...extra,
})

const sesion = (extra: Partial<SesionNotch> = {}): SesionNotch => ({
  pane_id: '%1',
  session_id: 'abc-1',
  titulo: 'colmena',
  donde: '',
  workspace: 'Acme',
  pestana: '1',
  madre: null,
  estado: 'te-toca',
  motivo: 'permiso',
  preguntas: 0,
  desdeMs: null,
  linea: '',
  paso: null,
  hizo: '',
  subagentes: 0,
  last_activity: null,
  hue: 0,
  traba: false,
  ...extra,
})

const permiso: FormaRespuesta = { tipo: 'permiso', titulo: 'Bash', detalle: 'rm -rf build', puedePermitir: true, via: 'dialogo' }
const opciones: FormaRespuesta = { tipo: 'opciones', pregunta: '¿Cuál?', opciones: ['A', 'B'], otro: true, via: 'sesion' }

describe('debeEscalar', () => {
  const base = { resuelto: false, leido: false, edadMs: ESCALAR_MS }

  it('escala a los 20 s una pregunta, un permiso o un pedido de pestaña sin atender', () => {
    expect(ESCALAR_MS).toBe(20_000)
    for (const k of ['asks', 'blocked', 'pestana'] as const) expect(debeEscalar(aviso(k), base)).toBe(true)
  })

  it('no escala Terminó, ni antes de tiempo, ni lo resuelto o leído', () => {
    expect(debeEscalar(aviso('done'), base)).toBe(false)
    expect(debeEscalar(aviso('asks'), { ...base, edadMs: ESCALAR_MS - 1 })).toBe(false)
    expect(debeEscalar(aviso('asks'), { ...base, resuelto: true })).toBe(false)
    expect(debeEscalar(aviso('asks'), { ...base, leido: true })).toBe(false)
  })
})

describe('toastDesde', () => {
  it('permiso que se puede aprobar: botón Aprobar con la huella y el comando en el cuerpo', () => {
    const p = toastDesde(aviso('blocked', { titulo: 'colmena espera una aprobación' }), { forma: permiso, huella: 'h1' })
    expect(p).toMatchObject({ aviso_id: 7, kind: 'blocked', sid: 'abc-1', aprobar: true, ref: 'h1' })
    expect(p.cuerpo).toBe('Bash: rm -rf build')
  })

  it('sin huella o sin poder permitir no ofrece aprobar', () => {
    expect(toastDesde(aviso('blocked'), { forma: permiso, huella: null }).aprobar).toBe(false)
    expect(toastDesde(aviso('blocked'), { forma: { ...permiso, puedePermitir: false }, huella: 'h1' }).aprobar).toBe(false)
    expect(toastDesde(aviso('blocked'), { forma: null, huella: 'h1' }).aprobar).toBe(false)
  })

  it('pregunta con opciones: hasta 3 botones y respuesta libre', () => {
    const p = toastDesde(aviso('asks'), { forma: opciones, huella: 'sig1' })
    expect(p).toMatchObject({ opciones: ['A', 'B'], libre: true, ref: 'sig1', cuerpo: '¿Cuál?' })
    const cuatro = toastDesde(aviso('asks'), { forma: { ...opciones, opciones: ['1', '2', '3', '4'] }, huella: 'sig1' })
    expect(cuatro.opciones).toEqual([])
    expect(cuatro.libre).toBe(true)
    const sinOtro = toastDesde(aviso('asks'), { forma: { ...opciones, otro: false, via: 'dialogo' }, huella: 'h' })
    expect(sinOtro.libre).toBe(false)
  })

  it('pregunta sin forma conocida: solo Ver', () => {
    const p = toastDesde(aviso('asks'), { forma: { tipo: 'abrir', motivo: 'x' }, huella: null })
    expect(p).toMatchObject({ opciones: [], libre: false, aprobar: false })
    expect(p.ref).toBeUndefined()
  })

  it('pedido de pestaña: lleva el pedido y Abrir solo si se puede abrir sin la tarjeta', () => {
    const a = aviso('pestana', { pedido: 'p-1', session_id: '' })
    expect(toastDesde(a, { forma: null, huella: null, pedidoAbrible: true })).toMatchObject({ pedido: 'p-1', aprobar: true, sid: '' })
    expect(toastDesde(a, { forma: null, huella: null, pedidoAbrible: false }).aprobar).toBe(false)
    expect(claveToast(a)).toBe('p-1')
    expect(claveToast(aviso('asks'))).toBe('abc-1')
  })
})

describe('pedidoAbribleDesdeToast', () => {
  it('los de Colmena (tarjeta roja) y los cierres no se abren desde el toast', () => {
    expect(pedidoAbribleDesdeToast({ colmena: false })).toBe(true)
    expect(pedidoAbribleDesdeToast({ colmena: true })).toBe(false)
    expect(pedidoAbribleDesdeToast({ cierre: { tipo: 'sesion' } })).toBe(false)
    expect(pedidoAbribleDesdeToast(undefined)).toBe(false)
  })
})

describe('leerAccionToast', () => {
  it('acepta solo acciones conocidas con datos sanos', () => {
    expect(leerAccionToast({ accion: 'aprobar', aviso_id: 3, sid: 'abc-1', ref: 'h', opcion: null, texto: null, pedido: null })).toEqual({
      accion: 'aprobar',
      aviso_id: 3,
      sid: 'abc-1',
      ref: 'h',
    })
    expect(leerAccionToast({ accion: 'borrar', aviso_id: 3 })).toBeNull()
    expect(leerAccionToast({ accion: 'abrir', aviso_id: 3, sid: 'a b' })).toBeNull()
    expect(leerAccionToast(null)).toBeNull()
    expect(leerAccionToast('x')).toBeNull()
  })
})

describe('accionAResolver', () => {
  const acc = (x: Partial<AccionToast>): AccionToast => ({ accion: 'aprobar', aviso_id: 7, sid: 'abc-1', ref: 'h1', ...x })
  const ctx = { sesion: sesion(), forma: permiso, huella: 'h1', pedidoPendiente: false }

  it('aprueba solo si sigue siendo el mismo permiso', () => {
    expect(accionAResolver(acc({}), ctx)).toEqual({ tipo: 'permiso' })
    expect(accionAResolver(acc({}), { ...ctx, huella: 'h2' })).toEqual({ tipo: 'abrir', sid: 'abc-1', vencido: true })
    expect(accionAResolver(acc({}), { ...ctx, sesion: sesion({ estado: 'trabajando' }) })).toEqual({ tipo: 'abrir', sid: 'abc-1', vencido: true })
    expect(accionAResolver(acc({}), { ...ctx, forma: { ...permiso, puedePermitir: false } }).tipo).toBe('abrir')
    expect(accionAResolver(acc({}), { ...ctx, sesion: undefined }).tipo).toBe('abrir')
  })

  it('opción y texto solo con la misma pregunta', () => {
    const c = { ...ctx, sesion: sesion({ motivo: 'pregunta' }), forma: opciones, huella: 'sig1' }
    expect(accionAResolver(acc({ accion: 'opcion', ref: 'sig1', opcion: 1 }), c)).toEqual({ tipo: 'opcion', i: 1 })
    expect(accionAResolver(acc({ accion: 'opcion', ref: 'sig1', opcion: 2 }), c).tipo).toBe('abrir')
    expect(accionAResolver(acc({ accion: 'opcion', ref: 'viejo', opcion: 0 }), c).tipo).toBe('abrir')
    expect(accionAResolver(acc({ accion: 'responder', ref: 'sig1', texto: 'dale' }), c)).toEqual({ tipo: 'texto', texto: 'dale' })
    expect(accionAResolver(acc({ accion: 'responder', ref: 'sig1', texto: 'dale' }), { ...c, forma: { ...opciones, otro: false, via: 'dialogo' } }).tipo).toBe('abrir')
  })

  it('pedido de pestaña: solo si sigue pendiente', () => {
    const c = { ...ctx, sesion: undefined, forma: null, huella: null, pedidoPendiente: true }
    expect(accionAResolver(acc({ accion: 'aceptar', pedido: 'p-1', sid: undefined }), c)).toEqual({ tipo: 'pedido', accion: 'aceptar', pedidoId: 'p-1' })
    expect(accionAResolver(acc({ accion: 'rechazar', pedido: 'p-1' }), c)).toEqual({ tipo: 'pedido', accion: 'rechazar', pedidoId: 'p-1' })
    expect(accionAResolver(acc({ accion: 'aceptar', pedido: 'p-1', sid: undefined }), { ...c, pedidoPendiente: false })).toEqual({ tipo: 'abrir', sid: null, vencido: true })
  })

  it('abrir lleva a la sesión', () => {
    expect(accionAResolver(acc({ accion: 'abrir' }), ctx)).toEqual({ tipo: 'abrir', sid: 'abc-1', vencido: false })
  })
})

describe('clavesAQuitar', () => {
  it('quita los toasts cuya sesión ya no espera o cuyo aviso se leyó', () => {
    const mostrados = new Map([
      ['abc-1', { avisoId: 1, tag: 't1', kind: 'asks' as const }],
      ['def-2', { avisoId: 2, tag: 't2', kind: 'blocked' as const }],
      ['p-9', { avisoId: 3, tag: 't3', kind: 'pestana' as const }],
    ])
    const teToca = new Set(['abc-1', 'def-2'])
    expect(clavesAQuitar(mostrados, { teToca, leidos: new Set(), pedidoPendiente: () => true })).toEqual([])
    expect(clavesAQuitar(mostrados, { teToca: new Set(['abc-1']), leidos: new Set(['t1']), pedidoPendiente: () => false })).toEqual([
      'abc-1',
      'def-2',
      'p-9',
    ])
  })

  it('recordarLeidos guarda los tags leídos y se queda con los últimos del tope', () => {
    const leidos = new Set<string>(['a'])
    recordarLeidos(leidos, ['b', 'c', 'a'], 3)
    expect([...leidos]).toEqual(['b', 'c', 'a'])
    recordarLeidos(leidos, ['d'], 3)
    expect([...leidos]).toEqual(['c', 'a', 'd'])
  })
})
