/** `!comando` y `@archivo` en la caja del chat de una sesión (como en Claude Code). */

/** Igual que Claude Code: el `!` tiene que ser lo primero que se escribe. */
export const enModoComando = (texto: string) => texto.startsWith('!')

export const comandoDe = (texto: string) => texto.slice(1).trim()

export interface Arroba {
  inicio: number
  q: string
}

/** La `@ruta` que se está escribiendo justo antes del cursor: la @ va al principio o después de un espacio. */
export function arrobaEn(texto: string, cursor: number): Arroba | null {
  if (enModoComando(texto)) return null
  const antes = texto.slice(0, cursor)
  const m = /(^|\s)@([^\s@]*)$/.exec(antes)
  if (!m) return null
  return { inicio: m.index + m[1].length, q: m[2] }
}

export function insertarArchivo(texto: string, a: Arroba, ruta: string): { texto: string; cursor: number } {
  const fin = a.inicio + 1 + a.q.length
  const resto = texto.slice(fin)
  const pegado = (/\s/.test(ruta) ? `@"${ruta}"` : `@${ruta}`) + (resto.startsWith(' ') ? '' : ' ')
  const nuevo = texto.slice(0, a.inicio) + pegado + resto
  return { texto: nuevo, cursor: a.inicio + pegado.length + (resto.startsWith(' ') ? 1 : 0) }
}

// ---------- /comando: comandos y skills de Claude Code ----------

export type OrigenComando = 'integrado' | 'usuario' | 'proyecto' | 'plugin'

export interface Opcion {
  nombre: string
  descripcion: string
  origen: OrigenComando
}

export const MAX_OPCIONES = 30

export interface Barra {
  q: string
}

/** El `/comando` que se está escribiendo: la `/` va al principio del mensaje y el cursor, en la primera palabra. */
export function barraEn(texto: string, cursor: number): Barra | null {
  if (enModoComando(texto)) return null
  const m = /^\/([^\s/]*)$/.exec(texto.slice(0, cursor))
  return m ? { q: m[1] } : null
}

/** Cambia la primera palabra (`/co`) por `/nombre` y deja un espacio para seguir escribiendo. */
export function insertarComando(texto: string, nombre: string): { texto: string; cursor: number } {
  const palabra = /^\/\S*/.exec(texto)?.[0] ?? ''
  const resto = texto.slice(palabra.length)
  const pegado = `/${nombre}` + (resto.startsWith(' ') ? '' : ' ')
  return { texto: pegado + resto, cursor: pegado.length + (resto.startsWith(' ') ? 1 : 0) }
}

const plegar = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Primero los que empiezan con lo escrito, después los que lo contienen en el nombre y al final los de la descripción. */
export function filtrarComandos(lista: readonly Opcion[], q: string): Opcion[] {
  const clave = plegar(q.trim())
  if (!clave) return lista.slice(0, MAX_OPCIONES)
  const puntaje = (o: Opcion) => {
    const n = plegar(o.nombre)
    if (n.startsWith(clave)) return 0
    if (n.includes(clave)) return 1
    return plegar(o.descripcion).includes(clave) ? 2 : -1
  }
  return lista
    .map((o, i) => ({ o, i, p: puntaje(o) }))
    .filter((x) => x.p >= 0)
    .sort((a, b) => a.p - b.p || a.i - b.i)
    .slice(0, MAX_OPCIONES)
    .map((x) => x.o)
}

// ---------- !comando: lo ya corrido desde Colmena en esa carpeta ----------

/** Las sugerencias que siguen coincidiendo con lo escrito tras el `!`; si ya está escrito entero, no se vuelve a ofrecer. */
export function filtrarCorridos(corridos: readonly string[], q: string): string[] {
  const clave = q.trim().toLowerCase()
  if (!clave) return [...corridos]
  return corridos.filter((c) => c.toLowerCase().includes(clave) && c.toLowerCase() !== clave)
}
