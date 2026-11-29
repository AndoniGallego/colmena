import { describe, expect, it } from 'vitest'
import { MAX_TITULO, largoTitulo, problemaMensaje, resumenPreparado, textoBarra } from './commitMensaje'

describe('largoTitulo', () => {
  it('cuenta solo la primera línea, sin espacios al final', () => {
    expect(largoTitulo('feat: algo   \n\ncuerpo largo')).toBe(10)
    expect(largoTitulo('')).toBe(0)
  })
})

describe('problemaMensaje', () => {
  it('vacío o solo espacios pide escribir algo', () => {
    expect(problemaMensaje('')).toMatch(/Escribí/)
    expect(problemaMensaje('  \n  ')).toMatch(/Escribí/)
  })

  it('título largo avisa con el tope', () => {
    expect(problemaMensaje('x'.repeat(MAX_TITULO + 1))).toMatch(/72/)
    expect(problemaMensaje('x'.repeat(MAX_TITULO))).toBe('')
  })

  it('primera línea en blanco no sirve de título', () => {
    expect(problemaMensaje('\nfeat: algo')).toMatch(/título/)
  })

  it('un mensaje normal pasa', () => {
    expect(problemaMensaje('feat(cambios): agrega commitear\n\nDetalle')).toBe('')
  })
})

describe('resumenPreparado y textoBarra', () => {
  it('singular, plural y nada', () => {
    expect(resumenPreparado(0)).toBe('Nada preparado')
    expect(resumenPreparado(1)).toBe('1 archivo preparado')
    expect(resumenPreparado(3)).toBe('3 archivos preparados')
  })

  it('la barra suma lo que falta decidir', () => {
    expect(textoBarra(2, 5)).toBe('2 archivos preparados · 5 sin preparar')
    expect(textoBarra(1, 0)).toBe('1 archivo preparado')
  })
})
