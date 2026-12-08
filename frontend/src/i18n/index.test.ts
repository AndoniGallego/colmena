import { afterEach, describe, expect, it, vi } from 'vitest'

// El setup ya cargó i18n con el storage real: se simula el localStorage del navegador.
const guardado = new Map<string, string>()
vi.stubGlobal('localStorage', { getItem: (k: string) => guardado.get(k) ?? null, setItem: (k: string, v: string) => guardado.set(k, v) })

const { cambiarPreferencia, idioma, preferenciaIdioma, t } = await import('./index')
const { CLAVES } = await import('../lib/storage')

afterEach(() => cambiarPreferencia('es'))

describe('i18n', () => {
  it('cambiar la preferencia cambia el idioma, lo guarda y traduce', () => {
    cambiarPreferencia('en')
    expect(idioma.value).toBe('en')
    expect(preferenciaIdioma.value).toBe('en')
    expect(guardado.get(CLAVES.idioma)).toBe('en')
    expect(t('comun.cerrar')).toBe('Close')
    cambiarPreferencia('es')
    expect(t('comun.cerrar')).toBe('Cerrar')
  })

  it('aplica el idioma al lang del documento', () => {
    const doc = { documentElement: { lang: '' } }
    vi.stubGlobal('document', doc)
    cambiarPreferencia('en')
    expect(doc.documentElement.lang).toBe('en')
    cambiarPreferencia('es')
    expect(doc.documentElement.lang).toBe('es')
    vi.stubGlobal('document', undefined)
  })
})
