import { describe, expect, it, vi } from 'vitest'
import { anchoVentanaFijo } from './notchMovimiento'
import { crearPuente, escuchar, escucharDato, esRutaNotch, esVistaReunion, formaPara, pasosFinMorph, pasosVentana, ventanaPara } from './notchPuente'

describe('notchPuente', () => {
  it('reconoce la ruta del notch', () => {
    expect([esRutaNotch('/notch'), esRutaNotch('/notch/'), esRutaNotch('/'), esRutaNotch('/notchx')]).toEqual([true, true, false, false])
  })

  it('reconoce la vista de reunión por el parámetro vista', () => {
    expect([esVistaReunion('?vista=reunion'), esVistaReunion('?x=1&vista=reunion'), esVistaReunion(''), esVistaReunion('?vista=otra')]).toEqual([true, true, false, false])
  })

  it('mostrarReunion trae la ventana en el programa y no hace nada fuera', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window).mostrarReunion()
    expect(invoke).toHaveBeenCalledWith('reunion_mostrar_ventana', { animar: true })
    expect(() => crearPuente({} as unknown as Window).mostrarReunion()).not.toThrow()
  })

  it('en el programa usa los comandos del notch', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    p.tamano(300, 60, true)
    p.forma(10, 5, 200, 48, 22)
    p.arrastrar()
    p.abrirColmena('abc-1')
    p.aviso('te-toca')
    expect(invoke.mock.calls).toEqual([
      ['notch_tamano', { ancho: 300, alto: 60, foco: true }],
      ['notch_forma', { x: 10, y: 5, ancho: 200, alto: 48, radio: 22 }],
      ['notch_arrastrar'],
      ['abrir_colmena', { sesion: 'abc-1' }],
      ['mostrar_aviso', { tipo: 'te-toca' }],
    ])
  })

  it('un id inválido abre Colmena sin sesión', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window).abrirColmena('../x y')
    expect(invoke).toHaveBeenCalledWith('abrir_colmena', { sesion: null })
  })

  it('abrirBiblioteca invoca el comando con el ítem y un id inválido abre Colmena sin ítem', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    const id = '0123456789abcdef0123456789abcdef'
    p.abrirBiblioteca(id)
    p.abrirBiblioteca('../x')
    expect(invoke.mock.calls).toEqual([
      ['abrir_biblioteca', { item: id }],
      ['abrir_colmena', { sesion: null }],
    ])
  })

  it('abrirMr y abrirUrl invocan sus comandos en el programa y no hacen nada fuera', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    p.abrirMr?.('12:41')
    p.abrirUrl?.('https://x.atlassian.net/browse/A-1')
    expect(invoke.mock.calls).toEqual([
      ['abrir_mr', { r: '12:41' }],
      ['abrir_url', { url: 'https://x.atlassian.net/browse/A-1' }],
    ])
    const open = vi.fn()
    const f = crearPuente({ open } as unknown as Window)
    // Fuera del programa no existen: el renglón de Hoy no se dibuja tocable (antes eran no-ops y el clic fallaba mudo).
    expect(f.abrirMr).toBeUndefined()
    expect(f.abrirUrl).toBeUndefined()
    expect(open).not.toHaveBeenCalled()
  })

  it('si abrir_mr o abrir_url fallan (app vieja), la promesa se rechaza para que el notch lo diga', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const invoke = vi.fn().mockRejectedValue(new Error('comando desconocido'))
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    await expect(p.abrirMr!('12:41')).rejects.toThrow('comando desconocido')
    await expect(p.abrirUrl!('https://x.net')).rejects.toThrow('comando desconocido')
    warn.mockRestore()
  })

  it('si un comando de la app falla, deja el motivo en la consola', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const invoke = vi.fn().mockRejectedValue(new Error('no permitido'))
    await expect(crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window).abrirUrl!('https://x.net'))
      .rejects.toThrow('no permitido')
    expect(warn).toHaveBeenCalled()
    expect(String(warn.mock.calls[0][1])).toContain('no permitido')
    warn.mockRestore()
  })

  it('abrirBiblioteca en el navegador abre la pestaña de Colmena en ese ítem', () => {
    const open = vi.fn()
    const id = '0123456789abcdef0123456789abcdef'
    crearPuente({ open } as unknown as Window).abrirBiblioteca(id)
    expect(open).toHaveBeenCalledWith('/?biblioteca=' + id, 'colmena')
  })

  it('en el navegador abre una pestaña de Colmena', () => {
    const open = vi.fn()
    const p = crearPuente({ open } as unknown as Window)
    p.abrirColmena('s:1')
    p.abrirColmena()
    p.tamano(1, 1, false)
    expect(open.mock.calls).toEqual([
      ['/?session=s%3A1', 'colmena'],
      ['/', 'colmena'],
    ])
    expect(p.enPrograma).toBe(false)
  })

  it('la ventana deja margen para la sombra y respeta los límites', () => {
    expect(ventanaPara({ ancho: 200.2, alto: 46 })).toEqual({ ancho: 233, alto: 62 })
    expect(ventanaPara({ ancho: 5000, alto: 1 })).toEqual({ ancho: 800, alto: 40 })
  })

  it('con ancho fijo de pastilla el ancho de ventana no cambia entre cerrado y abierto', () => {
    const pantalla = 1920
    const anchoPastilla = anchoVentanaFijo(pantalla)
    const cerrado = ventanaPara({ ancho: anchoPastilla, alto: 44 })
    const panel = ventanaPara({ ancho: anchoPastilla, alto: 600 })
    expect(cerrado.ancho).toBe(panel.ancho)
    expect(cerrado.ancho).toBe(472)
  })
})

