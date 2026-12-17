import { describe, expect, it } from 'vitest'
import type { RegistroPermiso } from '../api/types'
import { filasHistorial } from './permisosHistorial'

const h = '2026-11-14T10:00:00Z'

describe('filasHistorial', () => {
  it('muestra quién decidió, con filas viejas y desconocidas', () => {
    const f = filasHistorial([
      { quien: 'centinela', decision: 'permitir', herramienta: 'Bash', hora: h },
      { herramienta: 'Edit', hora: h } as RegistroPermiso,
    ])
    expect(f.map((x) => x.quien)).toEqual(['Centinela (antes)', '—'])
  })

  it('las decisiones del usuario salen como "Vos" con el texto de la decisión', () => {
    const [a, b, c] = filasHistorial([
      { quien: 'usuario', decision: 'rechazar', herramienta: 'Bash', entrada: { command: 'rm -rf x' }, hora: h, sesion: 'Tienda · Back' },
      { quien: 'usuario', decision: 'siempre', herramienta: 'Edit', entrada: { file_path: '/a/b.php' }, hora: h },
      { quien: 'politica', categoria: 'auto', herramienta: 'Read', hora: h, session_id: 'abcdefghijkl' },
    ])
    expect(a).toMatchObject({ quien: 'Vos', decision: 'Rechazado', herramienta: 'Bash', detalle: 'rm -rf x', sesion: 'Tienda · Back' })
    expect(b).toMatchObject({ decision: 'Permitido siempre', detalle: '/a/b.php' })
    expect(c).toMatchObject({ quien: 'Política (antes)', decision: 'Aprobado', sesion: 'abcdefgh' })
  })

  it('no rompe con filas sin hora, sin herramienta o con entrada rara', () => {
    const f = filasHistorial([{ quien: 'zzz' as never, entrada: { command: 5 } } as RegistroPermiso, { hora: 'no-es-fecha' } as RegistroPermiso])
    expect(f).toHaveLength(2)
    expect(f[0]).toMatchObject({ quien: '—', herramienta: '', detalle: '', hora: '', sesion: '—' })
    expect(f[1].hora).toBe('')
  })

  it('la hora sale en es-AR (día/mes y 24 h, sin coma) y sin decisión dice "Sin decisión"', () => {
    const local = new Date(2026, 10, 28, 11, 33).toISOString()
    const f = filasHistorial([{ herramienta: 'Edit', hora: local } as RegistroPermiso, { quien: 'usuario', decision: 'permitir', hora: new Date(2026, 10, 3, 15, 5).toISOString() } as RegistroPermiso])
    expect(f[0].hora).toBe('28/11 11:33')
    expect(f[1].hora).toBe('03/11 15:05')
    expect(f[0].decision).toBe('Sin decisión')
  })

  it('un pedido descartado sale como Colmena y "Fue a la terminal"', () => {
    const [f] = filasHistorial([{ quien: 'colmena', decision: 'descartado', herramienta: 'Bash', entrada: { command: 'glab mr note 1' }, hora: h }])
    expect(f).toMatchObject({ quien: 'Colmena', decision: 'Fue a la terminal', detalle: 'glab mr note 1' })
  })
})
