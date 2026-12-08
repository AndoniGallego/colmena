import { describe, expect, it } from 'vitest'
import { esperarVideo, type VideoEstado } from './videoPrep'

const seq = (...items: VideoEstado[]) => {
  const pedidos: string[] = []
  const get = async (id: string) => (pedidos.push(id), items.shift()!)
  return { get, pedidos }
}
const sinPausa = async () => {}

describe('esperarVideo', () => {
  it('reports progress until the video is ready', async () => {
    const { get, pedidos } = seq(
      { estado: 'preparando', progreso: 0.2 },
      { estado: 'preparando', progreso: 0.6 },
      { estado: 'listo', progreso: 1 },
    )
    const vistos: number[] = []
    await esperarVideo('v.mov', (p) => vistos.push(p), new AbortController().signal, get, sinPausa)
    expect(vistos).toEqual([0.2, 0.6, 1])
    expect(pedidos).toEqual(['v.mov', 'v.mov', 'v.mov'])
  })

  it('fails with the server message', async () => {
    const { get } = seq({ estado: 'preparando', progreso: 0.1 }, { estado: 'error', progreso: 0, error: 'el video supera los 10 minutos' })
    await expect(esperarVideo('v.mov', () => {}, new AbortController().signal, get, sinPausa)).rejects.toThrow('el video supera los 10 minutos')
  })

  it('stops asking once aborted', async () => {
    const ctl = new AbortController()
    const { get, pedidos } = seq({ estado: 'preparando', progreso: 0.1 }, { estado: 'listo', progreso: 1 })
    const pausa = async () => ctl.abort()
    await expect(esperarVideo('v.mov', () => {}, ctl.signal, get, pausa)).rejects.toMatchObject({ name: 'AbortError' })
    expect(pedidos).toHaveLength(1)
  })

  it('waits longer between asks as time goes by', async () => {
    const { get } = seq(
      ...Array.from({ length: 6 }, () => ({ estado: 'preparando', progreso: 0.1 }) as VideoEstado),
      { estado: 'listo', progreso: 1 },
    )
    const pausas: number[] = []
    await esperarVideo('v.mov', () => {}, new AbortController().signal, get, async (ms) => void pausas.push(ms))
    expect(pausas[0]).toBeLessThan(pausas[pausas.length - 1])
    expect(Math.max(...pausas)).toBeLessThanOrEqual(4000)
  })
})
