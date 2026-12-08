import { LEGACY_FENCE } from './legado'

/** Único lector de bloques ```tipo de los mensajes: segments (tarjetas), preview (texto plano) y biblioteca lo usan. */

/** Tipos de bloque con tarjeta propia (más el nombre viejo de los diagramas). */
export const TIPOS_TARJETA = ['opciones', 'diagrama', 'pregunta', 'aviso', 'estado', 'pruebas', 'comando', 'formulario', 'plan', 'kanban', 'timeline', 'grafico', LEGACY_FENCE] as const
const ALTERNATIVA = TIPOS_TARJETA.join('|')
const TIPO_RE = new RegExp(`^(${ALTERNATIVA})\\b`, 'i')

export function lenientJson(src: string): unknown {
  const body = src.trim()
  try {
    return JSON.parse(body)
  } catch {
    /* try to repair the usual LLM slips */
  }
  const repaired = body
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
  try {
    return JSON.parse(repaired)
  } catch {
    return undefined
  }
}

export interface Bloque {
  /** Tipo tal como se escribió, en minúsculas (puede ser el nombre viejo de los diagramas). */
  fuente: string
  /** Primer carácter de la línea de apertura (con su sangría). */
  inicio: number
  cuerpoInicio: number
  /** Fin del cuerpo: el salto de línea previo al cierre, o el final del texto si no cerró. */
  cuerpoFin: number
  /** Fin del bloque, tras el cierre; el final del texto si no cerró. */
  fin: number
  cerrado: boolean
}

const sangria = (s: string) => s.replace(/\t/g, '    ').length

/** Tramos [inicio, fin) de los bloques de código comunes (```, ````, ~~~ sin tipo de tarjeta); igual que
 * comando_sesion.zonas_codigo en el backend. Los bloques de tarjeta se saltean enteros. */
export function zonasCodigo(text: string): [number, number][] {
  const zonas: [number, number][] = []
  let abierto: { ch: string; n: number; inicio: number; comun: boolean } | null = null
  let pos = 0
  for (const linea of text.split('\n')) {
    const inicio = pos
    pos += linea.length + 1
    if (!abierto) {
      const m = /^( {0,3})(`{3,}|~{3,})[ \t]*(.*)$/.exec(linea)
      if (m && !(m[2][0] === '`' && m[3].includes('`'))) abierto = { ch: m[2][0], n: m[2].length, inicio, comun: !TIPO_RE.test(m[3]) }
      continue
    }
    const m = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(linea)
    if (m && m[1][0] === abierto.ch && m[1].length >= abierto.n) {
      if (abierto.comun) zonas.push([abierto.inicio, pos])
      abierto = null
    }
  }
  if (abierto?.comun) zonas.push([abierto.inicio, text.length])
  return zonas
}

/**
 * Bloques de tarjeta de primer nivel, en orden. Un bloque sin cierre llega hasta el final (y es el último).
 * Un ```comando citado dentro de otro bloque de código o con sangría de código no es un pedido (como en el backend).
 */
export function bloquesDeTarjeta(text: string, tipos: readonly string[] = TIPOS_TARJETA): Bloque[] {
  const alt = tipos.join('|')
  const abre = new RegExp(`(^|\\n)[ \\t]*(\`{3,}|~{3,})[ \\t]*(${alt})\\b[^\\n]*\\n`, 'gi')
  const out: Bloque[] = []
  let pos = 0
  let zonas: [number, number][] | null = null
  for (;;) {
    abre.lastIndex = pos
    const m = abre.exec(text)
    if (!m) return out
    const fuente = m[3].toLowerCase()
    const inicio = m.index + m[1].length
    if (fuente === 'comando') {
      zonas ??= zonasCodigo(text)
      const cerca = m.index + m[0].indexOf(m[2], m[1].length)
      if (sangria(text.slice(inicio, cerca)) >= 4 || zonas.some(([a, b]) => a <= inicio && inicio < b)) {
        pos = m.index + m[0].length - 1
        continue
      }
    }
    const fence = m[2]
    const cuerpoInicio = m.index + m[0].length
    const cierre = new RegExp(`\\n[ \\t]*${fence[0] === '`' ? '`' : '~'}{${fence.length},}[ \\t]*(?=\\n|$)`, 'g')
    cierre.lastIndex = cuerpoInicio - 1
    const c = cierre.exec(text)
    if (!c) {
      out.push({ fuente, inicio, cuerpoInicio, cuerpoFin: text.length, fin: text.length, cerrado: false })
      return out
    }
    const fin = c.index + c[0].length
    out.push({ fuente, inicio, cuerpoInicio, cuerpoFin: Math.max(cuerpoInicio, c.index), fin, cerrado: true })
    pos = fin
  }
}
