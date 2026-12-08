import { describe, expect, it } from 'vitest'

/**
 * Tests de arquitectura del front. Cada allowlist lista la deuda actual y solo
 * puede achicarse: si un archivo sale de la lista, el test obliga a sacarlo.
 */

const crudas = import.meta.glob(['./**/*.{ts,vue}', '!./**/*.test.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const FUENTES: [string, string][] = Object.entries(crudas).map(([p, src]) => [p.replace(/^\.\//, ''), src])

function sinComentarios(src: string): string {
  return src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')
}

function guion(src: string, archivo: string): string {
  if (!archivo.endsWith('.vue')) return src
  return [...src.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n')
}

function resolver(desde: string, destino: string, existentes: Set<string>): string | null {
  const partes = desde.split('/').slice(0, -1)
  for (const seg of destino.split('/')) {
    if (seg === '..') partes.pop()
    else if (seg !== '.') partes.push(seg)
  }
  const base = partes.join('/')
  for (const cand of [base, `${base}.ts`, `${base}.vue`, `${base}/index.ts`]) if (existentes.has(cand)) return cand
  return null
}

function grafo(): Map<string, Set<string>> {
  const existentes = new Set(FUENTES.map(([f]) => f))
  const g = new Map<string, Set<string>>()
  const importa = /(?:\bfrom\s*|\bimport\s*\(\s*|^\s*import\s+)['"](\.{1,2}\/[^'"]+)['"]/gm
  for (const [f, src] of FUENTES) {
    const salidas = new Set<string>()
    for (const m of guion(sinComentarios(src), f).matchAll(importa)) {
      const r = resolver(f, m[1], existentes)
      if (r && r !== f) salidas.add(r)
    }
    g.set(f, salidas)
  }
  return g
}

/** Componentes fuertemente conexos de más de un archivo (Tarjan). */
function ciclos(g: Map<string, Set<string>>): string[][] {
  let n = 0
  const idx = new Map<string, number>()
  const low = new Map<string, number>()
  const pila: string[] = []
  const enPila = new Set<string>()
  const res: string[][] = []
  const visitar = (v: string) => {
    idx.set(v, n); low.set(v, n); n++
    pila.push(v); enPila.add(v)
    for (const w of g.get(v) ?? []) {
      if (!idx.has(w)) { visitar(w); low.set(v, Math.min(low.get(v)!, low.get(w)!)) }
      else if (enPila.has(w)) low.set(v, Math.min(low.get(v)!, idx.get(w)!))
    }
    if (low.get(v) === idx.get(v)) {
      const comp: string[] = []
      let w: string
      do { w = pila.pop()!; enPila.delete(w); comp.push(w) } while (w !== v)
      if (comp.length > 1) res.push(comp.sort())
    }
  }
  for (const v of g.keys()) if (!idx.has(v)) visitar(v)
  return res.sort((a, b) => a[0].localeCompare(b[0]))
}

// Sin ciclos de import: la lista queda vacía y no debe crecer (D12).
const CICLOS_PERMITIDOS: string[][] = []

// fetch( solo en el cliente HTTP (api/cliente.ts). Única excepción: el aviso de presencia, que va con keepalive.
const FETCH_PERMITIDO_FUERA_DE_CLIENTE = ['api/http.ts'] // aviso de presencia: keepalive, sin seguimiento ni 401

// localStorage solo en lib/storage.ts. Estos archivos lo tocan directo; la lista se achica en C9.
const LOCALSTORAGE_PERMITIDO_FUERA_DE_STORAGE: string[] = []

function archivosCon(patron: RegExp, dueno: string): string[] {
  return FUENTES.filter(([f, src]) => f !== dueno && patron.test(sinComentarios(src))).map(([f]) => f).sort()
}

// tools/*.mjs importan código del front (los íconos PWA): un export borrado como "sin uso" las rompe.
const herramientas = import.meta.glob('../../tools/*.mjs', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('arquitectura del front', () => {
  it('lo que tools/ importa del front sigue exportado', () => {
    const faltan: string[] = []
    for (const [t, src] of Object.entries(herramientas)) {
      for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*'\.\.\/frontend\/src\/([^']+?)(?:\.ts)?'/g)) {
        const fuente = FUENTES.find(([f]) => f === `${m[2]}.ts`)?.[1] ?? ''
        for (const nombre of m[1].split(',').map((x) => x.trim()).filter(Boolean)) {
          if (!new RegExp(`export\\s+(?:const|function|let|class|type|interface)\\s+${nombre}\\b`).test(fuente)) faltan.push(`${t}: ${nombre}`)
        }
      }
    }
    expect(Object.keys(herramientas).length).toBeGreaterThan(0)
    expect(faltan).toEqual([])
  })

  it('no hay ciclos de import nuevos (ni quedan en la lista ciclos ya rotos)', () => {
    expect(ciclos(grafo())).toEqual(CICLOS_PERMITIDOS)
  })

  it('fetch( solo en el cliente HTTP (api/cliente.ts)', () => {
    expect(archivosCon(/\bfetch\(/, 'api/cliente.ts')).toEqual([...FETCH_PERMITIDO_FUERA_DE_CLIENTE].sort())
  })

  it('localStorage solo en lib/storage.ts', () => {
    expect(archivosCon(/\blocalStorage\b/, 'lib/storage.ts')).toEqual([...LOCALSTORAGE_PERMITIDO_FUERA_DE_STORAGE].sort())
  })

  it("el texto 'Se cortó la conexión con el servidor' vive solo en el catálogo (i18n/es/compartido.ts)", () => {
    expect(archivosCon(/['"`]Se cortó la conexión con el servidor['"`]/, 'i18n/es/compartido.ts')).toEqual([])
  })

  it("la clave 'compartido.errores.seCorto' se usa solo desde lib/errores.ts (seCorto)", () => {
    expect(archivosCon(/compartido\.errores\.seCorto/, 'lib/errores.ts')).toEqual([])
  })
})
