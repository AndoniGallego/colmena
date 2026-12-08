// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { describe, expect, it } from 'vitest'
import CeldaEstado from './CeldaEstado.vue'
import fuente from './CeldaEstado.vue?raw'

function bloque(inicio: string): string {
  const i = fuente.indexOf(inicio)
  if (i < 0) return ''
  const abre = fuente.indexOf('{', i)
  let d = 1
  let j = abre + 1
  while (j < fuente.length && d > 0) {
    if (fuente[j] === '{') d++
    else if (fuente[j] === '}') d--
    j++
  }
  return fuente.slice(abre + 1, j - 1)
}

describe('CeldaEstado', () => {
  it('toma el tono de estadoVisual', () => {
    const w = mount(CeldaEstado, { props: { status: 'pregunta' } })
    expect(w.get('.celda').attributes('data-st')).toBe('blocked')
  })

  it('mide 8 px por defecto y admite 10', () => {
    expect(mount(CeldaEstado, { props: { status: 'idle' } }).get('.celda').classes()).toContain('s8')
    expect(mount(CeldaEstado, { props: { status: 'idle', size: 10 } }).get('.celda').classes()).toContain('s10')
  })

  it('late si la sesión trabaja y más lento en segundo plano; el resto queda fijo', () => {
    const late = (status: string) => mount(CeldaEstado, { props: { status: status as never } }).get('.celda').attributes('data-late')
    expect(late('working')).toBe('working')
    expect(late('fondo')).toBe('fondo')
    for (const st of ['idle', 'done', 'blocked', 'pregunta', 'unknown']) expect(late(st)).toBe('false')
  })

  it('working y fondo animan con duraciones distintas', () => {
    const dur = (st: string) => bloque(`.celda[data-late='${st}']`).match(/animation:\s*celda-[\w-]+\s+var\((--[\w-]+)\)/)?.[1]
    const tiempo = (v: string) => fuente.match(new RegExp(`${v}:\\s*([\\d.]+)s`))?.[1]
    expect(dur('working')).toBeTruthy()
    expect(dur('fondo')).toBeTruthy()
    expect(tiempo(dur('working')!)).toBe('1.8')
    expect(tiempo(dur('fondo')!)).toBe('2.8')
  })

  it('es un hexágono con clip-path y sube con --mov-asienta', () => {
    expect(fuente).toMatch(/clip-path:\s*polygon\(/)
    expect(fuente).toMatch(/animation-timing-function:\s*var\(--mov-asienta\)/)
  })

  it('el latido es simétrico: vuelve al valor bajo y baja con curva suave', () => {
    const kf = fuente.match(/@keyframes celda-late \{([\s\S]*?\n\})/)?.[1] ?? ''
    expect(kf).toMatch(/0%,\s*100%\s*\{[^}]*scale\(0\.78\)/)
    expect(kf).toMatch(/40%\s*\{[^}]*animation-timing-function:\s*var\(--mov-(sale|entra)\)/)
  })

  it('con movimiento reducido queda quieta', () => {
    expect(bloque('@media (prefers-reduced-motion: reduce)')).toMatch(/animation:\s*none/)
  })

  it('en modo suave queda quieta', () => {
    expect(bloque(":root[data-motion='soft']")).toMatch(/animation:\s*none/)
  })

  it('solo anima transform y opacity', () => {
    const kf = fuente.match(/@keyframes celda-late \{([\s\S]*?\n\})/)?.[1] ?? ''
    expect(kf).not.toBe('')
    expect(kf).not.toMatch(/(width|height|background|box-shadow|filter)\s*:/)
  })
})
