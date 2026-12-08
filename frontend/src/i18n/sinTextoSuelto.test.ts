import { describe, expect, it } from 'vitest'
import { PENDIENTES } from './pendientes'
import { textoSuelto } from './textoSuelto'

const fuentes = import.meta.glob('../**/*.vue', { query: '?raw', import: 'default', eager: true }) as Record<string, string>
const archivos = Object.entries(fuentes).map(([f, src]) => [f.replace(/^\.\.\//, ''), src] as const)

// Un componente migrado (o nuevo) no vuelve a tener texto escrito a mano: sale de los catálogos de src/i18n.
describe('sin texto suelto en los componentes', () => {
  it('encuentra componentes', () => {
    expect(archivos.length).toBeGreaterThan(100)
  })

  it('fuera de la lista de pendientes, ningún .vue tiene texto suelto', () => {
    const conTexto = archivos
      .filter(([f]) => !PENDIENTES.has(f))
      .map(([f, src]) => [f, textoSuelto(src)] as const)
      .filter(([, t]) => t.length)
      .map(([f, t]) => `${f}: ${t.slice(0, 3).join(' | ')}`)
    expect(conTexto).toEqual([])
  })

  it('la lista de pendientes no tiene archivos ya migrados ni que no existen', () => {
    const porNombre = new Map(archivos)
    const sobran = [...PENDIENTES].filter((f) => !porNombre.has(f) || !textoSuelto(porNombre.get(f)!).length)
    expect(sobran).toEqual([])
  })
})
