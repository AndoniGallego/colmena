import MarkdownIt from 'markdown-it'
import DOMPurify from 'dompurify'
import { applyBaseRules, SANITIZE } from '../lib/markdown'

/** Lo mínimo que se le pide a Mermaid, para poder inyectarlo en los tests. */
export interface MermaidApi {
  render(id: string, source: string): Promise<{ svg: string }>
}

const md = new MarkdownIt({ html: false, linkify: true, breaks: false, typographer: false })
applyBaseRules(md)
const baseFence = md.renderer.rules.fence!
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const t = tokens[idx]
  const inner = baseFence(tokens, idx, options, env, self)
  return t.info.trim().split(/\s+/)[0] === 'mermaid' ? `<div class="md-mermaid">${inner}</div>` : inner
}
md.renderer.rules.image = (tokens, idx) => {
  const alt = tokens[idx].content.trim()
  return md.utils.escapeHtml(alt ? `[imagen: ${alt}]` : '[imagen]')
}

export function renderDoc(text: string): string {
  return DOMPurify.sanitize(md.render(text), SANITIZE)
}

export function showDoc(root: HTMLElement, text: string): void {
  root.innerHTML = renderDoc(text)
}

const SVG_SANITIZE = {
  USE_PROFILES: { svg: true, svgFilters: true, html: true },
  FORBID_TAGS: ['script'],
}

let counter = 0

/** Dibuja cada bloque mermaid; si uno falla se queda el código a la vista y se sigue con el resto. */
export async function drawMermaid(root: HTMLElement, api: MermaidApi): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('.md-mermaid'))
  for (const block of blocks) {
    const source = block.querySelector('code')?.textContent ?? ''
    const id = `mmd-${++counter}`
    try {
      const { svg } = await api.render(id, source)
      block.innerHTML = DOMPurify.sanitize(svg, SVG_SANITIZE)
    } catch {
      block.classList.add('md-mermaid-error')
      document.getElementById(id)?.remove()
      document.getElementById(`d${id}`)?.remove()
    }
  }
}
