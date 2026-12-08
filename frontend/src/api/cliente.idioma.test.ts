import { afterEach, describe, expect, it, vi } from 'vitest'
import { request } from './cliente'
import { ApiError, textoOriginal } from './types'
import { cambiarPreferencia } from '../i18n'

const resp = (status: number, cuerpo: unknown) => new Response(JSON.stringify(cuerpo), { status })

afterEach(() => cambiarPreferencia('es'))

describe('el servidor sabe el idioma de la pantalla', () => {
  it('manda el idioma en cada pedido', async () => {
    cambiarPreferencia('en')
    const f = vi.fn().mockResolvedValue(resp(200, {}))
    await request('/api/x', {}, { f })
    expect(f.mock.calls[0][1].headers['X-Colmena-Idioma']).toBe('en')
  })

  it('también al subir un FormData', async () => {
    cambiarPreferencia('es')
    const f = vi.fn().mockResolvedValue(resp(200, {}))
    await request('/api/x', { method: 'POST', body: new FormData() }, { f })
    expect(f.mock.calls[0][1].headers['X-Colmena-Idioma']).toBe('es')
  })

  it('el error muestra el texto traducido y guarda el castellano para comparar', async () => {
    const f = vi.fn().mockResolvedValue(resp(403, { detail: 'Wrong PIN', detail_original: 'PIN incorrecto' }))
    const e = await request('/api/x', {}, { f }).catch((x) => x)
    expect(e).toBeInstanceOf(ApiError)
    expect(e.detail).toBe('Wrong PIN')
    expect(textoOriginal(e)).toBe('PIN incorrecto')
  })

  it('sin traducción el original es el mismo detalle', async () => {
    const f = vi.fn().mockResolvedValue(resp(403, { detail: 'PIN incorrecto' }))
    const e = await request('/api/x', {}, { f }).catch((x) => x)
    expect(textoOriginal(e)).toBe('PIN incorrecto')
  })

  it('textoOriginal de algo que no es ApiError usa el mensaje', () => {
    expect(textoOriginal(new Error('hola'))).toBe('hola')
    expect(textoOriginal('nada')).toBe('')
  })
})
