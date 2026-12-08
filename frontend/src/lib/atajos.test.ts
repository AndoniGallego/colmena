import { describe, expect, it } from 'vitest'
import { ATAJOS } from './atajos'

describe('ATAJOS', () => {
  it('no tiene teclas vacías ni textos vacíos', () => {
    for (const a of ATAJOS) {
      if (a.teclas.length === 0) expect(a.que).toContain('ícono de Colmena')
      for (const t of [...a.teclas, ...(a.tambien ?? [])]) expect(t.trim()).not.toBe('')
      expect(a.que.trim()).not.toBe('')
      expect(a.donde.trim()).not.toBe('')
    }
  })

  it('no repite el mismo atajo en el mismo lugar', () => {
    const vistos = ATAJOS.map((a) => `${a.donde}|${a.teclas.join('+')}`)
    expect(new Set(vistos).size).toBe(vistos.length)
  })

  it('incluye el buscador con Ctrl+K', () => {
    const k = ATAJOS.find((a) => a.que === 'Abrir el buscador')
    expect(k?.teclas).toEqual(['Ctrl', 'K'])
    expect(k?.mod).toBe(true)
  })

  it('los atajos de la app de Windows no están acá: los muestra AtajosPcSection con lo que informa la PC', () => {
    expect(ATAJOS.filter((x) => x.gid === 'windows')).toHaveLength(0)
  })

  it('los editables tienen id conocido', () => {
    const ids = ATAJOS.filter((a) => a.id).map((a) => a.id)
    expect(ids.sort()).toEqual(['buscador', 'comentar', 'crear-terminal', 'dictar', 'minimizar-preguntas', 'proxima-espera'])
  })

  it('Alt+1 a 9 es una fila informativa sin id y Alt+0 es editable', () => {
    const fija = ATAJOS.find((a) => a.que === 'Abrir la sesión 1 a 9 de la tarjeta abierta')
    expect(fija?.id).toBeUndefined()
    expect(fija?.teclas).toEqual(['Alt', '1', '–', '9'])
    const tarjeta = ATAJOS.find((a) => a.que === 'Abrir la tarjeta 1 a 9 del tablero')
    expect(tarjeta?.id).toBeUndefined()
    expect(tarjeta?.teclas).toEqual(['Alt', 'Shift', '1', '–', '9'])
    expect(ATAJOS.find((a) => a.id === 'proxima-espera')?.teclas).toEqual(['Alt', '0'])
  })
})
