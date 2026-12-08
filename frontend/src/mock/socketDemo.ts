import type { WebSocketLike } from '../lib/vivo'
import { textoPantalla } from './mockTerminales'

const COLUMNAS = 100
const FILAS = 30

function paneDe(url: string): string {
  const m = /\/api\/terminal\/([^/?]+)\/vivo/.exec(url)
  if (!m) return ''
  try {
    return decodeURIComponent(m[1]!)
  } catch {
    return m[1]!
  }
}

export function crearSocketDemo(url: string): WebSocketLike {
  const texto = textoPantalla(paneDe(url)) ?? '$ '
  let cerrado = false
  const s: WebSocketLike = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    readyState: 1,
    send() {},
    close() {
      if (cerrado) return
      cerrado = true
      s.readyState = 3
      s.onclose?.({ code: 1000 })
    },
  }
  queueMicrotask(() => {
    if (cerrado) return
    s.onopen?.(new Event('open'))
    s.onmessage?.({ data: JSON.stringify({ tipo: 'foto', columnas: COLUMNAS, filas: FILAS, texto }) })
  })
  return s
}
