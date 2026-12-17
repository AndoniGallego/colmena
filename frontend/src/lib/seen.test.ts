import { describe, expect, it } from 'vitest'
import { shouldMarkSeen } from './seen'

describe('shouldMarkSeen', () => {
  it('marca con chat abierto, visible y respuesta sin ver', () => {
    expect(shouldMarkSeen({ termino: true, sessionOpen: true, visible: true })).toBe(true)
    expect(shouldMarkSeen({ termino: true, sessionOpen: false, visible: true })).toBe(false)
    expect(shouldMarkSeen({ termino: true, sessionOpen: true, visible: false })).toBe(false)
    expect(shouldMarkSeen({ termino: undefined, sessionOpen: true, visible: true })).toBe(false)
  })

  it('marca sesión done abierta y visible aunque no haya termino', () => {
    expect(shouldMarkSeen({ termino: false, status: 'done', sessionOpen: true, visible: true })).toBe(true)
    expect(shouldMarkSeen({ termino: undefined, status: 'done', sessionOpen: true, visible: true })).toBe(true)
  })

  it('no marca sesión done si no está visible', () => {
    expect(shouldMarkSeen({ termino: false, status: 'done', sessionOpen: true, visible: false })).toBe(false)
  })

  it('no marca idle sin termino', () => {
    expect(shouldMarkSeen({ termino: false, status: 'idle', sessionOpen: true, visible: true })).toBe(false)
    expect(shouldMarkSeen({ termino: undefined, status: 'idle', sessionOpen: true, visible: true })).toBe(false)
  })
})
