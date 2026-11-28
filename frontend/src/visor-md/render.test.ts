// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { drawMermaid, renderDoc, showDoc } from './render'

describe('visor de markdown', () => {
  it('el HTML crudo del md no aparece como nodo', () => {
    const root = document.createElement('main')
    showDoc(root, 'hola <script>window.__x=1</script> <img src=x onerror="window.__x=1"> <b>negrita</b>')
    expect(root.querySelector('script, img, b')).toBeNull()
    expect(root.textContent).toContain('<script>')
    expect((window as any).__x).toBeUndefined()
  })

  it('un bloque mermaid queda marcado y el resto del código sigue como código', () => {
    const html = renderDoc('```mermaid\ngraph TD; A-->B\n```\n\n```js\nlet a = 1\n```')
    const root = document.createElement('div')
    root.innerHTML = html
    expect(root.querySelectorAll('.md-mermaid').length).toBe(1)
    expect(root.querySelector('.md-mermaid code')?.textContent).toBe('graph TD; A-->B\n')
    expect(root.querySelectorAll('pre.md-code').length).toBe(2)
  })

  it('un diagrama válido se reemplaza por el SVG', async () => {
    const root = document.createElement('main')
    showDoc(root, '```mermaid\ngraph TD; A-->B\n```')
    const api = { render: vi.fn(async () => ({ svg: '<svg id="ok"></svg>' })) }
    await drawMermaid(root, api)
    expect(api.render).toHaveBeenCalledOnce()
    expect(root.querySelector('.md-mermaid svg#ok')).not.toBeNull()
    expect(root.querySelector('.md-mermaid code')).toBeNull()
  })

  it('un diagrama roto deja el código visible y no rompe la página', async () => {
    const root = document.createElement('main')
    showDoc(root, 'antes\n\n```mermaid\ngraph TD; A--->\n```\n\ndespués')
    const api = { render: vi.fn(async () => { throw new Error('Parse error') }) }
    await expect(drawMermaid(root, api)).resolves.toBeUndefined()
    expect(root.querySelector('.md-mermaid code')?.textContent).toContain('graph TD')
    expect(root.querySelector('.md-mermaid')?.classList.contains('md-mermaid-error')).toBe(true)
    expect(root.textContent).toContain('después')
  })

  it('un svg con script que devuelve mermaid se limpia', async () => {
    const root = document.createElement('main')
    showDoc(root, '```mermaid\ngraph TD; A-->B\n```')
    await drawMermaid(root, { render: async () => ({ svg: '<svg><script>window.__y=1</script><g id="g"></g></svg>' }) })
    expect(root.querySelector('script')).toBeNull()
    expect(root.querySelector('g#g')).not.toBeNull()
  })
})
