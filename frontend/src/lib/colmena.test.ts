import { describe, expect, it } from 'vitest'
import * as colmena from './colmena'
import { hexPoints, iconSvg, panalGeo } from './colmena'

describe('geometría de Colmena', () => {
  it('el panal tiene centro y seis celdas que no se pisan y entran en el cuadro', () => {
    const g = panalGeo()
    expect(g.ring).toHaveLength(6)
    const all = [g.center, ...g.ring]
    for (const a of all)
      for (const b of all) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(Math.sqrt(3) * g.r)
    for (const c of all) for (const p of hexPoints(c.x, c.y, g.r)) expect(p.x > 0 && p.x < 64 && p.y > 0 && p.y < 64).toBe(true)
  })

  it('el anillo arranca arriba a la derecha y sigue el reloj', () => {
    const [a, b, c] = panalGeo().ring
    expect(a.x).toBeGreaterThan(32)
    expect(a.y).toBeLessThan(32)
    expect(b.y).toBeCloseTo(32, 5)
    expect(c.y).toBeGreaterThan(32)
  })
})

// El logo es uno solo (el panal): los íconos salen de él, sin variantes.
describe('íconos', () => {
  it('el ícono es el panal: siete celdas, tres del anillo encendidas', () => {
    const svg = iconSvg()
    expect(svg.match(/<path d=/g)).toHaveLength(7)
    expect(svg.match(/fill="#c6f25e"/g)).toHaveLength(3)
  })

  it('no quedan variantes del logo', () => {
    expect(Object.keys(colmena)).not.toContain('LOGO_VARIANTS')
    expect(Object.keys(colmena)).not.toContain('abejaGeo')
    expect(Object.keys(colmena)).not.toContain('monoGeo')
  })
})
