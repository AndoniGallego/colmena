import { describe, expect, it } from 'vitest'
import { avisoAppActualizada, textoConsumo, textoRegresion, textoVentana } from './avisoApp'

describe('avisoAppActualizada', () => {
  it('arma un aviso done con el texto que mandó la app', () => {
    const a = avisoAppActualizada('Se actualizó a la versión del 28/11 14:30')
    expect(a).toMatchObject({ kind: 'done', cuerpo: '', session_id: '' })
    expect(a!.titulo).toBe('Se actualizó a la versión del 28/11 14:30 terminó')
    expect(a!.id).toBeLessThan(0)
  })

  it('cada aviso tiene un id distinto', () => {
    expect(avisoAppActualizada('a')!.id).not.toBe(avisoAppActualizada('a')!.id)
  })

  it('saca caracteres de control, recorta espacios y largo', () => {
    const a = avisoAppActualizada('  hola\u0000\n‮mundo  ' + 'x'.repeat(300))
    expect(a!.titulo).not.toMatch(/[\u0000-\u001f‮]/)
    expect(a!.titulo.length).toBeLessThanOrEqual(120 + ' terminó'.length)
    expect(a!.titulo.startsWith('hola mundo')).toBe(true)
  })

  it.each([undefined, null, 5, {}, [], '', '   ', '\u0000\u0001'])('ignora %j', (p) => {
    expect(avisoAppActualizada(p)).toBeNull()
  })
})

describe('textoConsumo', () => {
  it('muestra CPU en porcentaje y RAM en MB', () => {
    expect(textoConsumo({ cpu_pm: 8, ram_mb: 92 })).toBe('0,8 % de CPU · 92 MB')
  })
  it('sin dato, un guion', () => {
    expect(textoConsumo(null)).toBe('Sin datos todavía')
  })
})

describe('textoVentana', () => {
  it('mediana y máximo de los últimos minutos', () => {
    const v = { muestras: 10, cpu_pm_mediana: 8, cpu_pm_max: 25, ram_mb_mediana: 92, ram_mb_max: 110, ts: '' }
    expect(textoVentana(v)).toBe('0,8 % de CPU · 92 MB (máx. 2,5 % · 110 MB)')
  })
  it('sin ventana todavía, lo dice', () => {
    expect(textoVentana(null)).toBe('Se arma a los 10 minutos de arrancar')
  })
})

describe('textoRegresion', () => {
  it('dice cuánto subió la métrica entre versiones', () => {
    const t = textoRegresion({ version: '0.2.0', anterior: '0.1.9', metrica: 'ram_mb', antes: 100, ahora: 160 })
    expect(t).toBe('La versión 0.2.0 usa más memoria que la 0.1.9: 160 MB contra 100 MB.')
  })
  it('para CPU habla de procesador', () => {
    const t = textoRegresion({ version: '0.2.0', anterior: '0.1.9', metrica: 'cpu_pm', antes: 10, ahora: 40 })
    expect(t).toBe('La versión 0.2.0 usa más procesador que la 0.1.9: 4 % contra 1 %.')
  })
})
