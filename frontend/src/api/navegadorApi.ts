import { pedir } from './cliente'

export interface Pestana {
  id: string
  titulo: string
  url: string
}
export interface EstadoNavegador {
  estado: 'prendido' | 'apagado'
  ayuda?: string
}

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {})
const str = (v: unknown, max: number) => (typeof v === 'string' ? v.slice(0, max) : '')

export async function getEstado(f: typeof fetch = fetch): Promise<EstadoNavegador> {
  const o = obj(await (await pedir('/api/navegador/estado', {}, { f, fallo: 'No pude ver el navegador' })).json())
  if (o.estado === 'prendido') return { estado: 'prendido' }
  return { estado: 'apagado', ayuda: str(o.ayuda, 400) }
}

export async function getPestanas(f: typeof fetch = fetch): Promise<Pestana[]> {
  const o = obj(await (await pedir('/api/navegador/pestanas', {}, { f, fallo: 'No pude leer las pestañas' })).json())
  return (Array.isArray(o.pestanas) ? o.pestanas : [])
    .map(obj)
    .map((p) => ({ id: str(p.id, 64), titulo: str(p.titulo, 300), url: str(p.url, 4000) }))
    .filter((p) => p.id)
}

/**
 * Lo que cambia el navegador pide la ventana de escritura. `sinPin`: un 401 acá es la ventana vencida, no la
 * sesión de la app; la vista lo resuelve pidiendo el PIN de escritura otra vez.
 */
async function accion(ruta: string, cuerpo: Record<string, string>, token: string, f: typeof fetch): Promise<void> {
  await pedir(`/api/navegador/${ruta}`, { method: 'POST', body: JSON.stringify(cuerpo), headers: { 'X-Orq-Escritura': token } },
    { f, fallo: 'El navegador no contestó', sinPin: true })
}

/** Pestaña nueva en `url` (para cuando el navegador no tiene ninguna que se pueda ver): devuelve su id. */
export async function nuevaPestana(url: string, token: string, f: typeof fetch = fetch): Promise<string> {
  const r = await pedir('/api/navegador/nueva', { method: 'POST', body: JSON.stringify({ url }), headers: { 'X-Orq-Escritura': token } },
    { f, fallo: 'El navegador no contestó', sinPin: true })
  return str(obj(await r.json()).pestana, 64)
}

export const navegar = (pestana: string, url: string, token: string, f: typeof fetch = fetch) => accion('navegar', { pestana, url }, token, f)
export const atras = (pestana: string, token: string, f: typeof fetch = fetch) => accion('atras', { pestana }, token, f)
export const recargar = (pestana: string, token: string, f: typeof fetch = fetch) => accion('recargar', { pestana }, token, f)
export const cambiarPestana = (pestana: string, token: string, f: typeof fetch = fetch) => accion('pestana', { pestana }, token, f)
