import { redBloqueadaEnDemo } from '../lib/modoDemo'
import { rutasAjustes } from './demoAjustes'
import { rutasCursor } from './demoCursor'
import { rutasDiario } from './demoDiario'
import { rutasEntornos } from './demoEntornos'
import { rutasIndice } from './demoIndice'
import { rutasKit } from './demoKit'
import { rutasRegla } from './demoRegla'
import { rutasSesion } from './demoSesion'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

export type { RutaDemo }

export const rutasDemo = (): RutaDemo[] => [...rutasKit(), ...rutasCursor(), ...rutasEntornos(), ...rutasSesion(), ...rutasIndice(), ...rutasAjustes(), ...rutasDiario(), ...rutasRegla()]

const json = (v: unknown): Response => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })

async function leerCuerpo(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return {}
  }
}

interface OpcionesFetch {
  /** Fetch real para lo que no es `/api/` del mismo origen (estáticos). Sin él, todo lo no cubierto es 404. */
  real?: typeof fetch
  alFallar?: (mensaje: string) => void
}

/** Con `?mock`: todo `/api/` sale de las rutas de la demo; lo no cubierto falla cerrado con un error en consola y jamás llega al back. */
export function crearFetchMock(real: typeof fetch, rutas: RutaDemo[] = rutasDemo(), alFallar: (mensaje: string) => void = (m) => console.error(m)): typeof fetch {
  return crearFetchDemo(rutas, { real, alFallar })
}

/** El `fetch` de la demo: resuelve cada ruta con datos de ejemplo y deja el 404 de respaldo para el resto. */
export function crearFetchDemo(rutas: RutaDemo[] = rutasDemo(), opciones: OpcionesFetch = {}): typeof fetch {
  const origen = opciones.real ? (globalThis.location?.origin ?? 'http://demo.local') : 'http://demo.local'
  return async (entrada, init) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada), origen)
    const metodo = (init?.method ?? (entrada instanceof Request ? entrada.method : 'GET')).toUpperCase()
    for (const ruta of rutas) {
      const m = ruta.metodo === metodo ? url.pathname.match(ruta.patron) : null
      if (!m) continue
      const cuerpo = init?.body ? await leerCuerpo(new Request(url, init)) : {}
      const r = ruta.responder(m, cuerpo, url)
      return r instanceof Response ? r : json(r)
    }
    if (opciones.real && url.origin === origen && !url.pathname.startsWith('/api/')) return opciones.real(entrada, init)
    opciones.alFallar?.(`[mock] ${metodo} ${url.pathname} no tiene mock: bloqueado, no sale al back`)
    return redBloqueadaEnDemo(tx('No disponible en la demo', 'Not available in the demo'))
  }
}
