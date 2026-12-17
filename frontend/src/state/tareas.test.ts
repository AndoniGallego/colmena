// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'
import { closeTareas, openTareas, resetTareas, tareasOpen } from './tareas'

beforeEach(() => resetTareas())

describe('state/tareas', () => {
  it('abrir y cerrar pasan por el historial', () => {
    openTareas()
    expect(tareasOpen.value).toBe(true)
    expect(history.state?.orqTareas).toBe(true)
    closeTareas()
  })

  it('resetear cierra sin tocar el historial', () => {
    openTareas()
    resetTareas()
    expect(tareasOpen.value).toBe(false)
  })

  it('cerrar sin abrir no hace nada', () => {
    closeTareas()
    expect(tareasOpen.value).toBe(false)
  })
})
