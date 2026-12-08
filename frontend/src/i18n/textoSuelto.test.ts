import { describe, expect, it } from 'vitest'
import { textoSuelto } from './textoSuelto'

const sfc = (tpl: string) => `<script setup lang="ts">\nconst a = 1\n</script>\n<template>${tpl}</template>\n`

describe('textoSuelto', () => {
  it('encuentra texto escrito en el template', () => {
    expect(textoSuelto(sfc('<div>Hola mundo</div>'))).toEqual(['Hola mundo'])
  })
  it('encuentra atributos que lee el usuario', () => {
    expect(textoSuelto(sfc('<button title="Cerrar panel" aria-label="Cerrar" placeholder="Buscá algo" alt="foto" />'))).toEqual([
      'title="Cerrar panel"',
      'aria-label="Cerrar"',
      'placeholder="Buscá algo"',
      'alt="foto"',
    ])
  })
  it('encuentra frases entre comillas dentro de expresiones', () => {
    expect(textoSuelto(sfc(`<span :title="ok ? 'Todo listo' : x">{{ n ? 'sin cambios' : '' }}</span>`))).toEqual(['Todo listo', 'sin cambios'])
  })
  it('deja pasar lo traducido, símbolos, números y clases', () => {
    expect(
      textoSuelto(sfc(`<div class="a b" data-t="x" :class="{ on: 'si' }">{{ t('a.b') }} · 3 / — ✓ <span :title="t('x', { n })">{{ n }}%</span></div>`)),
    ).toEqual([])
  })
  it('se puede marcar una excepción con i18n-ignorar en el elemento', () => {
    expect(textoSuelto(sfc('<code data-i18n-ignorar>git push origin</code><kbd>Ctrl</kbd>'))).toEqual(['Ctrl'])
  })
  it('sin template no hay nada', () => {
    expect(textoSuelto('<script setup lang="ts">const x = 1</script>')).toEqual([])
  })
})
