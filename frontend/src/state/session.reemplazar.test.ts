import { beforeEach, describe, expect, it, vi } from 'vitest'

const hist = vi.hoisted(() => {
  const h = { pushState: vi.fn(), replaceState: vi.fn(), back: vi.fn() }
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })
  vi.stubGlobal('location', { search: '?terminal=w1:p2', pathname: '/' })
  vi.stubGlobal('history', h)
  return h
})

const { openSessionChat, closeSessionChat } = await import('./session')

beforeEach(() => vi.clearAllMocks())

describe('openSessionChat con reemplazar (el visor cede su lugar)', () => {
  it('sin entrada propia del visor (vino de un link): reemplaza y Volver no sale de la app', () => {
    openSessionChat('s1', { reemplazar: true, conEntrada: false })
    expect(hist.pushState).not.toHaveBeenCalled()
    expect(hist.replaceState).toHaveBeenCalledTimes(1)
    closeSessionChat()
    expect(hist.back).not.toHaveBeenCalled()
  })

  it('con entrada del visor: reemplaza y Volver usa esa entrada', () => {
    openSessionChat('s2', { reemplazar: true, conEntrada: true })
    expect(hist.pushState).not.toHaveBeenCalled()
    closeSessionChat()
    expect(hist.back).toHaveBeenCalledTimes(1)
  })

  it('si esa conversación ya estaba abierta, igual deja la URL en la sesión', () => {
    openSessionChat('s3')
    vi.clearAllMocks()
    openSessionChat('s3', { reemplazar: true, conEntrada: true })
    expect(hist.replaceState).toHaveBeenCalledTimes(1)
    expect(String(hist.replaceState.mock.calls[0][2])).toContain('session=s3')
  })
})
