import { beforeEach, describe, expect, it, vi } from 'vitest'

const { postCambiarAtajoPc, getAtajosPc } = vi.hoisted(() => ({ postCambiarAtajoPc: vi.fn(), getAtajosPc: vi.fn() }))
vi.mock('../api/atajosPcApi', async (orig) => ({ ...(await orig<typeof import('../api/atajosPcApi')>()), postCambiarAtajoPc, getAtajosPc }))

import { i18n } from '../i18n'
import { aplicarAtajosPc, atajosPc, cambiarAtajoPc, cargarAtajosPc } from './atajosPc'

i18n.global.locale.value = 'es'

const FILAS = [
  { accion: 'notas', atajo: 'Ctrl+Alt+N', defecto: 'Ctrl+Alt+N', ocupado: false },
  { accion: 'notch', atajo: 'Ctrl+Alt+M', defecto: 'Ctrl+Alt+M', ocupado: false },
  { accion: 'colmena', atajo: 'Ctrl+Alt+C', defecto: 'Ctrl+Alt+C', ocupado: false },
  { accion: 'guia', atajo: 'Ctrl+Alt+G', defecto: 'Ctrl+Alt+G', ocupado: false },
]

beforeEach(() => {
  postCambiarAtajoPc.mockReset()
  getAtajosPc.mockReset()
  aplicarAtajosPc({ conectada: true, atajos: FILAS })
})

describe('atajosPc', () => {
  it('aplica lo que llega por SSE', () => {
    aplicarAtajosPc({ conectada: false, atajos: FILAS })
    expect(atajosPc.value.conectada).toBe(false)
    expect(atajosPc.value.atajos).toHaveLength(4)
  })

  it('carga el estado inicial', async () => {
    getAtajosPc.mockResolvedValue({ conectada: true, atajos: null })
    await cargarAtajosPc()
    expect(atajosPc.value).toEqual({ conectada: true, atajos: null })
  })

  it('una carga que falla deja lo que había', async () => {
    getAtajosPc.mockRejectedValue(new Error('x'))
    await cargarAtajosPc()
    expect(atajosPc.value.atajos).toHaveLength(4)
  })

  it('ok devuelve null y aplica el atajo al toque', async () => {
    postCambiarAtajoPc.mockResolvedValue({ codigo: 'ok', activo: 'Ctrl+Alt+K' })
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toBeNull()
    expect(atajosPc.value.atajos?.[0].atajo).toBe('Ctrl+Alt+K')
    expect(atajosPc.value.atajos?.[1].atajo).toBe('Ctrl+Alt+M')
  })

  it('ocupado dice cuál queda y lo aplica', async () => {
    postCambiarAtajoPc.mockResolvedValue({ codigo: 'ocupado', activo: 'Ctrl+Alt+B' })
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toBe('Lo usa otro programa: queda Ctrl+Alt+B')
    expect(atajosPc.value.atajos?.[0].atajo).toBe('Ctrl+Alt+B')
  })

  it('ocupado muestra la combinación con las teclas traducidas, en es y en', async () => {
    postCambiarAtajoPc.mockResolvedValue({ codigo: 'ocupado', activo: 'Ctrl+Shift+Space' })
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toBe('Lo usa otro programa: queda Ctrl+Shift+Espacio')
    postCambiarAtajoPc.mockResolvedValue({ codigo: 'ocupado', activo: 'Ctrl+Alt+ArrowUp' })
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toBe('Lo usa otro programa: queda Ctrl+Alt+↑')
    i18n.global.locale.value = 'en'
    postCambiarAtajoPc.mockResolvedValue({ codigo: 'ocupado', activo: 'Ctrl+Shift+Space' })
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toContain('Ctrl+Shift+Space')
    i18n.global.locale.value = 'es'
  })

  it('duplicado nombra la otra acción y no toca la fila', async () => {
    postCambiarAtajoPc.mockResolvedValue({ codigo: 'duplicado', otra: 'guia' })
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+G')).toBe('Ya lo usa Exploradora')
    expect(atajosPc.value.atajos?.[0].atajo).toBe('Ctrl+Alt+N')
  })

  it('los demás códigos', async () => {
    const casos: [string, string][] = [
      ['vencido', 'La PC no contestó'],
      ['invalido', 'Esa combinación no sirve'],
      ['sin_pc', 'Abrí Colmena en la PC para cambiarlos'],
      ['en_curso', 'Hay otro cambio en curso: probá en un rato'],
      ['fallo_pc', 'No pude cambiarlo en la PC'],
      ['raro', 'No pude cambiarlo en la PC'],
    ]
    for (const [codigo, texto] of casos) {
      postCambiarAtajoPc.mockResolvedValue({ codigo })
      expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toBe(texto)
    }
  })

  it('un error de red también devuelve texto', async () => {
    postCambiarAtajoPc.mockRejectedValue(new Error('x'))
    expect(await cambiarAtajoPc('notas', 'Ctrl+Alt+K')).toBe('No pude cambiarlo en la PC')
  })
})