describe('formaPara', () => {
  it('devuelve copia si no hay segundo rect', () => {
    const a = { x: 1, y: 2, ancho: 100, alto: 40, radio: 20 }
    const u = formaPara(a)
    expect(u).toEqual(a)
    expect(u).not.toBe(a)
  })

  it('une dos rectángulos y toma el radio mayor', () => {
    const a = { x: 10, y: 5, ancho: 30, alto: 20, radio: 10 }
    const b = { x: 25, y: 12, ancho: 40, alto: 25, radio: 18 }
    expect(formaPara(a, b)).toEqual({ x: 10, y: 5, ancho: 55, alto: 32, radio: 18 })
  })
})

describe('pasosVentana', () => {
  it('sin tamaño actual pide el destino antes de animar', () => {
    expect(pasosVentana(null, { ancho: 300, alto: 80 })).toEqual({
      antes: { ancho: 300, alto: 80 },
      despues: null,
    })
  })

  it('si el destino es igual no pide resize', () => {
    expect(pasosVentana({ ancho: 300, alto: 80 }, { ancho: 300, alto: 80 })).toEqual({
      antes: null,
      despues: null,
    })
  })

  it('si crece en ambas dimensiones agranda antes', () => {
    expect(pasosVentana({ ancho: 200, alto: 60 }, { ancho: 400, alto: 120 })).toEqual({
      antes: { ancho: 400, alto: 120 },
      despues: null,
    })
  })

  it('si achica en ambas dimensiones agranda después', () => {
    expect(pasosVentana({ ancho: 400, alto: 120 }, { ancho: 200, alto: 60 })).toEqual({
      antes: null,
      despues: { ancho: 200, alto: 60 },
    })
  })

  it('si crece en una y achica en otra usa el máximo antes y el destino después', () => {
    expect(pasosVentana({ ancho: 300, alto: 100 }, { ancho: 250, alto: 150 })).toEqual({
      antes: { ancho: 300, alto: 150 },
      despues: { ancho: 250, alto: 150 },
    })
  })

  it('escuchar registra el evento y llama al callback al dispararse', async () => {
    let handler: ((e: unknown) => void) | null = null
    const listen = vi.fn().mockImplementation(async (_ev: string, h: (e: unknown) => void) => {
      handler = h
      return () => undefined
    })
    const cb = vi.fn()
    escuchar('guia-abrir', cb, { __TAURI__: { event: { listen } } } as unknown as Window)
    expect(listen).toHaveBeenCalledWith('guia-abrir', expect.any(Function))
    handler!({ payload: null })
    expect(cb).toHaveBeenCalledTimes(1)
  })

  it('escuchar sin Tauri no tira error ni llama al callback', () => {
    const cb = vi.fn()
    expect(() => escuchar('guia-abrir', cb, {} as unknown as Window)).not.toThrow()
    expect(cb).not.toHaveBeenCalled()
  })
})

