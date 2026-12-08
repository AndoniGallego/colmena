// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({
  reg: {} as Record<string, (...a: unknown[]) => unknown>,
  opciones: {} as { pcNudo?: boolean; vistaReunion?: boolean },
  atender: vi.fn(),
  informar: vi.fn(),
  escuchar: vi.fn(),
}))
vi.mock('./app', () => ({
  enganchar: (e: Record<string, (...a: unknown[]) => unknown>) => Object.assign(h.reg, e),
  opcionesArranque: () => h.opciones,
}))
vi.mock('../lib/atajosPcPuente', () => ({
  normalizarPedidoAtajosPc: (p: unknown) => p,
  atenderPedidoAtajosPc: h.atender,
  informarAtajosPc: h.informar,
  escucharCambiosAtajosPc: h.escuchar,
}))
vi.mock('../lib/nudoPuente', () => ({ postJson: vi.fn() }))
vi.mock('./reunion', () => ({ fijarDevice: vi.fn(), aplicarServidor: vi.fn(), conectarLector: vi.fn() }))
vi.mock('./guia', () => ({ fijarDevice: vi.fn() }))

await import('./enganches')

const PEDIDO = { id: 'abcdefgh', token: 'tokentoken', accion: 'notas', atajo: 'Ctrl+Alt+K' }
const invoke = vi.fn()
const tauri = (on: boolean) => {
  ;(window as unknown as { __TAURI__?: unknown }).__TAURI__ = on ? { core: { invoke }, event: { listen: vi.fn() } } : undefined
}
const asentar = () => new Promise((r) => setTimeout(r, 20))

beforeEach(() => {
  h.atender.mockReset()
  h.informar.mockReset()
  h.escuchar.mockReset().mockResolvedValue(true)
  h.opciones = { pcNudo: true }
  tauri(true)
})

describe('onAtajosPcPedido', () => {
  it('en la ventana del notch con la app de Windows atiende el pedido', async () => {
    h.reg.onAtajosPcPedido(PEDIDO, 'dev-1')
    await asentar()
    expect(h.atender).toHaveBeenCalledTimes(1)
  })
  it('sin __TAURI__ lo ignora', async () => {
    tauri(false)
    h.reg.onAtajosPcPedido(PEDIDO, 'dev-1')
    await asentar()
    expect(h.atender).not.toHaveBeenCalled()
  })
  it('sin pcNudo lo ignora', async () => {
    h.opciones = { pcNudo: false }
    h.reg.onAtajosPcPedido(PEDIDO, 'dev-1')
    await asentar()
    expect(h.atender).not.toHaveBeenCalled()
  })
  it('en la vista de reunión lo ignora', async () => {
    h.opciones = { pcNudo: true, vistaReunion: true }
    h.reg.onAtajosPcPedido(PEDIDO, 'dev-1')
    await asentar()
    expect(h.atender).not.toHaveBeenCalled()
  })
})

describe('onPcListo y los atajos de la PC', () => {
  it('en el celu (sin pcNudo ni __TAURI__) no informa ni escucha nada', async () => {
    tauri(false)
    h.opciones = {}
    h.reg.onPcListo('dev-1')
    await asentar()
    expect(h.informar).not.toHaveBeenCalled()
    expect(h.escuchar).not.toHaveBeenCalled()
  })
  it('con pcNudo pero sin __TAURI__ tampoco', async () => {
    tauri(false)
    h.reg.onPcListo('dev-2')
    await asentar()
    expect(h.informar).not.toHaveBeenCalled()
  })
  it('en la vista de reunión no informa', async () => {
    h.opciones = { pcNudo: true, vistaReunion: true }
    h.reg.onPcListo('dev-3')
    await asentar()
    expect(h.informar).not.toHaveBeenCalled()
  })
  it('en el notch informa y escucha los cambios', async () => {
    h.reg.onPcListo('dev-4')
    await asentar()
    expect(h.informar).toHaveBeenCalledTimes(1)
    expect(h.escuchar).toHaveBeenCalledTimes(1)
  })
})
