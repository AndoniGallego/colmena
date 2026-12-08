import { describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import { errorContexto, errorOrden, errorRango, estadoTexto, IAS, leerUmbral, nombreObrera, nombreObreraDe, opcionesIa, opcionesObrera, PERMITIDAS, type EstadoIa, type Ia } from './ias'

i18n.global.locale.value = 'es'

const mk = (id: EstadoIa['id'], nombre: string, o: Partial<EstadoIa> = {}): EstadoIa => ({ id, nombre, instalada: true, logueada: true, obrera: true, probada: true, contexto_soporta: [], ...o })
const CLAUDE = mk('claude', 'Claude')
const CURSOR = mk('cursor', 'Cursor')
const CODEX = mk('codex', 'Codex', { instalada: false, logueada: null, probada: false })
const GEMINI = mk('gemini', 'Gemini', { obrera: false, logueada: null, probada: false })
const IAS_DEMO = [CLAUDE, CURSOR, CODEX, GEMINI]

describe('opcionesIa', () => {
  it('apaga lo no instalado y Gemini para Obreras', () => {
    const ops = opcionesIa('obrera', IAS_DEMO)
    expect(ops.find((o) => o.value === 'gemini')).toMatchObject({ disabled: true, motivo: 'Sin aislamiento: no sirve para Obreras' })
    expect(ops.find((o) => o.value === 'codex')).toMatchObject({ disabled: true, motivo: 'No instalada' })
    expect(ops.find((o) => o.value === 'cursor')).toMatchObject({ disabled: false, motivo: '', label: 'Cursor' })
    expect(opcionesIa('reunion', IAS_DEMO).map((o) => o.value)).toEqual(['claude', 'codex', 'gemini'])
  })

  it('Gemini sin aislamiento sirve para el revisor y los textos', () => {
    expect(opcionesIa('revisor', IAS_DEMO).find((o) => o.value === 'gemini')).toMatchObject({ disabled: false, motivo: '' })
    expect(opcionesIa('mrs', IAS_DEMO).find((o) => o.value === 'gemini')?.disabled).toBe(false)
  })

  it('Cursor no hace textos y las Obreras van en el orden del back', () => {
    for (const tr of ['reunion', 'mrs', 'memorias'] as const) expect(PERMITIDAS[tr]).not.toContain('cursor')
    expect(opcionesIa('obrera', IAS_DEMO).map((o) => o.value)).toEqual(['cursor', 'codex', 'gemini', 'claude'])
  })

  it('una IA que el back no informó queda apagada, no desaparece', () => {
    expect(opcionesIa('mrs', [CLAUDE]).find((o) => o.value === 'codex')).toMatchObject({ disabled: true, motivo: 'No instalada' })
  })
})

describe('estadoTexto', () => {
  it('dice el estado en pocas palabras, sin notas técnicas', () => {
    expect(estadoTexto(CLAUDE)).toBe('Lista')
    expect(estadoTexto({ ...CODEX, instalada: true, logueada: null, probada: false })).toBe('Instalada')
    expect(estadoTexto(CODEX)).toBe('No instalada')
    expect(estadoTexto({ ...GEMINI, logueada: true })).toBe('Lista')
    expect(estadoTexto({ ...CLAUDE, logueada: false })).toBe('Falta iniciar sesión')
  })

  it('sale en inglés si cambia el idioma', () => {
    i18n.global.locale.value = 'en'
    expect(estadoTexto({ ...CODEX, instalada: true, logueada: null })).toBe('Installed')
    i18n.global.locale.value = 'es'
  })
})

describe('nombreObrera', () => {
  it('sale del catálogo por IA', () => {
    expect(nombreObrera('cursor')).toBe('Obrera Cursor')
    expect(nombreObrera('codex')).toBe('Obrera Codex')
    expect(nombreObrera('gemini')).toBe('Obrera Gemini')
    expect(nombreObrera('claude')).toBe('Obrera Claude (de fondo)')
    i18n.global.locale.value = 'en'
    expect(['cursor', 'codex', 'gemini', 'claude'].map((i) => nombreObrera(i as Ia))).toEqual(['Cursor worker', 'Codex worker', 'Gemini worker', 'Claude worker (background)'])
    i18n.global.locale.value = 'es'
  })
})

describe('opcionesObrera y nombres', () => {
  it('apaga las no disponibles con su motivo, sin nombrar IAs a mano en el llamador', () => {
    const o = opcionesObrera({ cursor: true, codex: false, gemini: false, claude: true })
    expect(o.map((x) => x.value)).toEqual(PERMITIDAS.obrera)
    expect(o.find((x) => x.value === 'cursor')).toMatchObject({ disabled: false, label: 'Obrera Cursor' })
    expect(o.find((x) => x.value === 'codex')).toMatchObject({ disabled: true, motivo: 'No instalada' })
    expect(o.find((x) => x.value === 'gemini')).toMatchObject({ disabled: true, motivo: 'Sin aislamiento: no sirve para Obreras' })
  })
  it('IAS es la lista única y nombreObreraDe muestra una IA desconocida sin hacerla pasar por Cursor', () => {
    expect([...IAS].sort()).toEqual(['claude', 'codex', 'cursor', 'gemini'])
    expect(nombreObreraDe(undefined)).toBe('Obrera Cursor')
    expect(nombreObreraDe('codex')).toBe('Obrera Codex')
    expect(nombreObreraDe(undefined, 'zzz')).toBe('Obrera zzz (desconocida)')
  })
})

describe('umbral de contexto', () => {
  it('lee enteros de 10 a 90 y vacío es null', () => {
    expect(leerUmbral('')).toBeNull()
    expect(leerUmbral('  ')).toBeNull()
    expect(leerUmbral(' 60 ')).toBe(60)
    expect(leerUmbral('10')).toBe(10)
    expect(leerUmbral('90')).toBe(90)
  })
  it('lo demás es inválido', () => {
    for (const malo of ['9', '91', 'abc', '5.5', '-20', '1e2', '060x', '1000']) expect(leerUmbral(malo)).toBe('invalido')
  })
  it('valida igual que el back: rango y avisa < compacta', () => {
    expect(errorContexto('40', '60')).toBe('')
    expect(errorContexto('', '')).toBe('')
    expect(errorContexto(undefined, '50')).toBe('')
    expect(errorContexto('5', '60')).toBe('El umbral va de 10 a 90')
    expect(errorContexto('40', 'x')).toBe('El umbral va de 10 a 90')
    expect(errorContexto('60', '60')).toBe('«Avisa al» tiene que ser menor que «compacta al»')
    expect(errorContexto('70', '60')).toContain('menor')
    expect(errorContexto('70', '')).toBe('')
  })
  it('el rango y el orden se pueden pedir por separado', () => {
    expect(errorRango('6', '')).toBe('El umbral va de 10 a 90')
    expect(errorRango('60', '50')).toBe('')
    expect(errorOrden('6', '5')).toBe('')
    expect(errorOrden('60', '50')).toContain('menor')
  })
  it('sale en inglés si cambia el idioma', () => {
    i18n.global.locale.value = 'en'
    expect(errorContexto('5', '')).toBe('The threshold goes from 10 to 90')
    i18n.global.locale.value = 'es'
  })
})
