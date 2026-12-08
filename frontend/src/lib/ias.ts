import { t } from '../i18n'

export type Ia = 'claude' | 'cursor' | 'codex' | 'gemini'
/** Las IAs que conoce Colmena; la única lista del front. */
export const IAS: readonly Ia[] = ['claude', 'cursor', 'codex', 'gemini']
export type Trabajo = 'obrera' | 'revisor' | 'reunion' | 'mrs' | 'memorias'

export interface EstadoIa {
  id: Ia
  nombre: string
  instalada: boolean
  logueada: boolean | null
  obrera: boolean
  probada: boolean
  /** Qué umbrales de contexto deja configurar Colmena para esta IA (vacío: ninguno). */
  contexto_soporta: ClaveContexto[]
}

export type ClaveContexto = 'avisa' | 'compacta'
export type ContextoIa = Partial<Record<ClaveContexto, number | null>>

export interface EstadoIas {
  trabajos: Record<Trabajo, { ia: Ia; modelo: string }>
  ias: EstadoIa[]
  modelos: Record<Ia, string[]>
  contexto: Record<Ia, ContextoIa>
}

export const TRABAJOS: readonly Trabajo[] = ['obrera', 'revisor', 'reunion', 'mrs', 'memorias']

const TEXTO: Ia[] = ['claude', 'codex', 'gemini']
/** Igual que PERMITIDAS en backend/orquestador/ias_config.py. Cursor no hace textos. */
export const PERMITIDAS: Record<Trabajo, Ia[]> = {
  obrera: ['cursor', 'codex', 'gemini', 'claude'],
  revisor: ['claude', 'cursor', 'codex', 'gemini'],
  reunion: TEXTO,
  mrs: TEXTO,
  memorias: TEXTO,
}

const NOMBRES: Record<Ia, string> = { claude: 'Claude', cursor: 'Cursor', codex: 'Codex', gemini: 'Gemini' }

export function opcionesIa(trabajo: Trabajo, ias: EstadoIa[]): { value: Ia; label: string; disabled: boolean; motivo: string }[] {
  return PERMITIDAS[trabajo].map((value) => {
    const ia = ias.find((x) => x.id === value)
    const label = ia?.nombre ?? NOMBRES[value]
    const motivo = !ia?.instalada ? t('ajustes.ias.estado.noInstalada') : trabajo === 'obrera' && !ia.obrera ? t('ajustes.ias.sinAislamiento') : ''
    return { value, label, disabled: motivo !== '', motivo }
  })
}

export function estadoTexto(ia: EstadoIa): string {
  const base = !ia.instalada ? 'noInstalada' : ia.logueada === true ? 'lista' : ia.logueada === false ? 'sinLogin' : 'sinVerLogin'
  return t(`ajustes.ias.estado.${base}`)
}

export const nombreIa = (ia: Ia): string => NOMBRES[ia]
export const nombreObrera = (ia: Ia): string => t(`ajustes.ias.obrera.${ia}`)
/** Sin `ia` es una Obrera vieja de Cursor; una IA que el front no conoce se muestra tal cual, no como Cursor. */
export const nombreObreraDe = (ia: Ia | undefined, desconocida?: string): string =>
  desconocida ? t('ajustes.ias.obreraDesconocida', { ia: desconocida }) : nombreObrera(ia ?? 'cursor')

/** Igual que `obrera` de ias_config.py: estas IAs corren sin aislamiento y no sirven de Obrera. */
const SIN_AISLAMIENTO: readonly Ia[] = ['gemini']

/** Opciones de Obrera a partir de la disponibilidad que manda el backend (sin pedir el estado de Ajustes). */
export function opcionesObrera(disponibles: Record<string, boolean>): { value: Ia; label: string; disabled: boolean; motivo: string }[] {
  const ias: EstadoIa[] = IAS.map((id) => ({
    id,
    nombre: NOMBRES[id],
    instalada: SIN_AISLAMIENTO.includes(id) || disponibles[id] === true,
    logueada: null,
    obrera: !SIN_AISLAMIENTO.includes(id),
    probada: true,
    contexto_soporta: [],
  }))
  return opcionesIa('obrera', ias).map((o) => {
    const disabled = o.disabled || disponibles[o.value] !== true
    return { ...o, label: nombreObrera(o.value), disabled, motivo: o.motivo || (disabled ? t('ajustes.ias.estado.noInstalada') : '') }
  })
}

export const UMBRAL_MIN = 10
export const UMBRAL_MAX = 90

/** Lo tipeado en un campo de umbral: vacío es `null` (lo que diga el programa); `'invalido'` si no es un entero de 10 a 90. */
export function leerUmbral(texto: string): number | null | 'invalido' {
  const limpio = texto.trim()
  if (limpio === '') return null
  if (!/^\d{1,3}$/.test(limpio)) return 'invalido'
  const n = Number(limpio)
  return n >= UMBRAL_MIN && n <= UMBRAL_MAX ? n : 'invalido'
}

const leer = (v: string | undefined) => (v === undefined ? null : leerUmbral(v))

/** El rango de 10 a 90: se muestra al confirmar el campo, no mientras se tipea. */
export function errorRango(avisa: string | undefined, compacta: string | undefined): string {
  return leer(avisa) === 'invalido' || leer(compacta) === 'invalido' ? t('ajustes.ias.contexto.rango') : ''
}

/** «Avisa al» menor que «compacta al»; solo si los dos son números válidos. */
export function errorOrden(avisa: string | undefined, compacta: string | undefined): string {
  const a = leer(avisa)
  const c = leer(compacta)
  return typeof a === 'number' && typeof c === 'number' && a >= c ? t('ajustes.ias.contexto.orden') : ''
}

/** Mismas reglas que el backend. Devuelve el texto del error, o '' si se puede guardar. */
export const errorContexto = (avisa: string | undefined, compacta: string | undefined): string =>
  errorRango(avisa, compacta) || errorOrden(avisa, compacta)
