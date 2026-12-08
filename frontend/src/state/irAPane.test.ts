import { beforeEach, describe, expect, it, vi } from 'vitest'

const openSessionChat = vi.fn()
const openTerminal = vi.fn()
const soltarTerminal = vi.fn(() => true)
vi.mock('./session', () => ({ openSessionChat: (...a: unknown[]) => openSessionChat(...a) }))
vi.mock('./terminales', () => ({ openTerminal: (p: string) => openTerminal(p), soltarTerminal: () => soltarTerminal() }))
vi.mock('./app', () => ({ boardState: { value: { board: { workspaces: [{ workspace_id: 'w', label: '', tabs: [{ tab_id: 't', label: '', agents: [{ pane_id: 'w:p1', session_id: 'sid1' }], terminales: [{ pane_id: 'w:p2' }] }] }] } } } }))
const { irAPane, pasarASesion } = await import('./irAPane')

beforeEach(() => vi.clearAllMocks())

describe('irAPane', () => {
  it('pane con sesión de Claude → conversación; terminal común → visor', () => {
    irAPane('w:p1')
    expect(openSessionChat).toHaveBeenCalledWith('sid1')
    expect(openTerminal).not.toHaveBeenCalled()
    irAPane('w:p2')
    expect(openTerminal).toHaveBeenCalledWith('w:p2')
  })
  it('pasarASesion suelta el visor y reemplaza su entrada del historial por la conversación', () => {
    pasarASesion('sid1')
    expect(soltarTerminal).toHaveBeenCalled()
    expect(openSessionChat).toHaveBeenCalledWith('sid1', { reemplazar: true, conEntrada: true })
  })
  it('pasarASesion reemplaza aunque el visor haya venido de un link (sin entrada propia)', () => {
    soltarTerminal.mockReturnValueOnce(false)
    pasarASesion('sid1')
    expect(openSessionChat).toHaveBeenCalledWith('sid1', { reemplazar: true, conEntrada: false })
  })
})
