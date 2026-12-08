import { esObjeto, INVALIDO, lista, opcional, requerido } from './tablerosComun'

/** Bloque ```grafico: barras, líneas o torta con pocas series y pocos puntos. */
export const GRAFICO_LIMITES = { etiquetas: 12, series: 4, porciones: 6, titulo: 100, etiqueta: 30, nombre: 40, unidad: 12, valor: 1e15 } as const

export type TipoGrafico = 'barras' | 'lineas' | 'torta'
export const TIPOS_GRAFICO: readonly TipoGrafico[] = ['barras', 'lineas', 'torta']

export interface SerieGrafico {
  nombre?: string
  valores: number[]
}

export interface Grafico {
  tipo: TipoGrafico
  titulo: string
  unidad?: string
  etiquetas: string[]
  series: SerieGrafico[]
}

const numeroValido = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= GRAFICO_LIMITES.valor

function toSerie(v: unknown, largo: number): SerieGrafico | null {
  if (!esObjeto(v)) return null
  const nombre = opcional(v.nombre, GRAFICO_LIMITES.nombre)
  if (nombre === INVALIDO || !Array.isArray(v.valores) || v.valores.length !== largo || !v.valores.every(numeroValido)) return null
  return nombre ? { nombre, valores: [...v.valores] } : { valores: [...v.valores] }
}

export function toGrafico(value: unknown): Grafico | null {
  if (!esObjeto(value)) return null
  const tipo = typeof value.tipo === 'string' ? value.tipo.trim().toLowerCase() : ''
  if (!(TIPOS_GRAFICO as readonly string[]).includes(tipo)) return null
  const torta = tipo === 'torta'
  const titulo = requerido(value.titulo, GRAFICO_LIMITES.titulo)
  const unidad = opcional(value.unidad, GRAFICO_LIMITES.unidad)
  const crudas = lista(value.etiquetas, tipo === 'lineas' ? 2 : 1, torta ? GRAFICO_LIMITES.porciones : GRAFICO_LIMITES.etiquetas)
  const seriesCrudas = lista(value.series, 1, torta ? 1 : GRAFICO_LIMITES.series)
  if (titulo === INVALIDO || unidad === INVALIDO || !crudas || !seriesCrudas) return null
  const etiquetas = crudas.map((e) => requerido(e, GRAFICO_LIMITES.etiqueta))
  if (etiquetas.some((e) => e === INVALIDO)) return null
  const series = seriesCrudas.map((s) => toSerie(s, crudas.length))
  if (series.some((s) => !s)) return null
  if (torta && !(series[0]!.valores.reduce((a, b) => a + b, 0) > 0)) return null
  const out: Grafico = { tipo: tipo as TipoGrafico, titulo, etiquetas: etiquetas as string[], series: series as SerieGrafico[] }
  if (unidad) out.unidad = unidad
  return out
}

const PASOS = [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]

/** Tope "redondo" del eje para un máximo: 87 -> 100, 120 -> 150, 0 -> 1. */
export function escala(max: number): number {
  if (!(max > 0) || !Number.isFinite(max)) return 1
  const base = 10 ** Math.floor(Math.log10(max))
  if (!(base > 0) || !Number.isFinite(base)) return 1
  const paso = PASOS.find((p) => p * base >= max) ?? 10
  return paso * base
}

/** Número corto para ejes y tablas, en el idioma de la app. */
export const numero = (n: number, locale?: string) => new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(n)

/** Marca del eje Y: compacta (1,5 M) y con los decimales que pide el tope (0,0075 si el máximo es 0,015). */
export function numeroEje(n: number, locale: string | undefined, tope: number): string {
  const mitad = tope / 2
  // Las marcas (0, mitad, tope) salen de PASOS: con 3 cifras significativas alcanza (1,25 K, 750, 1,5 M).
  if (mitad >= 1) return new Intl.NumberFormat(locale, { notation: 'compact', maximumSignificantDigits: 3 }).format(n)
  // Por debajo de 1e-3 los decimales no entran en el margen del eje: notación científica corta.
  if (mitad < 1e-3) return n === 0 ? '0' : new Intl.NumberFormat(locale, { notation: 'scientific', maximumSignificantDigits: 2 }).format(n)
  const decimales = Math.min(8, Math.max(0, 2 - Math.floor(Math.log10(mitad))))
  return new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: decimales }).format(n)
}

export const MARGEN_EJE_MIN = 36

/** Margen izquierdo del lienzo (unidades del viewBox): lo que ocupa la marca más larga a 11px (~6,5 por carácter) más los 6 de separación, con el mínimo como piso. */
export function margenEje(marcas: string[]): number {
  const largo = Math.max(0, ...marcas.map((m) => m.length))
  return Math.max(MARGEN_EJE_MIN, Math.ceil(largo * 6.5 + 6))
}

/** Índices de las etiquetas del eje X que se escriben: todas hasta 8, de ahí una sí y otra no (la tabla las tiene todas). La última siempre va; si se pisa con la anterior, sale la anterior. */
export function etiquetasVisibles(n: number): number[] {
  const paso = n > 8 ? 2 : 1
  const idx = Array.from({ length: Math.ceil(n / paso) }, (_, i) => i * paso)
  const ultima = n - 1
  if (n > 0 && idx[idx.length - 1] !== ultima) {
    if (ultima - idx[idx.length - 1] < paso) idx.pop()
    idx.push(ultima)
  }
  return idx
}
