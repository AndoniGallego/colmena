import { baseCompile } from '@intlify/message-compiler'
import { describe, expect, it } from 'vitest'
import { en, es } from './catalogos'

type Arbol = { [k: string]: string | Arbol }
function hojas(o: Arbol, pre = ''): [string, string][] {
  return Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[pre + k, v] as [string, string]] : hojas(v, `${pre}${k}.`)))
}

const ES = hojas(es as Arbol)
const EN = hojas(en as unknown as Arbol)

describe('catálogos', () => {
  it('inglés tiene exactamente las claves de castellano', () => {
    expect(EN.map(([k]) => k).sort()).toEqual(ES.map(([k]) => k).sort())
  })

  it('ningún texto queda vacío', () => {
    expect([...ES, ...EN].filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([])
  })

  it.each([...ES.map(([k, v]) => ['es', k, v]), ...EN.map(([k, v]) => ['en', k, v])])('%s %s compila', (_i, _k, v) => {
    const errores: string[] = []
    baseCompile(v, { onError: (e) => errores.push(e.message) })
    expect(errores).toEqual([])
  })

  it('los valores {x} de cada texto son los mismos en los dos idiomas', () => {
    const vars = (v: string) => [...v.matchAll(/\{\s*(\w+)\s*\}/g)].map((m) => m[1]).sort()
    const enMap = new Map(EN)
    const distintos = ES.filter(([k, v]) => enMap.has(k) && vars(v).join() !== vars(enMap.get(k)!).join()).map(([k]) => k)
    expect(distintos).toEqual([])
  })
})
