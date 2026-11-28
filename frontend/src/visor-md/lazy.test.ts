// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { loadMermaid } from './lazy'

describe('carga perezosa de mermaid', () => {
  it('suma un script con la url pedida y devuelve window.__mermaid al cargar', async () => {
    const api = { render: async () => ({ svg: '' }), initialize: () => {} }
    const p = loadMermaid('/_visor/mermaid-abc.js', document)
    const s = document.querySelector('script[src="/_visor/mermaid-abc.js"]') as HTMLScriptElement
    expect(s).not.toBeNull()
    ;(window as any).__mermaid = api
    s.dispatchEvent(new Event('load'))
    await expect(p).resolves.toBe(api)
  })

  it('si el script no carga, rechaza', async () => {
    const p = loadMermaid('/_visor/mermaid-roto.js', document)
    document.querySelector('script[src="/_visor/mermaid-roto.js"]')!.dispatchEvent(new Event('error'))
    await expect(p).rejects.toThrow()
  })

  it('sin url rechaza sin tocar el documento', async () => {
    const antes = document.scripts.length
    await expect(loadMermaid('', document)).rejects.toThrow()
    expect(document.scripts.length).toBe(antes)
  })
})
