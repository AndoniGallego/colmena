import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('./storage', () => ({ loadTheme: () => 'dark', saveTheme: vi.fn() }))
vi.mock('../motion', () => ({ isSoft: () => true }))

function docFalso() {
  const metas = [0, 1].map(() => {
    const attrs: Record<string, string> = {}
    return { setAttribute: (k: string, v: string) => (attrs[k] = v), attrs }
  })
  return {
    metas,
    doc: {
      documentElement: { dataset: {} as Record<string, string>, style: { setProperty: () => {} } },
      querySelectorAll: () => metas,
    },
  }
}

describe('setTheme', () => {
  beforeEach(() => {
    vi.stubGlobal('innerWidth', 100)
    vi.stubGlobal('innerHeight', 100)
  })

  it('actualiza las dos metas theme-color', async () => {
    const { doc, metas } = docFalso()
    const { setTheme } = await import('./theme')
    vi.stubGlobal('document', doc)
    setTheme('light')
    expect(doc.documentElement.dataset.theme).toBe('light')
    expect(metas.map((m) => m.attrs.content)).toEqual(['#f3f5f1', '#f3f5f1'])
  })
})

describe('arranque', () => {
  it('main.ts sincroniza las metas con el tema guardado', () => {
    const main = readFileSync(new URL('../main.ts', import.meta.url).pathname, 'utf8')
    expect(main).toMatch(/sincronizarThemeColor\(\s*temaInicial\s*\)/)
  })
})
