import { pedir } from './cliente'

export interface ComentarioBody {
  path: string
  lado: 'nuevo' | 'viejo'
  desde: number
  hasta: number
  fragmento: string
  texto: string
}

export interface ComentariosBody {
  id: string
  comentarios: ComentarioBody[]
  head: string
  base?: string
  alcance: string
  /** Ids de los pendientes que viajan: el servidor los marca como mandados. */
  ids?: string[]
}

export async function postComentariosDiff(sid: string, body: ComentariosBody): Promise<{ ok: boolean; enviados: number }> {
  const res = await pedir(`/api/sesiones/${encodeURIComponent(sid)}/cambios/comentarios`, { method: 'POST', body: JSON.stringify(body) }, { fallo: 'No pude mandar los comentarios' })
  const out = await res.json().catch(() => ({}))
  return { ok: true, enviados: typeof out?.enviados === 'number' ? out.enviados : 0 }
}
