import { describe, expect, it } from 'vitest'
import { ApiError } from '../api/types'
import { outcomeFor } from './dialogo'
import { terminalError } from './terminales'
import { t } from '../i18n'

/** Con la pantalla en inglés el servidor traduce el detalle; las decisiones siguen mirando el castellano. */
const traducido = (status: number, en: string, es: string) =>
  new ApiError(status, en, null, [], false, undefined, undefined, es)

describe('comparaciones contra el castellano original', () => {
  it('diálogo: PIN incorrecto traducido sigue pidiendo PIN', () => {
    expect(outcomeFor(traducido(401, 'Wrong PIN', 'PIN incorrecto')).kind).toBe('pin')
  })

  it('diálogo: ya se respondió traducido cuenta como hecho', () => {
    expect(outcomeFor(traducido(409, 'Already answered', 'Ese diálogo ya se respondió')).kind).toBe('done')
  })

  it('diálogo: ya se mandó traducido queda a medias y muestra el inglés', () => {
    expect(outcomeFor(traducido(409, 'It was already sent', 'Ya se mandó la respuesta'))).toEqual({ kind: 'half', message: 'It was already sent' })
  })

  it('terminales: la regla se elige por el castellano', () => {
    expect(terminalError(traducido(409, 'the terminal is gone', 'la terminal ya no está'))).toBe(t('compartido.terminales.error.yaNoEsta'))
    expect(terminalError(traducido(502, 'I dropped the request', 'descarté el pedido'))).toBe(t('compartido.terminales.error.descarte'))
  })
})
