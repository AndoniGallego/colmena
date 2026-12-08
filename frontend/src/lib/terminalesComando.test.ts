import { describe, expect, it } from 'vitest'
import { validarComando } from './terminales'

describe('validarComando (terminales): igual que el servidor', () => {
  it('rechaza una barra invertida al final', () => {
    expect(validarComando('echo hola \\')).not.toBeNull()
    expect(validarComando('\\')).not.toBeNull()
  })
  it('acepta una barra en el medio', () => {
    expect(validarComando('echo a\\ b')).toBeNull()
  })
})
