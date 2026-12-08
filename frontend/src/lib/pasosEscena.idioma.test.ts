import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { toPasos } from './pasos'
import { grafoDeProceso } from './pasosEscena'

const f = toPasos({ tipo: 'proceso', pasos: [{ id: 'a', texto: 'Mezclar', decision: { pregunta: 'Listo?', si: 'b', no: 'a' } }, { id: 'b', texto: 'Hornear' }] })!
const textos = () => grafoDeProceso(f).grafo.aristas.map((a) => a.texto).filter(Boolean)

afterEach(() => { i18n.global.locale.value = 'es' })

describe('aristas de una decisión', () => {
  it('Sí y No siguen el idioma activo', () => {
    expect(textos()).toEqual(['Sí', 'No'])
    i18n.global.locale.value = 'en'
    expect(textos()).toEqual(['Yes', 'No'])
  })
})
