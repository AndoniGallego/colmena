import { shallowRef } from 'vue'

export type TipoOculto = 'nota' | 'tarea' | 'biblioteca'

/** Borrados pendientes (aviso con Deshacer), como `tipo:id`: la UI los esconde hasta que se confirmen o se deshagan. */
export const ocultos = shallowRef(new Set<string>())

const clave = (tipo: TipoOculto, id: string) => `${tipo}:${id}`

export const estaOculto = (tipo: TipoOculto, id: string): boolean => ocultos.value.has(clave(tipo, id))

export function ocultar(tipo: TipoOculto, id: string): void {
  ocultos.value = new Set(ocultos.value).add(clave(tipo, id))
}

export function mostrar(tipo: TipoOculto, id: string): void {
  if (!estaOculto(tipo, id)) return
  const s = new Set(ocultos.value)
  s.delete(clave(tipo, id))
  ocultos.value = s
}
