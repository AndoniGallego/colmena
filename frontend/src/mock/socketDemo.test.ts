import { describe, expect, it, vi } from 'vitest'
import { ConexionVivo, parseMensajeVivo, urlVivo, type EstadoVivo } from '../lib/vivo'
import { crearSocketDemo } from './socketDemo'

const URL_PANE = 'ws://demo/api/terminal/wC%3ApT2/vivo'

describe('crearSocketDemo', () => {
  it('emite onopen y una foto válida en un microtask', async () => {
    const s = crearSocketDemo(URL_PANE)
    const onopen = vi.fn()
    const datos: string[] = []
    s.onopen = onopen
    s.onmessage = (ev) => datos.push(ev.data)
    expect(datos).toHaveLength(0)
    await Promise.resolve()
    expect(onopen).toHaveBeenCalledTimes(1)
    expect(datos).toHaveLength(1)
    const msg = parseMensajeVivo(JSON.parse(datos[0]))
    expect(msg?.tipo).toBe('foto')
    if (msg?.tipo === 'foto') expect(msg.texto).toContain('tienda-demo')
  })

  it('para un pane desconocido manda una foto genérica válida', async () => {
    const s = crearSocketDemo('ws://demo/api/terminal/nada/vivo')
    const datos: string[] = []
    s.onmessage = (ev) => datos.push(ev.data)
    await Promise.resolve()
    expect(parseMensajeVivo(JSON.parse(datos[0]))?.tipo).toBe('foto')
  })

  it('close llama onclose una sola vez con 1000 y send no emite nada', async () => {
    const s = crearSocketDemo(URL_PANE)
    const onclose = vi.fn()
    const onmessage = vi.fn()
    s.onclose = onclose
    s.onmessage = onmessage
    s.onopen = () => {}
    await Promise.resolve()
    onmessage.mockClear()
    s.send?.('x')
    expect(onmessage).not.toHaveBeenCalled()
    s.close()
    s.close()
    expect(onclose).toHaveBeenCalledTimes(1)
    expect(onclose).toHaveBeenCalledWith({ code: 1000 })
    expect(onmessage).not.toHaveBeenCalled()
  })

  it('si se cierra antes del microtask no emite nada', async () => {
    const s = crearSocketDemo(URL_PANE)
    const onmessage = vi.fn()
    s.onmessage = onmessage
    s.close()
    await Promise.resolve()
    expect(onmessage).not.toHaveBeenCalled()
  })

  it('con ConexionVivo real queda en_vivo y no agenda reconexión', async () => {
    const estados: EstadoVivo[] = []
    const setTimeoutFalso = vi.fn(() => 1)
    const con = new ConexionVivo({
      paneId: 'wC:pT2',
      loc: { protocol: 'http:', host: 'demo' },
      deps: { crearSocket: crearSocketDemo, setTimeout: setTimeoutFalso, clearTimeout: () => {} },
      onFoto: () => {},
      onSalida: () => {},
      onEstado: (e) => estados.push(e),
      onErrorEscritura: () => {},
    })
    con.abrir()
    await Promise.resolve()
    await Promise.resolve()
    expect(estados.at(-1)).toBe('en_vivo')
    expect(setTimeoutFalso).not.toHaveBeenCalled()
    con.cerrar()
    expect(urlVivo('wC:pT2', { protocol: 'http:', host: 'demo' })).toContain('/vivo')
  })
})
