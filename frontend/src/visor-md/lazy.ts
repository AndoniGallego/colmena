/** Mermaid va en su propio script (pesa ~4 MB): solo se pide cuando el .md trae un bloque mermaid. */
export function loadMermaid(url: string, doc: Document): Promise<any> {
  if (!url) return Promise.reject(new Error('sin url de mermaid'))
  return new Promise((resolve, reject) => {
    const s = doc.createElement('script')
    s.src = url
    s.async = true
    s.addEventListener('load', () => {
      const api = (window as any).__mermaid
      api ? resolve(api) : reject(new Error('mermaid no quedó disponible'))
    })
    s.addEventListener('error', () => reject(new Error('no pude cargar mermaid')))
    doc.head.appendChild(s)
  })
}
