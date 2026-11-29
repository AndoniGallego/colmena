import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Api, Aviso, AvisosPage } from '../api/types'

vi.hoisted(() => {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })
  vi.stubGlobal('location', { search: '', pathname: '/notch' })
})

vi.mock('../motion', () => ({ isSoft: () => true, haptic: vi.fn(), gsap: { set() {}, to() {}, fromTo() {}, killTweensOf() {} } }))

const getAvisos = vi.hoisted(() => vi.fn<Api['getAvisos']>())
const marcarAvisosLeidos = vi.hoisted(() => vi.fn<Api['marcarAvisosLeidos']>())

const { auth, avisoEvent, avisosLeidosEvent, init } = await import('./app')
const { setPuente } = await import('./notch')
const { centro, abrirCentro, cerrarCentro, iniciarCentroNotch, tocarAvisoCentro, _resetCentro } = await import('./notchCentro')

const aviso = (id: number, over: Partial<Aviso> = {}): Aviso => ({
  id,
  ts: id,
  kind: 'asks',
  titulo: `t${id}`,
  cuerpo: '',
  session_id: 's1',
  pane_id: 'p1',
  fecha: '',
  mr: '',
  tag: '',
  entregado: true,
  leido: false,
  motivo: '',
  ...over,
})
const page = (items: Aviso[], noLeidos = 0, leidosHasta = 0): AvisosPage => ({ items, hayMas: false, noLeidos, leidosHasta })
const flush = () => new Promise<void>((r) => setTimeout(r, 0))
const abrirColmena = vi.fn()

beforeEach(() => {
  vi.clearAllMocks()
  init({ getAvisos, marcarAvisosLeidos } as unknown as Api)
  marcarAvisosLeidos.mockResolvedValue(0)
  auth.value = 'checking'
  setPuente({
    enPrograma: true,
    tamano: vi.fn(),
    forma: vi.fn(),
    arrastrar: vi.fn(),
    abrirColmena,
    abrirBiblioteca: vi.fn(),
    aviso: vi.fn(),
    mostrarReunion: vi.fn(),
    ventanaEnNotch: vi.fn(async () => false),
  })
  _resetCentro()
  iniciarCentroNotch()
})

describe('state/notchCentro', () => {
  it('al entrar lee los avisos sin marcarlos como leídos', async () => {
    getAvisos.mockResolvedValue(page([aviso(3), aviso(2)], 2, 1))
    auth.value = 'ready'
    await flush()
    expect(centro.items.map((a) => a.id)).toEqual([3, 2])
    expect(centro.noLeidos).toBe(2)
    expect(marcarAvisosLeidos).not.toHaveBeenCalled()
  })

  it('abrir el centro marca leído hasta el último y recuerda cuáles eran nuevos', async () => {
    getAvisos.mockResolvedValue(page([aviso(3), aviso(2)], 2, 1))
    await abrirCentro()
    expect(centro.abierto).toBe(true)
    expect(centro.nuevosDesde).toBe(1)
    expect(marcarAvisosLeidos).toHaveBeenCalledWith(3, undefined)
    expect(centro.noLeidos).toBe(0)
    cerrarCentro()
    expect(centro.abierto).toBe(false)
  })

  it('un aviso nuevo o una lectura en otro lado refresca la lista', async () => {
    auth.value = 'ready'
    getAvisos.mockResolvedValue(page([aviso(5)], 1, 4))
    avisoEvent.value = { id: 5, n: 1 }
    await flush()
    expect(centro.items[0]?.id).toBe(5)
    getAvisos.mockResolvedValue(page([aviso(5)], 0, 5))
    avisosLeidosEvent.value = { tags: [], n: 1 }
    await flush()
    expect(centro.noLeidos).toBe(0)
  })

  it('tocar un aviso de sesión abre la sesión; uno sin sesión abre Colmena', () => {
    tocarAvisoCentro(aviso(1, { session_id: 'abc' }))
    expect(abrirColmena).toHaveBeenLastCalledWith('abc')
    tocarAvisoCentro(aviso(2, { session_id: '', kind: 'terminal' }))
    expect(abrirColmena).toHaveBeenLastCalledWith(null)
  })
})
