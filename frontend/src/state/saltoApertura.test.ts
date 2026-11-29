import { ref } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const abrir = vi.fn()
const abierta = ref<string | null>(null)

vi.mock('./app', () => ({ boardState: { value: { board: null } } }))
vi.mock('./ordenTablero', () => ({ ordenGuardado: ref([]) }))
vi.mock('./session', () => ({
  openSessionChat: (id: string) => abrir(id),
  get openSessionId() {
    return abierta
  },
}))

const s = { ...(await import('./saltoApertura')), ...(await import('./saltos')) }

describe('saltarA y la marca de apertura por salto', () => {
  beforeEach(() => {
    abrir.mockClear()
    abierta.value = 'a'
    s.registrarVueloDeSalto(null)
    s.aperturaPorSalto.value = null
    s.saltoElegido.value = null
  })

  it('marca el origen, abre y la marca se limpia al tomarla', () => {
    s.saltarA('b', 1, { modo: 'sesiones', n: 2 })
    expect(abrir).toHaveBeenCalledWith('b')
    expect(s.aperturaPorSalto.value).toEqual({ id: 'b', dir: 1 })
    expect(s.tomarAperturaPorSalto('b')).toEqual({ id: 'b', dir: 1 })
    expect(s.aperturaPorSalto.value).toBeNull()
  })

  it('una apertura de otra sesión (un click) no se lleva la marca y la limpia', () => {
    s.saltarA('b', -1)
    expect(s.tomarAperturaPorSalto('c')).toBeNull()
    expect(s.aperturaPorSalto.value).toBeNull()
  })

  it('saltar a la que ya está abierta: no abre, no marca y deja el chat entero', () => {
    const volver = vi.fn()
    s.registrarVueloDeSalto({ salir: vi.fn(), volver })
    s.saltarA('a', 0, { modo: 'sesiones', n: 1 })
    expect(abrir).not.toHaveBeenCalled()
    expect(s.aperturaPorSalto.value).toBeNull()
    expect(volver).toHaveBeenCalled()
    expect(s.saltoElegido.value).toMatchObject({ modo: 'sesiones', n: 1 })
  })

  it('con salida animada abre al terminar; si llega otro salto, solo abre el último', async () => {
    const listos: Array<() => void> = []
    s.registrarVueloDeSalto({ salir: () => new Promise<void>((r) => listos.push(r)), volver: vi.fn() })
    s.saltarA('b', 1)
    s.saltarA('c', 1)
    expect(abrir).not.toHaveBeenCalled()
    listos.forEach((r) => r())
    await Promise.resolve()
    await Promise.resolve()
    expect(abrir.mock.calls).toEqual([['c']])
  })

  it('cada salto reinicia el pulso y soltar Alt lo borra', () => {
    s.saltarA('b', 1, { modo: 'tarjetas', n: 2 })
    const primero = s.saltoElegido.value!.seq
    s.saltarA('c', 1, { modo: 'tarjetas', n: 2 })
    expect(s.saltoElegido.value!.seq).not.toBe(primero)
    s.numerosDeSalto.value = 'tarjetas'
    s.ocultarNumerosDeSalto()
    expect(s.saltoElegido.value).toBeNull()
    expect(s.numerosDeSalto.value).toBe('nada')
  })
})
