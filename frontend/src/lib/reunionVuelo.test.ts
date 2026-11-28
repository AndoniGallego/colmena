// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import {
  APERTURA_S,
  avisoVuelo,
  CIERRE_S,
  crearPuenteReunion,
  DURACION_VUELO_S,
  esZonaArrastre,
  modoGuardado,
  PUERTA_S,
  reducirVuelo,
  ventanaSinMarco,
} from './reunionVuelo'

describe('reducirVuelo', () => {
  it('ida, guardada, salida y llegada', () => {
    expect(reducirVuelo('normal', 'al_notch')).toBe('yendo')
    expect(reducirVuelo('yendo', 'oculta')).toBe('guardada')
    expect(reducirVuelo('guardada', 'sale')).toBe('saliendo')
    expect(reducirVuelo('yendo', 'sale')).toBe('saliendo')
    expect(reducirVuelo('saliendo', 'llego')).toBe('normal')
  })
  it('un fallo o verse sin aviso la devuelven a normal', () => {
    expect(reducirVuelo('yendo', 'fallo')).toBe('normal')
    expect(reducirVuelo('guardada', 'visible_sin_aviso')).toBe('normal')
  })
  it('no se encima ni sale sin haberse ido', () => {
    expect(reducirVuelo('saliendo', 'al_notch')).toBe('saliendo')
    expect(reducirVuelo('normal', 'sale')).toBe('normal')
  })
  it('dura lo mismo que el vuelo de la app vieja', () => {
    expect(DURACION_VUELO_S * 1000).toBe(250)
  })
  it('los tramos de la página duran lo mismo que en nucleo::reunion::vuelo', () => {
    expect(Math.round(CIERRE_S * 1000)).toBe(240)
    expect(Math.round(APERTURA_S * 1000)).toBe(300)
    expect(Math.round(PUERTA_S * 1000)).toBe(320)
  })
})

describe('modoGuardado', () => {
  it('la app nueva dice si vuela la abejita o se oculta directo', () => {
    expect(modoGuardado('abeja')).toBe('abeja')
    expect(modoGuardado('directo')).toBe('directo')
  })
  it('una app vieja no devuelve nada: la página hace el vuelo viejo', () => {
    expect(modoGuardado(null)).toBe('vieja')
    expect(modoGuardado(undefined)).toBe('vieja')
    expect(modoGuardado('otra')).toBe('vieja')
  })
})

describe('avisoVuelo', () => {
  it('reconoce abre, aparece y sale', () => {
    expect(avisoVuelo('abre')).toBe('abre')
    expect(avisoVuelo('aparece')).toBe('aparece')
    expect(avisoVuelo('sale')).toBe('sale')
  })
  it('ignora cualquier otra cosa', () => {
    expect(avisoVuelo('vuela')).toBeNull()
    expect(avisoVuelo(1)).toBeNull()
    expect(avisoVuelo(undefined)).toBeNull()
  })
})

describe('esZonaArrastre', () => {
  const armar = () => {
    document.body.innerHTML = `<header><span id="s">x</span><button id="b"><svg id="i"></svg></button><input id="in"><a id="a" href="#">l</a></header>`
    return (id: string) => document.getElementById(id)
  }
  it('el encabezado y sus textos arrastran', () => {
    const el = armar()
    expect(esZonaArrastre(document.querySelector('header'))).toBe(true)
    expect(esZonaArrastre(el('s'))).toBe(true)
  })
  it('botones, campos y enlaces no', () => {
    const el = armar()
    for (const id of ['b', 'i', 'in', 'a']) expect(esZonaArrastre(el(id)), id).toBe(false)
    expect(esZonaArrastre(null)).toBe(false)
  })
})

describe('crearPuenteReunion', () => {
  const con = (invoke: (...a: unknown[]) => Promise<unknown>) => ({ __TAURI__: { core: { invoke } } }) as unknown as Window
  it('arrastrar y alNotch usan los comandos de la ventana', async () => {
    const invoke = vi.fn(async () => undefined)
    const p = crearPuenteReunion(con(invoke))
    p.arrastrar()
    expect(await p.alNotch(false)).toBe('vieja')
    expect(invoke.mock.calls).toEqual([['reunion_arrastrar'], ['reunion_al_notch', { animar: false }]])
  })
  it('alNotch devuelve el modo que eligió la app', async () => {
    expect(await crearPuenteReunion(con(vi.fn(async () => 'abeja'))).alNotch(true)).toBe('abeja')
    expect(await crearPuenteReunion(con(vi.fn(async () => 'directo'))).alNotch(true)).toBe('directo')
  })
  it('si la app no pudo guardarla alNotch devuelve null', async () => {
    const p = crearPuenteReunion(con(vi.fn(async () => Promise.reject(new Error('no existe')))))
    expect(await p.alNotch(true)).toBeNull()
  })
  it('achicar pide a la app el alto achicado o volver al abierto, y avisa si pudo', async () => {
    const invoke = vi.fn(async () => undefined)
    const p = crearPuenteReunion(con(invoke))
    expect(await p.achicar(true, 80)).toBe(true)
    expect(await p.achicar(false)).toBe(true)
    expect(invoke.mock.calls).toEqual([
      ['reunion_achicar', { achicada: true, alto: 80 }],
      ['reunion_achicar', { achicada: false }],
    ])
    expect(await crearPuenteReunion(con(vi.fn(async () => Promise.reject(new Error('no'))))).achicar(true, 80)).toBe(false)
    expect(await crearPuenteReunion({} as unknown as Window).achicar(true, 80)).toBe(false)
  })
  it('fuera del programa no hace nada', async () => {
    const p = crearPuenteReunion({} as unknown as Window)
    expect(p.enPrograma).toBe(false)
    expect(() => p.arrastrar()).not.toThrow()
    expect(await p.alNotch(true)).toBeNull()
  })
  it('alVuelo entrega abre, aparece y sale', async () => {
    let oyente: ((e: unknown) => void) | undefined
    const listen = vi.fn(async (_e: string, cb: (e: unknown) => void) => {
      oyente = cb
      return () => undefined
    })
    const p = crearPuenteReunion({ __TAURI__: { core: { invoke: vi.fn() }, event: { listen } } } as unknown as Window)
    const cb = vi.fn()
    await p.alVuelo(cb)
    expect(listen).toHaveBeenCalledWith('reunion-vuelo', expect.any(Function))
    oyente!({ payload: 'otra' })
    oyente!({ payload: 'sale' })
    oyente!({ payload: 'abre' })
    oyente!({ payload: 'aparece' })
    expect(cb.mock.calls).toEqual([['sale'], ['abre'], ['aparece']])
  })
})

describe('ventanaSinMarco', () => {
  it('solo la ventana nueva de la app (sin marco) lo avisa en la URL', () => {
    expect(ventanaSinMarco('?vista=reunion&marco=0')).toBe(true)
    expect(ventanaSinMarco('?vista=reunion')).toBe(false)
    expect(ventanaSinMarco('')).toBe(false)
  })
})
