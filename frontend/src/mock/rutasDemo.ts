import { redBloqueadaEnDemo } from '../lib/modoDemo'
import { rutasAjustes } from './demoAjustes'
import { rutasEntornos } from './demoEntornos'
import { rutasIndice } from './demoIndice'
import { rutasKit } from './demoKit'
import { rutasProgramadas } from './demoProgramadas'
import { rutasSesion } from './demoSesion'
import type { RutaDemo } from './tiposDemo'
import { tx } from './tx'

export type { RutaDemo }

export const rutasDemo = (): RutaDemo[] => [...rutasKit(), ...rutasProgramadas(), ...rutasEntornos(), ...rutasSesion(), ...rutasIndice(), ...rutasAjustes()]

const json = (v: unknown): Response => new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' } })

async function leerCuerpo(req: Request): Promise<unknown> {
  try {
    return await req.json()
  } catch {
    return {}
  }
}

/** El `fetch` de la demo: resuelve cada ruta con datos de ejemplo y deja el 404 de respaldo para el resto. */
export function crearFetchDemo(rutas: RutaDemo[] = rutasDemo()): typeof fetch {
  return async (entrada, init) => {
    const url = new URL(entrada instanceof Request ? entrada.url : String(entrada), 'http://demo.local')
    const metodo = (init?.method ?? (entrada instanceof Request ? entrada.method : 'GET')).toUpperCase()
    for (const ruta of rutas) {
      const m = ruta.metodo === metodo ? url.pathname.match(ruta.patron) : null
      if (!m) continue
      const cuerpo = init?.body ? await leerCuerpo(new Request(url, init)) : {}
      const r = ruta.responder(m, cuerpo, url)
      return r instanceof Response ? r : json(r)
    }
    return redBloqueadaEnDemo(tx('No disponible en la demo', 'Not available in the demo'))
  }
}
