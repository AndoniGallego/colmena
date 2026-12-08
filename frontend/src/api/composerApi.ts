import { pedir, request } from './cliente'
import type { Opcion, OrigenComando } from '../lib/composerPrefijos'

/** Si el servidor no contesta en este tiempo, la lista se rinde en vez de quedar cargando para siempre. */
export const TIMEOUT_LISTAS_MS = 5000

async function leerCorto(path: string, fallo: string, f: typeof fetch): Promise<any> {
  const control = new AbortController()
  const corte = setTimeout(() => control.abort(), TIMEOUT_LISTAS_MS)
  try {
    return await (await pedir(path, { signal: control.signal }, { f, fallo })).json()
  } finally {
    clearTimeout(corte)
  }
}

export interface ArchivosSesion {
  archivos: string[]
  recortado: boolean
}

export async function buscarArchivos(paneId: string, q: string, f: typeof fetch = fetch): Promise<ArchivosSesion> {
  const qs = new URLSearchParams({ pane_id: paneId, q }).toString()
  const raw = await leerCorto(`/api/sesiones/archivos?${qs}`, 'No pude buscar archivos', f)
  const lista: unknown[] = Array.isArray(raw?.archivos) ? raw.archivos : []
  return {
    archivos: lista.filter((a): a is string => typeof a === 'string' && !!a).map((a) => a.slice(0, 500)).slice(0, 50),
    recortado: raw?.recortado === true,
  }
}

const ORIGENES: readonly string[] = ['usuario', 'proyecto', 'plugin']

/** Comandos y skills de esa sesión (usuario, proyecto, plugins): nombre, descripción y origen. */
export async function listarComandos(paneId: string, f: typeof fetch = fetch): Promise<Opcion[]> {
  const qs = new URLSearchParams({ pane_id: paneId }).toString()
  const raw = await leerCorto(`/api/sesiones/comandos?${qs}`, 'No pude listar los comandos', f)
  const lista: unknown[] = Array.isArray(raw?.comandos) ? raw.comandos : []
  const out: Opcion[] = []
  for (const c of lista) {
    const o = c as { nombre?: unknown; descripcion?: unknown; origen?: unknown } | null
    if (typeof o?.nombre !== 'string' || !o.nombre || typeof o.origen !== 'string' || !ORIGENES.includes(o.origen)) continue
    out.push({
      nombre: o.nombre.slice(0, 80),
      descripcion: typeof o.descripcion === 'string' ? o.descripcion.slice(0, 200) : '',
      origen: o.origen as OrigenComando,
    })
    if (out.length >= 300) break
  }
  return out
}

/** Los últimos `!` corridos desde Colmena en la carpeta de esa sesión. */
export async function comandosCorridos(paneId: string, f: typeof fetch = fetch): Promise<string[]> {
  const qs = new URLSearchParams({ pane_id: paneId }).toString()
  const raw = await leerCorto(`/api/sesiones/comandos-corridos?${qs}`, 'No pude leer los comandos corridos', f)
  const lista: unknown[] = Array.isArray(raw?.comandos) ? raw.comandos : []
  return lista.filter((c): c is string => typeof c === 'string' && !!c).map((c) => c.slice(0, 500)).slice(0, 10)
}

export interface ComandoLibre {
  id: string
  pane_id: string
  comando: string
}

/**
 * Sin `pedir`: un 401 acá es la escritura (PIN) vencida, no la sesión de Colmena; quien llama lo maneja
 * volviendo a pedir el PIN, sin mandar a la pantalla de login.
 */
export async function correrComandoLibre(body: ComandoLibre, token: string, f: typeof fetch = fetch): Promise<void> {
  await request('/api/terminales/sesion-comando', { method: 'POST', body: JSON.stringify(body), headers: { 'X-Orq-Escritura': token } }, { f })
}
