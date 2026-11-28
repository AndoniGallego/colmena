import { drawMermaid, showDoc } from './render'
import { loadMermaid } from './lazy'

/** Entrada del visor aislado de markdown (sin CDN): lee el texto embebido y lo dibuja. Mermaid se pide solo si hace falta. */
async function start() {
  const root = document.getElementById('md')
  const data = document.getElementById('md-data')
  if (!root || !data?.textContent) return
  let text = ''
  try {
    text = String(JSON.parse(data.textContent).text ?? '')
  } catch {
    root.textContent = 'No pude leer el archivo.'
    return
  }
  showDoc(root, text)
  if (!root.querySelector('.md-mermaid')) return
  try {
    const mermaid = await loadMermaid(root.dataset.mermaid ?? '', document)
    const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches
    mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', htmlLabels: false, flowchart: { htmlLabels: false }, theme: dark ? 'dark' : 'default' })
    await drawMermaid(root, mermaid)
  } catch {
    root.querySelectorAll('.md-mermaid').forEach((b) => b.classList.add('md-mermaid-error'))
  }
}

void start()
