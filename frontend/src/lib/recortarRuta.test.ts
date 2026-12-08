import { describe, expect, it } from 'vitest'
import { recortarRuta } from './recortarRuta'

describe('recortarRuta', () => {
  it('deja igual lo que entra', () => {
    expect(recortarRuta('/home/cc/app', 30)).toBe('/home/cc/app')
  })
  it('conserva el último segmento entero y recorta por el medio con …/', () => {
    const r = recortarRuta('/home/usuario/proyectos/acme/deprecated/demo-web', 30)
    expect(r.endsWith('/demo-web')).toBe(true)
    expect(r).toContain('…/')
    expect(r.length).toBeLessThanOrEqual(30)
    expect(r.startsWith('/home/')).toBe(true)
  })
  it('si el último segmento solo ya no entra, lo deja entero', () => {
    const ult = 'un-nombre-de-carpeta-larguisimo-que-no-entra'
    expect(recortarRuta(`/a/b/c/${ult}`, 20)).toBe(`…/${ult}`)
  })
  it('sin barras no toca el texto', () => {
    const t = 'Super orquestador › pestaña con nombre largo'
    expect(recortarRuta(t, 10)).toBe(t)
  })
  it('ignora la barra final y el texto vacío', () => {
    expect(recortarRuta('/a/b/c/carpeta-larga-final/', 12)).toBe('…/carpeta-larga-final')
    expect(recortarRuta('', 10)).toBe('')
  })
})
