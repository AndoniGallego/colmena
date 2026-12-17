import { describe, expect, it } from 'vitest'

const fuentes = import.meta.glob('./es/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('vocabulario en castellano', () => {
  it('dice «Pestaña» y «Espacio», nunca «Tab» ni «Workspace» en un texto de pantalla', () => {
    const malos: string[] = []
    for (const [arch, codigo] of Object.entries(fuentes)) {
      codigo.split('\n').forEach((linea, i) => {
        if (/claves:|Tab o un toque|shift\+tab/.test(linea)) return
        const texto = linea.replace(/\{[^}]*\}/g, "")
        if (/:\s*["'`].*\b(tabs?|workspaces?)\b/i.test(texto)) malos.push(`${arch}:${i + 1}: ${linea.trim()}`)
      })
    }
    expect(malos).toEqual([])
  })

  it('el estado de fondo se llama igual en el tablero, el chat y el celular', () => {
    const todo = Object.values(fuentes).join('\n')
    expect(todo).not.toContain('Esperándote')
  })
})

const fuentesEn = import.meta.glob('./en/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

/** Líneas de texto de pantalla (clave: 'texto') que usan una palabra vieja. Los nombres de clave no cuentan. */
function conPalabra(fs: Record<string, string>, re: RegExp): string[] {
  const malos: string[] = []
  for (const [arch, codigo] of Object.entries(fs)) {
    codigo.split('\n').forEach((linea, i) => {
      const textos = [...linea.matchAll(/:\s*(["'`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2]!.replace(/\{[^}]*\}/g, ''))
      if (textos.some((x) => re.test(x))) malos.push(`${arch}:${i + 1}: ${linea.trim()}`)
    })
  }
  return malos
}

describe('vocabulario de la colmena: reina y abejas', () => {
  it('no dice hija, nieta ni Obrera: todo lo que lanzó la reina es una abeja', () => {
    expect(conPalabra(fuentes, /\b(hijas?|nietas?|obreras?)\b/i)).toEqual([])
  })
  it('en inglés tampoco: daughter, granddaughter, child session ni worker', () => {
    expect(conPalabra(fuentesEn, /\b(daughters?|granddaughters?|child sessions?|(?<!service )workers?)\b/i)).toEqual([])
  })
  it('no quedan textos de pantalla con Herdr (es ni en)', () => {
    expect(conPalabra(fuentes, /\bherdr\b/i)).toEqual([])
    expect(conPalabra(fuentesEn, /\bherdr\b/i)).toEqual([])
  })
  it('se acaban «En segundo plano», «Nueva respuesta» y «Marcada leída» como estados', () => {
    const todo = Object.values(fuentes).join('\n')
    for (const viejo of ['En segundo plano', 'Nueva respuesta', 'Marcada como leída', 'Marcar leído']) expect(todo).not.toContain(viejo)
  })
})

const mocks = import.meta.glob('../mock/*.ts', { query: '?raw', import: 'default', eager: true }) as Record<string, string>

describe('vocabulario en los datos del mock', () => {
  const pares = (codigo: string) => [...codigo.matchAll(/\btx\(\s*(["'`])((?:\\.|(?!\1).)*)\1\s*,\s*(["'`])((?:\\.|(?!\3).)*)\3/g)].map((m) => ({ es: m[2]!, en: m[4]! }))
  it('el castellano del mock no dice Obrera, worker, tab ni workspace', () => {
    const malos: string[] = []
    for (const [arch, codigo] of Object.entries(mocks)) {
      if (arch.endsWith('.test.ts')) continue
      for (const { es } of pares(codigo)) if (/\b(obreras?|workers?|tabs?|workspaces?|hijas?|nietas?)\b/i.test(es)) malos.push(`${arch}: ${es}`)
    }
    expect(malos).toEqual([])
  })
  it('el inglés del mock no dice worker', () => {
    const malos: string[] = []
    for (const [arch, codigo] of Object.entries(mocks)) {
      if (arch.endsWith('.test.ts')) continue
      for (const { en } of pares(codigo)) if (/\b(workers?|daughters?|child sessions?)\b/i.test(en)) malos.push(`${arch}: ${en}`)
    }
    expect(malos).toEqual([])
  })
})
