import { describe, expect, it } from 'vitest'
import { sincronizarThemeColor } from './themeColor'

function docFalso(n = 2) {
  const metas = Array.from({ length: n }, () => {
    const attrs: Record<string, string> = {}
    return { setAttribute: (k: string, v: string) => (attrs[k] = v), attrs }
  })
  const doc = { querySelectorAll: (sel: string) => (sel === 'meta[name="theme-color"]' ? metas : []) }
  return { doc: doc as unknown as Document, metas }
}

describe('sincronizarThemeColor', () => {
  it('pone el fondo del tema en las dos metas', () => {
    const { doc, metas } = docFalso()
    sincronizarThemeColor('light', doc)
    expect(metas.map((m) => m.attrs.content)).toEqual(['#f3f5f1', '#f3f5f1'])
    sincronizarThemeColor('dark', doc)
    expect(metas.map((m) => m.attrs.content)).toEqual(['#0c0e0d', '#0c0e0d'])
  })
})
