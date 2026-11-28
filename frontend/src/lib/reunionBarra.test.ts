import { describe, expect, it } from 'vitest'
import { ALTO_ACHICADO, ALTO_BARRA, ALTO_LINEA_CORTA, horaCorta, pasoTerminar, transcurrido, ventanaAchica, avisoAchicada } from './reunionBarra'

describe('transcurrido', () => {
  it('minutos y segundos con dos cifras', () => {
    expect(transcurrido(1000, 1000_000 + 754_000)).toBe('12:34')
    expect(transcurrido(1000, 1000_000 + 5_400)).toBe('0:05')
  })
  it('pasada la hora suma las horas', () => {
    expect(transcurrido(0, (3600 + 2 * 60 + 3) * 1000)).toBe('1:02:03')
  })
  it('sin inicio no hay tiempo, y un reloj atrasado no da negativo', () => {
    expect(transcurrido(null, 5000)).toBeNull()
    expect(transcurrido(10, 5000)).toBe('0:00')
  })
})

describe('horaCorta', () => {
  it('hora y minutos locales con dos cifras', () => {
    const d = new Date(2026, 10, 26, 9, 5, 40)
    expect(horaCorta(d.getTime() / 1000)).toBe('09:05')
  })
})

describe('ventanaAchica', () => {
  it('solo la app nueva manda achica=1', () => {
    expect(ventanaAchica('?vista=reunion&marco=0&achica=1')).toBe(true)
    expect(ventanaAchica('?vista=reunion&marco=0')).toBe(false)
    expect(ventanaAchica('?achica=0')).toBe(false)
  })
})

describe('alto achicado', () => {
  it('es la barra más una línea y el borde de la ventana', () => {
    expect(ALTO_ACHICADO).toBe(ALTO_BARRA + ALTO_LINEA_CORTA + 2)
    expect(ALTO_ACHICADO).toBeGreaterThanOrEqual(40)
    expect(ALTO_ACHICADO).toBeLessThan(240)
  })
})

describe('pasoTerminar', () => {
  it('el primer toque arma la confirmación y el segundo termina', () => {
    expect(pasoTerminar(false, false)).toEqual({ confirmando: true, terminar: false })
    expect(pasoTerminar(true, false)).toEqual({ confirmando: false, terminar: true })
  })
  it('con la reunión llena termina de un toque', () => {
    expect(pasoTerminar(false, true)).toEqual({ confirmando: false, terminar: true })
  })
})

describe('avisoAchicada', () => {
  const base = { estado: 'escuchando' as const, sinSubtitulos: false, sinTexto: false, copiloto: 'listo' as const }
  it('sin problemas no hay aviso y se muestra la última nota', () => {
    expect(avisoAchicada(base)).toBeNull()
  })
  it('cada alerta tiene su texto corto', () => {
    expect(avisoAchicada({ ...base, estado: 'llena' })).toBe('Llegó al largo máximo: tocá Terminar para guardarla')
    expect(avisoAchicada({ ...base, estado: 'sin_pc' })).toBe('Perdí la conexión con la PC')
    expect(avisoAchicada({ ...base, sinSubtitulos: true })).toBe('No encuentro los subtítulos (Win+Ctrl+L)')
    expect(avisoAchicada({ ...base, copiloto: 'sin_copiloto' })).toBe('El Copiloto no abrió: no respondo preguntas')
    expect(avisoAchicada({ ...base, sinTexto: true })).toBe('Hace 2 minutos que no llega texto de los Subtítulos')
  })
  it('la reunión llena gana a las demás alertas', () => {
    expect(avisoAchicada({ ...base, estado: 'llena', copiloto: 'sin_copiloto' })).toMatch(/largo máximo/)
  })
})