describe('notchPuente y la ventana Reunión', () => {
  it('mostrarReunion pasa si anima el vuelo', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window).mostrarReunion(false)
    expect(invoke).toHaveBeenCalledWith('reunion_mostrar_ventana', { animar: false })
  })

  it('mostrarReunion manda el punto de la pastilla tocada, de donde sale la abejita', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window).mostrarReunion(true, [120, 22])
    expect(invoke).toHaveBeenCalledWith('reunion_mostrar_ventana', { animar: true, punto: [120, 22] })
  })

  it('escucharDato entrega el payload del evento', async () => {
    let oyente: ((e: unknown) => void) | undefined
    const listen = vi.fn(async (_e: string, cb: (e: unknown) => void) => {
      oyente = cb
    })
    const cb = vi.fn()
    expect(await escucharDato('reunion-en-notch', cb, { __TAURI__: { event: { listen } } } as unknown as Window)).toBe(true)
    oyente!({ payload: true })
    expect(cb).toHaveBeenCalledWith(true)
    expect(await escucharDato('x', cb, {} as unknown as Window)).toBe(false)
  })

  it('ventanaEnNotch pregunta a la app y da false si falla o fuera del programa', async () => {
    expect(await crearPuente({ __TAURI__: { core: { invoke: vi.fn().mockResolvedValue(true) } } } as unknown as Window).ventanaEnNotch()).toBe(true)
    expect(await crearPuente({ __TAURI__: { core: { invoke: vi.fn().mockRejectedValue(new Error('x')) } } } as unknown as Window).ventanaEnNotch()).toBe(false)
    expect(await crearPuente({} as unknown as Window).ventanaEnNotch()).toBe(false)
  })
})

describe('pasosFinMorph', () => {
  it('al encoger, la forma nueva va antes de achicar la ventana (si no, se ve un cuadro de más un instante)', () => {
    expect(pasosFinMorph({ ancho: 300, alto: 48 })).toEqual(['forma', 'tamano'])
  })

  it('sin cambio de tamaño al final, solo la forma', () => {
    expect(pasosFinMorph(null)).toEqual(['forma'])
  })
})

describe('notchPuente y los avisos de Windows', () => {
  it('toastMostrar y toastQuitar invocan a la app con el aviso y la clave', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    const aviso = { aviso_id: 1, kind: 'asks' as const, sid: 'abc-1', titulo: 't', cuerpo: 'c', opciones: [], libre: false, aprobar: false }
    p.toastMostrar!(aviso)
    p.toastQuitar!('abc-1')
    expect(invoke).toHaveBeenCalledWith('toast_mostrar', { aviso })
    expect(invoke).toHaveBeenCalledWith('toast_quitar', { clave: 'abc-1' })
  })

  it('toastAcuse le avisa a la app que el clic llegó al notch', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    p.toastAcuse!()
    expect(invoke).toHaveBeenCalledWith('toast_acuse')
    expect(() => crearPuente({} as unknown as Window).toastAcuse!()).not.toThrow()
  })

  it('toastLimpiar le pide a la app borrar todos los avisos de Colmena', () => {
    const invoke = vi.fn().mockResolvedValue(undefined)
    const p = crearPuente({ __TAURI__: { core: { invoke } } } as unknown as Window)
    p.toastLimpiar!()
    expect(invoke).toHaveBeenCalledWith('toast_limpiar')
    expect(() => crearPuente({} as unknown as Window).toastLimpiar!()).not.toThrow()
  })

  it('fuera del programa o con la app vieja no rompe', () => {
    const p = crearPuente({} as unknown as Window)
    expect(() => p.toastQuitar!('abc-1')).not.toThrow()
    const roto = crearPuente({
      __TAURI__: {
        core: {
          invoke: () => {
            throw new Error('x')
          },
        },
      },
    } as unknown as Window)
    expect(() => roto.toastQuitar!('abc-1')).not.toThrow()
    expect(() => roto.toastMostrar!({ aviso_id: 1, kind: 'asks', sid: 'a', titulo: '', cuerpo: '', opciones: [], libre: false, aprobar: false })).not.toThrow()
  })
})
