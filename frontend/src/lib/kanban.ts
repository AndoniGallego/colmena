import { esObjeto, INVALIDO, lista, opcional, requerido } from './tablerosComun'

/** Bloque ```kanban: columnas con tarjetas. */
export const KANBAN_LIMITES = { columnas: 6, tarjetas: 20, titulo: 100, nombre: 40, texto: 120, detalle: 200 } as const

export interface TarjetaKanban {
  texto: string
  detalle?: string
}

export interface ColumnaKanban {
  nombre: string
  tarjetas: TarjetaKanban[]
}

export interface Kanban {
  titulo?: string
  columnas: ColumnaKanban[]
}

function toTarjeta(v: unknown): TarjetaKanban | null {
  if (!esObjeto(v)) return null
  const texto = requerido(v.texto, KANBAN_LIMITES.texto)
  const detalle = opcional(v.detalle, KANBAN_LIMITES.detalle)
  if (texto === INVALIDO || detalle === INVALIDO) return null
  return detalle ? { texto, detalle } : { texto }
}

function toColumna(v: unknown): ColumnaKanban | null {
  if (!esObjeto(v)) return null
  const nombre = requerido(v.nombre, KANBAN_LIMITES.nombre)
  const crudas = v.tarjetas === undefined ? [] : lista(v.tarjetas, 0, KANBAN_LIMITES.tarjetas)
  if (nombre === INVALIDO || !crudas) return null
  const tarjetas = crudas.map(toTarjeta)
  if (tarjetas.some((t) => !t)) return null
  return { nombre, tarjetas: tarjetas as TarjetaKanban[] }
}

export function toKanban(value: unknown): Kanban | null {
  if (!esObjeto(value)) return null
  const titulo = opcional(value.titulo, KANBAN_LIMITES.titulo)
  const crudas = lista(value.columnas, 1, KANBAN_LIMITES.columnas)
  if (titulo === INVALIDO || !crudas) return null
  const columnas = crudas.map(toColumna)
  if (columnas.some((c) => !c)) return null
  const out: Kanban = { columnas: columnas as ColumnaKanban[] }
  if (titulo) out.titulo = titulo
  return out
}
