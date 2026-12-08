import { describe, expect, it, vi } from 'vitest'
import { getIas, putContexto, putIas } from './iasApi'
import { i18n } from '../i18n'

const resp = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status })

describe('iasApi', () => {
  it('getIas pide /api/ias', async () => {
    const f = vi.fn(async () => resp({ trabajos: {}, ias: [], modelos: {} }))
    await getIas(f as unknown as typeof fetch)
    expect((f.mock.calls[0] as unknown as [string])[0]).toBe('/api/ias')
  })
  it('putIas manda solo los trabajos cambiados por PUT', async () => {
    const f = vi.fn(async () => resp({ trabajos: {}, ias: [], modelos: {} }))
    await putIas({ mrs: { ia: 'codex', modelo: '' } }, f as unknown as typeof fetch)
    const [ruta, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(ruta).toBe('/api/ias')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toEqual({ trabajos: { mrs: { ia: 'codex', modelo: '' } } })
  })
  it('putContexto manda solo el contexto', async () => {
    const f = vi.fn(async () => resp({ trabajos: {}, ias: [], modelos: {} }))
    await putContexto({ claude: { avisa: 40, compacta: null } }, f as unknown as typeof fetch)
    const [ruta, init] = f.mock.calls[0] as unknown as [string, RequestInit]
    expect(ruta).toBe('/api/ias')
    expect(init.method).toBe('PUT')
    expect(JSON.parse(init.body as string)).toEqual({ contexto: { claude: { avisa: 40, compacta: null } } })
  })
  it('un 400 llega con el detalle del back', async () => {
    const f = vi.fn(async () => resp({ detail: 'Codex no está instalada' }, 400))
    await expect(putIas({ mrs: { ia: 'codex', modelo: '' } }, f as unknown as typeof fetch)).rejects.toMatchObject({ status: 400, detail: 'Codex no está instalada' })
  })
  it('sin detalle del back, el error sale traducido', async () => {
    i18n.global.locale.value = 'en'
    const f = vi.fn(async () => new Response('', { status: 500 }))
    await expect(getIas(f as unknown as typeof fetch)).rejects.toMatchObject({ detail: "Couldn't read the AIs" })
    await expect(putIas({}, f as unknown as typeof fetch)).rejects.toMatchObject({ detail: "Couldn't save the AI" })
    i18n.global.locale.value = 'es'
  })
})
