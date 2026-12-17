import { beforeEach, describe, expect, it, vi } from 'vitest'
import { normalizarFoco } from '../api/pushApi'
import { cargarFoco, descartarResumenFoco, foco, salirDelFoco, setFocoApi, entrarEnFoco, textoResumenFoco } from './foco'

function fakeApi() {
  let estado = { activo: false, hasta: null as number | null, retenidos: 0 }
  return {
    foco: vi.fn(async () => ({ ...estado })),
    resumenVisto: vi.fn(async () => {}),
    ponerFoco: vi.fn(async (activo: boolean, hasta?: string) => {
      if (activo) {
        estado = { activo: true, hasta: hasta ? 1_800_000_000 : null, retenidos: 0 }
        return { ...estado }
      }
      estado = { activo: false, hasta: null, retenidos: 0 }
      return { ...estado, resumen: { n: 2, nombres: ['Uno', 'Dos'] } }
    }),
  }
}

describe('modo foco', () => {
  let api: ReturnType<typeof fakeApi>
  beforeEach(() => {
    api = fakeApi()
    setFocoApi(api)
    foco.activo = false
    foco.resumen = null
    foco.error = ''
  })

  it('entra con hora de fin y sale mostrando lo que terminó mientras tanto', async () => {
    await entrarEnFoco('18:00')
    expect(api.ponerFoco).toHaveBeenCalledWith(true, '18:00', -new Date().getTimezoneOffset())
    expect(foco.activo).toBe(true)
    expect(foco.hasta).toBe(1_800_000_000)
    await salirDelFoco()
    expect(foco.activo).toBe(false)
    expect(foco.resumen).toEqual({ n: 2, nombres: ['Uno', 'Dos'] })
  })

  it('si el servidor falla, vuelve al estado anterior y deja el error', async () => {
    api.ponerFoco.mockRejectedValueOnce(new Error('caído'))
    await entrarEnFoco()
    expect(foco.activo).toBe(false)
    expect(foco.error).not.toBe('')
  })

  it('carga el estado del servidor', async () => {
    await cargarFoco()
    expect(foco.loaded).toBe(true)
  })

  it('arma el texto del resumen', () => {
    expect(textoResumenFoco({ n: 0, nombres: [] })).toBe('')
    expect(textoResumenFoco({ n: 2, nombres: ['Uno', 'Dos'] })).toContain('Uno, Dos')
  })

  it('normaliza lo que manda el servidor', () => {
    expect(normalizarFoco({ activo: 'si', hasta: 'x', retenidos: -1 })).toEqual({ activo: false, hasta: null, retenidos: 0 })
  })

  it('si cambian la hora mientras se guarda, al terminar manda la última', async () => {
    foco.activo = true
    const a = entrarEnFoco('18:0')
    const b = entrarEnFoco('18:05')
    await a
    await b
    expect(api.ponerFoco.mock.calls.map((c) => c[1])).toEqual(['18:0', '18:05'])
  })

  it('el resumen que guardó el servidor (foco vencido con la app abierta) se muestra y se descarta', async () => {
    api.foco.mockResolvedValueOnce({ activo: false, hasta: null, retenidos: 0, resumen: { n: 1, nombres: ['Uno'] } } as never)
    await cargarFoco()
    expect(foco.resumen).toEqual({ n: 1, nombres: ['Uno'] })
    await descartarResumenFoco()
    expect(foco.resumen).toBeNull()
    expect(api.resumenVisto).toHaveBeenCalled()
  })

  it('si el servidor ya no tiene resumen (lo vio otro dispositivo o volvió a entrar), se limpia', async () => {
    foco.resumen = { n: 1, nombres: ['Viejo'] }
    await cargarFoco()
    expect(foco.resumen).toBeNull()
  })
})
